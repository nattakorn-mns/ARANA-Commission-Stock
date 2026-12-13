// ARANA ส่วนขยาย — ตัวส่งแจ้งเตือน Telegram / LINE
// ถูกเรียกโดย pg_cron ทุก 2 นาที (เฉพาะเมื่อมีข้อความรอส่ง) หรือกดจากหน้าแอดมิน
// คีย์ของบอททุกตัวอยู่ใน Secrets ของฟังก์ชันนี้เท่านั้น ไม่เคยถูกส่งออกไปที่เบราว์เซอร์
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { db: { schema: "arana_cs" } });
// (คุณออม 12/2569) C&S อยู่ในฐานข้อมูล ERP ห้อง arana_cs — รหัสร่วมระหว่างฐานข้อมูลกับฟังก์ชันนี้เก็บใน arana_cs_private.app_config (notify_dispatch_key) ไม่ใช้ service role key
let CALL_TOKEN = "";
async function callToken() {
  if (!CALL_TOKEN) { const { data } = await supabase.rpc("cs_edge_config"); CALL_TOKEN = data?.notify_dispatch_key || ""; }
  return CALL_TOKEN;
}

type Item = {
  id: string; kind: string; text: string; image_url: string | null;
  provider: "telegram" | "line"; secret_name: string; target_id: string | null; channel_key: string;
  monthly_quota: number | null; used_this_month: number;
};

async function sendTelegram(token: string, chatId: string, text: string) {
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(`telegram ${r.status}: ${j.description || "ส่งไม่สำเร็จ"}`);
}

// LINE: ข้อความ + รูปในก้อนเดียว (Flex) นับเป็น 1 ข้อความต่อโควตา
async function sendLine(token: string, groupId: string, text: string, imageUrl: string | null) {
  const message = imageUrl
    ? {
        type: "flex", altText: text.slice(0, 400),
        contents: {
          type: "bubble",
          hero: { type: "image", url: imageUrl, size: "full", aspectRatio: "4:3", aspectMode: "fit",
                  action: { type: "uri", uri: imageUrl } },
          body: { type: "box", layout: "vertical", contents: [{ type: "text", text, wrap: true, size: "sm" }] },
        },
      }
    : { type: "text", text: text.slice(0, 4900) };
  const r = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ to: groupId, messages: [message] }),
  });
  if (!r.ok) throw new Error(`line ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

// รูปที่เก็บใน Storage ("storage:<path>") → ลิงก์ชั่วคราว 7 วันให้ LINE เปิดได้ / ลิงก์ https ใช้ตามเดิม / อย่างอื่นส่งเฉพาะข้อความ
async function imageLink(url: string | null) {
  if (!url) return null;
  if (url.startsWith("https://")) return url;
  if (!url.startsWith("storage:")) return null;
  const { data } = await supabase.storage.from("cs-photos").createSignedUrl(url.slice(8), 7 * 24 * 3600);
  return data?.signedUrl || null;
}

// ข้อความแจ้งสต๊อกแบบสั้น (คุณออม 14/11, SQL ไฟล์ 31): "[[photo:storage:<path>]]" ในข้อความ → ลิงก์รูป 7 วัน
async function fillPhotoLinks(text: string) {
  const marks = [...new Set(text.match(/\[\[photo:[^\]]+\]\]/g) || [])];
  let out = text;
  for (const m of marks) {
    const link = await imageLink(m.slice(8, -2)).catch(() => null);
    out = out.split(m).join(link || "(เปิดดูรูปในระบบ)");
  }
  return out;
}

Deno.serve(async (req) => {
  // รับเฉพาะคำขอที่ถือ service_role key (จาก pg_cron หรือหน้าแอดมินผ่านฐานข้อมูล)
  const auth = req.headers.get("authorization") || "";
  const tok = await callToken();
  if (!tok || auth !== `Bearer ${tok}`) {
    return new Response("forbidden", { status: 403 });
  }

  const { data, error } = await supabase.rpc("notify_claim_pending", { p_limit: 20 });
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  const items = (data || []) as Item[];
  const result = { sent: 0, failed: 0, skipped: 0 };

  for (const it of items) {
    try {
      const token = Deno.env.get(it.secret_name);
      if (!token) throw new Error(`ยังไม่ได้ตั้ง secret ${it.secret_name}`);
      if (!it.target_id) throw new Error("ยังไม่ได้ใส่ไอดีห้องในหน้าแอดมิน");
      // LINE: กันเกินโควตาฟรี (ข้อความสุดท้าย 5% เก็บไว้ให้สรุปรายวัน)
      // ข้อความสั้นแจ้งสต๊อกระหว่างวัน (stock_short) งดก่อนอย่างอื่น: เหลือโควตาไม่ถึง 40 ข้อความ (คุณออม 14/11)
      const reserve = it.kind === "stock_short" ? 40 : 10;
      if (it.provider === "line" && it.monthly_quota && it.used_this_month >= it.monthly_quota - reserve && it.kind !== "stock_daily") {
        await supabase.rpc("notify_mark", { p_id: it.id, p_ok: false, p_error: "QUOTA: โควตา LINE เดือนนี้ใกล้เต็ม ข้ามรายการนี้ (ดูในระบบส่วนขยายแทน)" });
        // ทำเครื่องหมายเป็น "ข้าม" ไม่ลองใหม่
        await supabase.from("notify_queue").update({ status: "ข้าม" }).eq("id", it.id);
        result.skipped++; continue;
      }
      const text = it.text.includes("[[photo:") ? await fillPhotoLinks(it.text) : it.text;
      if (it.provider === "telegram") await sendTelegram(token, it.target_id, text);
      else await sendLine(token, it.target_id, text, await imageLink(it.image_url));
      await supabase.rpc("notify_mark", { p_id: it.id, p_ok: true });
      result.sent++;
    } catch (e) {
      await supabase.rpc("notify_mark", { p_id: it.id, p_ok: false, p_error: String((e as Error).message || e) });
      result.failed++;
    }
  }
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
});
