// ARANA Commission & Stock — ส่งสำเนาเข้ากูเกิ้ลชีตเดิม (คุณออม 14/11, SQL ไฟล์ 34)
// ถูกเรียกโดย pg_cron ทุก 2 นาที (เฉพาะเมื่อเปิดสวิตช์และมีรายการถึงเวลาส่ง) หรือปุ่ม "ทดสอบ/ส่งตอนนี้" ในหน้าตั้งค่า
// พนักงานกดบันทึก → ฐานข้อมูลแค่เข้าคิว (ไม่รอชีต) → ฟังก์ชันนี้ส่งทีหลัง · ชีตล่ม = ลองใหม่ทีหลังเอง ไม่กระทบการบันทึก
// Secrets ของฟังก์ชันนี้ (ตั้งใน Supabase → Edge Functions → Secrets เท่านั้น ไม่เคยถูกส่งไปที่เบราว์เซอร์):
//   SHEET_MIRROR_URL     = ลิงก์ Web app ของ Apps Script (…/exec)
//   SHEET_MIRROR_SECRET  = รหัสลับเดียวกับที่ใส่ใน Script Properties ชื่อ CS_SECRET
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import "./mapping.js";

// deno-lint-ignore no-explicit-any
const M = (globalThis as any).SheetMirrorMap;
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

type Ev = { id: string; event_key: string; source_kind: string; action: string; note: string | null; snapshot: Record<string, unknown> };

async function postToSheet(url: string, secret: string, rows: unknown[]) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 55000);
  try {
    // Apps Script ตอบกลับด้วยการ redirect ไปหน้าผลลัพธ์ — fetch ตามไปให้เอง
    const r = await fetch(url, {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ secret, rows }), signal: ctl.signal, redirect: "follow",
    });
    const t = await r.text();
    let j: { ok?: boolean; error?: string; results?: unknown[] } = {};
    try { j = JSON.parse(t); } catch { throw new Error(`ชีตตอบกลับไม่ใช่ JSON (${r.status}) — ตรวจว่าลิงก์เป็น …/exec และตั้ง "Anyone" แล้ว: ${t.slice(0, 120)}`); }
    if (!j.ok) throw new Error(`ชีตไม่รับ: ${j.error || r.status}`);
    return j.results || [];
  } finally { clearTimeout(timer); }
}

Deno.serve(async (req) => {
  // รับเฉพาะคำขอที่ถือ service_role key (จาก pg_cron ผ่านฐานข้อมูล)
  const auth = req.headers.get("authorization") || "";
  if (auth !== `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`) return new Response("forbidden", { status: 403 });

  const { data, error } = await supabase.rpc("sheet_mirror_claim", { p_limit: 25 });
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  const settings = (data && data.settings) || {};
  const items = ((data && data.items) || []) as Ev[];
  const result = { sent: 0, failed: 0 };
  if (!items.length) return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });

  const mark = async (id: string, ok: boolean, err: string | null, note: string | null) => {
    await supabase.rpc("sheet_mirror_mark", { p_id: id, p_ok: ok, p_error: err, p_note: note });
    ok ? result.sent++ : result.failed++;
  };

  // แปลงทุกเหตุการณ์เป็นแถว (แปลงไม่ได้ = ผิดเฉพาะรายการนั้น)
  const plan: { ev: Ev; rows: { key: string; target: string; values: unknown }[] }[] = [];
  for (const ev of items) {
    try { plan.push({ ev, rows: M.rowsForEvent(ev, settings) }); }
    catch (e) { await mark(ev.id, false, "แปลงข้อมูลไม่ได้: " + String((e as Error).message || e), null); }
  }

  const url = Deno.env.get("SHEET_MIRROR_URL"), secret = Deno.env.get("SHEET_MIRROR_SECRET");
  let results: unknown[] = [];
  let batchError: string | null = null;
  if (!url || !secret) batchError = "ยังไม่ได้ตั้ง secret SHEET_MIRROR_URL / SHEET_MIRROR_SECRET ของ Edge Function sheet-mirror";
  else {
    try { results = await postToSheet(url, secret, plan.flatMap(p => p.rows)); }
    catch (e) { batchError = String((e as Error).message || e); }
  }

  for (const p of plan) {
    if (batchError) { await mark(p.ev.id, false, batchError, null); continue; }
    const o = M.eventOutcome(p.rows, results);
    await mark(p.ev.id, o.ok, o.ok ? null : o.error, o.ok ? o.note : null);
  }
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
});
