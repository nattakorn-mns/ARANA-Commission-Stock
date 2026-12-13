// ARANA Commission & Stock — ส่งข้อมูลสำรองเข้ากูเกิ้ลชีต แท็บใหม่ของระบบ C&S (คุณออม 14/11 รอบ 2, SQL ไฟล์ 36)
// ถูกเรียกเมื่อ: พนักงานกดบันทึก (ฐานข้อมูลสะกิดทันทีหลังบันทึกเสร็จ) · pg_cron ทุก 2 นาที (ลองใหม่) · ทุกคืน 00:05 (ส่งซ้ำย้อนหลัง 35 วัน)
//   · ปุ่ม "ทดสอบ / ส่งข้อมูลสำรองทั้งหมดตอนนี้" ในหน้าตั้งค่า
// พนักงานกดบันทึก → ฐานข้อมูลแค่จดเลขอ้างอิงลงคิว (ไม่รอชีต) → ฟังก์ชันนี้อ่าน "สถานะปัจจุบัน" ของรายการแล้วเขียนทับแถวเดิมในชีต
// ชีตล่ม = ลองใหม่ทีหลังเอง ไม่กระทบการบันทึก · ส่งซ้ำกี่ครั้งก็ได้ผลเดิม (เขียนทับแถวตามเลขอ้างอิง)
// Secrets ของฟังก์ชันนี้ (ตั้งใน Supabase → Edge Functions → Secrets เท่านั้น ไม่เคยถูกส่งไปที่เบราว์เซอร์):
//   SHEET_MIRROR_URL     = ลิงก์ Web app ของ Apps Script (…/exec)
//   SHEET_MIRROR_SECRET  = รหัสลับเดียวกับที่ใส่ใน Script Properties ชื่อ CS_SECRET
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import "./mapping.js";

// deno-lint-ignore no-explicit-any
const M = (globalThis as any).SheetMirrorMap;
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { db: { schema: "arana_cs" } });
// (คุณออม 12/2569) C&S อยู่ในฐานข้อมูล ERP ห้อง arana_cs — รหัสร่วมระหว่างฐานข้อมูลกับฟังก์ชันนี้เก็บใน arana_cs_private.app_config (notify_dispatch_key) ไม่ใช้ service role key
let CALL_TOKEN = "";
async function callToken() {
  if (!CALL_TOKEN) { const { data } = await supabase.rpc("cs_edge_config"); CALL_TOKEN = data?.notify_dispatch_key || ""; }
  return CALL_TOKEN;
}

type Ev = { id: string; gen: number; event_key: string; source_kind: string; snapshot: Record<string, unknown> | null };
type Row = { key: string; target: string; values: unknown; partial?: boolean };

const BATCH = 100;          // แถวต่อการส่ง 1 ครั้ง
const TIME_BUDGET = 40000;  // วนรับงานต่อได้ไม่เกิน 40 วินาทีต่อการเรียก 1 ครั้ง (ที่เหลือรอบถัดไป)

async function postToSheet(url: string, secret: string, rows: Row[]) {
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
  // รับเฉพาะคำขอที่ถือ service_role key (จากฐานข้อมูลผ่าน pg_net)
  const auth = req.headers.get("authorization") || "";
  const tok = await callToken();
  if (!tok || auth !== `Bearer ${tok}`) return new Response("forbidden", { status: 403 });

  const url = Deno.env.get("SHEET_MIRROR_URL"), secret = Deno.env.get("SHEET_MIRROR_SECRET");
  const result = { sent: 0, failed: 0, rounds: 0 };
  const started = Date.now();
  const mark = async (ev: Ev, ok: boolean, err: string | null, note: string | null) => {
    await supabase.rpc("sheet_mirror_mark", { p_id: ev.id, p_ok: ok, p_error: err, p_note: note, p_gen: ev.gen ?? null });
    ok ? result.sent++ : result.failed++;
  };

  while (Date.now() - started < TIME_BUDGET) {
    const { data, error } = await supabase.rpc("sheet_mirror_claim", { p_limit: BATCH });
    if (error) return new Response(JSON.stringify({ ...result, error: error.message }), { status: 500 });
    const items = ((data && data.items) || []) as Ev[];
    if (!items.length) break;
    result.rounds++;

    // แปลงทุกรายการเป็นแถว (แปลงไม่ได้ = ผิดเฉพาะรายการนั้น)
    const plan: { ev: Ev; rows: Row[] }[] = [];
    for (const ev of items) {
      try { plan.push({ ev, rows: M.rowsForEvent(ev) }); }
      catch (e) { await mark(ev, false, "แปลงข้อมูลไม่ได้: " + String((e as Error).message || e), null); }
    }

    let results: unknown[] = [];
    let batchError: string | null = null;
    if (!url || !secret) batchError = "ยังไม่ได้ตั้ง secret SHEET_MIRROR_URL / SHEET_MIRROR_SECRET ของ Edge Function sheet-mirror";
    else {
      try { results = await postToSheet(url, secret, plan.flatMap(p => p.rows)); }
      catch (e) { batchError = String((e as Error).message || e); }
    }
    for (const p of plan) {
      if (batchError) { await mark(p.ev, false, batchError, null); continue; }
      const o = M.eventOutcome(p.rows, results);
      await mark(p.ev, o.ok, o.ok ? null : o.error, o.ok ? o.note : null);
    }
    if (batchError || items.length < BATCH) break;   // ชีตมีปัญหา = หยุดรอบนี้ ให้ลองใหม่ตามเวลา
  }
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
});
