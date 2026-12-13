// ARANA Staff — เชื่อมกับ ERP
// 1) ดึงข้อมูล (อ่านอย่างเดียว) ผ่าน ext_read_pull → บันทึกในฐานข้อมูลส่วนขยาย
//    เรียกโดย pg_cron (05:00 ทุกชุด, 11:00/17:00 เฉพาะ PO) หรือปุ่ม "ดึงจาก ERP ตอนนี้"
// 2) นำส่งเข้า ERP (action "push") ผ่าน ext_write_post / ext_write_reverse — ปุ่มในห้องตรวจของบัญชี
// Secrets: ERP_ANON_KEY, ERP_EXT_READ_KEY, ERP_EXT_WRITE_KEY, ERP_PULL_TOKEN — ไม่เคยถูกส่งออกไปที่เบราว์เซอร์
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// (คุณออม 12/2569) C&S ย้ายมาอยู่ในฐานข้อมูล ERP แล้ว (ห้อง arana_cs) — ฟังก์ชันนี้อยู่โปรเจกต์เดียวกับ ERP
// กุญแจเชื่อม ERP เก็บในฐานข้อมูล (arana_cs_private.app_config) อ่านผ่าน cs_edge_config เฉพาะ service role — ไม่ต้องตั้ง Secret เอง
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const local = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { db: { schema: "arana_cs" } });
const ERP_URL = SB_URL;
const ERP_ANON = Deno.env.get("ERP_ANON_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
let ERP_KEY = "", ERP_WRITE_KEY = "", PULL_TOKEN = "";
async function loadCfg() {
  if (ERP_KEY && ERP_WRITE_KEY && PULL_TOKEN) return;
  const { data, error } = await local.rpc("cs_edge_config");
  if (error) throw new Error("อ่านค่าเชื่อมต่อไม่สำเร็จ: " + error.message);
  ERP_KEY = data?.erp_ext_read_key || ""; ERP_WRITE_KEY = data?.erp_ext_write_key || ""; PULL_TOKEN = data?.erp_pull_key || "";
}

// ชุดที่ ERP ส่งมาทั้งหมดทุกครั้ง vs ชุดที่ดึงเฉพาะที่เปลี่ยน
const FULL = new Set(["stock_balance", "open_purchase_orders"]);
const DATASETS = ["employees", "stock_items", "stock_balance", "open_purchase_orders", "service_commissions", "deposits",
  "dispense_items", "ext_write_status", "customers", "courses", "services",
  // (คุณออม 14/11, SQL ไฟล์ 33) สถานะเรื่อง "ERP ผิด แจ้งหน้าร้านแก้" จากเมนูใหม่ใน ERP — ERP ยังไม่ขึ้น migration = บันทึกเป็น error ของชุดนี้เท่านั้น
  "cs_commission_reports"];
// ชุดใหม่ (SQL ไฟล์ 12) บันทึกด้วยฟังก์ชันแยก
const EXT = new Set(["dispense_items", "ext_write_status", "customers"]);
// คอร์ส/บริการ (SQL ไฟล์ 16) → โปรแกรมบริการแยกสาขา
const PROG = new Set(["courses", "services"]);
const PAGE = 1000;
const MAX_PAGES = 50; // กันวนไม่จบ

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function erpRpc(fn: string, body: Record<string, unknown>) {
  const r = await fetch(`${ERP_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: ERP_ANON, Authorization: `Bearer ${ERP_ANON}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || j.hint || `ERP ตอบกลับ ${r.status}`);
  return j;
}

async function erpPage(dataset: string, since: string | null, afterId: string | null) {
  return await erpRpc("ext_read_pull", { p_key: ERP_KEY, p_dataset: dataset, p_since: since, p_after_id: afterId, p_limit: PAGE }) as
    { rows: unknown[]; count: number; next_cursor: { since: string; after_id: string } | null };
}

async function pullDataset(dataset: string) {
  let since: string | null = null, afterId: string | null = null;
  if (!FULL.has(dataset)) {
    const { data } = await local.rpc("erp_sync_cursor", { p_dataset: dataset });
    since = data?.since ?? null; afterId = data?.after_id ?? null;
  }
  let total = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await erpPage(dataset, since, afterId);
    const done = !res.next_cursor;
    const args = { p_dataset: dataset, p_rows: res.rows || [], p_full_first: page === 0, p_done: done };
    const { data, error } = PROG.has(dataset)
      ? await local.rpc("erp_apply_programs", args)
      : EXT.has(dataset)
      ? await local.rpc("erp_apply_page_ext", args)
      : await local.rpc("erp_apply_page", { ...args, p_error: null });
    if (error) throw new Error(`บันทึก ${dataset} ไม่สำเร็จ: ${error.message}`);
    total += Number(data) || 0;
    if (done) break;
    since = res.next_cursor!.since; afterId = res.next_cursor!.after_id;
  }
  return total;
}

// นำส่ง/ยกเลิกใบเดียว: ฐานข้อมูลตรวจสิทธิ์จาก session ของคนกดปุ่มและสร้างข้อมูลที่จะส่ง แล้วบันทึกผลกลับ
async function push(sessionToken: string, requestId: string, op: string, note: string) {
  if (!ERP_ANON || !ERP_WRITE_KEY) return json({ ok: false, error: "ยังไม่ได้ตั้ง Secret ERP_EXT_WRITE_KEY" }, 500);

  // ถอยการอนุมัติใบที่ส่งเข้า ERP แล้ว (คุณออม 14/11, SQL ไฟล์ 30): ให้ ERP ยกเลิกก่อน สำเร็จแล้วค่อยคืนของในระบบนี้
  // ERP ไม่ยอมยกเลิก → ไม่แตะระบบนี้เลย ส่งเหตุผลจาก ERP กลับไปให้ผู้ตรวจ
  if (op === "revert") {
    const { data: rp, error: rpErr } = await local.rpc("erp_revert_prepare", { p_session_token: sessionToken, p_request_id: requestId, p_note: note });
    if (rpErr) return json({ ok: false, error: rpErr.message, stage: "check" });
    try {
      await erpRpc("ext_write_reverse", { p_key: ERP_WRITE_KEY, p_ext_ref: rp.ext_ref, p_reason: rp.reason, p_by_emp_code: rp.by_emp_code });
    } catch (e) {
      return json({ ok: false, error: String((e as Error).message || e), stage: "erp" });
    }
    const { data: fin, error: finErr } = await local.rpc("erp_revert_finish", { p_session_token: sessionToken, p_request_id: requestId, p_note: note });
    if (finErr) return json({ ok: false, error: "ยกเลิกใน ERP แล้ว แต่คืนของในระบบนี้ไม่สำเร็จ: " + finErr.message + " — แจ้งผู้ดูแลระบบ", stage: "app" });
    return json({ ok: true, ...(fin || {}) });
  }

  const { data: prep, error } = await local.rpc("erp_push_prepare", { p_session_token: sessionToken, p_request_id: requestId, p_op: op });
  if (error) return json({ ok: false, error: error.message }, 400);

  if (op === "reverse") {
    try {
      await erpRpc("ext_write_reverse", { p_key: ERP_WRITE_KEY, p_ext_ref: prep.ext_ref, p_reason: prep.reason, p_by_emp_code: prep.by_emp_code });
      await local.rpc("erp_push_finish", { p_request_id: requestId, p_op: op, p_ok: true, p_doc_no: null, p_error: null });
      return json({ ok: true });
    } catch (e) {
      const msg = String((e as Error).message || e);
      await local.rpc("erp_push_finish", { p_request_id: requestId, p_op: op, p_ok: false, p_doc_no: null, p_error: msg });
      return json({ ok: false, error: msg });
    }
  }

  let docNo: string | null = null;
  try {
    for (const d of prep.docs as { kind: string; ext_ref: string; payload: unknown }[]) {
      const res = await erpRpc("ext_write_post", { p_key: ERP_WRITE_KEY, p_kind: d.kind, p_ext_ref: d.ext_ref, p_payload: d.payload });
      docNo = res.erp_doc_no || docNo;
    }
    await local.rpc("erp_push_finish", { p_request_id: requestId, p_op: op, p_ok: true, p_doc_no: docNo, p_error: null });
    return json({ ok: true, erp_doc_no: docNo });
  } catch (e) {
    // โอน: ถ้าส่งออกผ่านแต่รับไม่ผ่าน เก็บเลขใบโอนไว้ กดส่งซ้ำได้ (ERP ไม่ลงซ้ำ)
    const msg = String((e as Error).message || e);
    await local.rpc("erp_push_finish", { p_request_id: requestId, p_op: op, p_ok: false, p_doc_no: docNo, p_error: msg });
    return json({ ok: false, error: msg, erp_doc_no: docNo });
  }
}

// อนุมัติคำขอแก้ไขใบสต๊อกที่ส่ง ERP แล้ว (คุณออม 14/11, SQL ไฟล์ 35):
// ตรวจ → ERP ยกเลิกใบเดิม (ext_write_reverse) → ทำในระบบนี้ (คืนของ + ใบใหม่) → ส่งใบใหม่เข้า ERP ให้เอง
// ERP ไม่ยอมยกเลิก = ไม่มีอะไรเปลี่ยนในระบบนี้ (stage "erp") · ใบใหม่ส่งไม่ผ่าน = ใบใหม่ค้าง "ส่งไม่สำเร็จ" กดส่งซ้ำได้
async function correction(sessionToken: string, correctionId: string, note: string) {
  if (!ERP_ANON || !ERP_WRITE_KEY) return json({ ok: false, error: "ยังไม่ได้ตั้ง Secret ERP_EXT_WRITE_KEY" }, 500);
  const { data: prep, error } = await local.rpc("stock_correction_prepare", { p_session_token: sessionToken, p_id: correctionId });
  if (error) return json({ ok: false, error: error.hint || error.message, stage: "check" });
  if (prep.stage === "S2") {
    try {
      await erpRpc("ext_write_reverse", { p_key: ERP_WRITE_KEY, p_ext_ref: prep.ext_ref, p_reason: prep.reason, p_by_emp_code: prep.by_emp_code });
    } catch (e) {
      return json({ ok: false, error: String((e as Error).message || e), stage: "erp" });
    }
  } else {
    return json({ ok: false, error: "ใบนี้ไม่ต้องยกเลิกใน ERP แล้ว กรุณารีเฟรชหน้าแล้วกดอนุมัติอีกครั้ง", stage: "check" });
  }
  const { data: fin, error: finErr } = await local.rpc("stock_correction_finish", { p_session_token: sessionToken, p_id: correctionId, p_note: note || null });
  if (finErr) {
    return json({ ok: false, error: "ยกเลิกใน ERP แล้ว แต่แก้ในระบบนี้ไม่สำเร็จ: " + (finErr.hint || finErr.message) + " — แจ้งผู้ดูแลระบบ", stage: "app" });
  }
  const sent: Record<string, unknown>[] = [];
  for (const id of ((fin?.send || []) as string[])) {
    const r = await push(sessionToken, id, "send", "");
    sent.push({ request_id: id, ...(await r.json().catch(() => ({}))) });
  }
  return json({ ok: true, ...(fin || {}), sent });
}

// "ERP ผิด แจ้งหน้าร้านแก้" (คุณออม 14/11): บันทึกเรื่องในระบบนี้ก่อน → ส่งเข้า ERP (ext_cs_report_mismatch) → บันทึกผล
// ส่งซ้ำใช้เลขเรื่องเดิม ERP ไม่สร้างเรื่องซ้ำ
async function compareReport(sessionToken: string, payload: Record<string, unknown>) {
  const { data: prep, error } = await local.rpc("erp_compare_report_prepare", { p_session_token: sessionToken, p_payload: payload });
  if (error) return json({ ok: false, error: error.hint || error.message });
  try {
    const res = await erpRpc("ext_cs_report_mismatch", { p_key: ERP_WRITE_KEY, p_cs_ref: prep.report_id, p_payload: prep.erp_payload });
    await local.rpc("erp_compare_report_finish", { p_report_id: prep.report_id, p_ok: true, p_erp_report_id: res.erp_report_id || null, p_error: null });
    return json({ ok: true, report_id: prep.report_id, erp_report_id: res.erp_report_id || null });
  } catch (e) {
    const msg = String((e as Error).message || e);
    await local.rpc("erp_compare_report_finish", { p_report_id: prep.report_id, p_ok: false, p_erp_report_id: null, p_error: msg });
    return json({ ok: false, error: "ส่งเข้า ERP ไม่สำเร็จ: " + msg, report_id: prep.report_id });
  }
}

// ยกเลิกเรื่องที่ส่งเข้า ERP แล้ว: ERP ยกเลิกก่อน (ถ้าหน้าร้านแก้ไปแล้วจะยกเลิกไม่ได้) แล้วค่อยปิดเรื่องในระบบนี้
async function compareCancel(sessionToken: string, reportId: string) {
  if (!reportId) return json({ ok: false, error: "ข้อมูลไม่ครบ" }, 400);
  const { data: chk, error } = await local.rpc("erp_compare_report_cancel", { p_session_token: sessionToken, p_report_id: reportId });
  if (error) return json({ ok: false, error: error.hint || error.message });
  if (!chk?.needs_erp) return json({ ok: true, status: chk?.status || "ยกเลิก" });
  try {
    const res = await erpRpc("ext_cs_report_cancel", { p_key: ERP_WRITE_KEY, p_cs_ref: reportId, p_reason: "พนักงานยกเลิกเรื่องจาก Commission & Stock" });
    const erpStatus = res.missing ? null : (res.status ?? null);
    await local.rpc("erp_compare_report_cancel_finish", { p_report_id: reportId, p_erp_status: erpStatus });
    if (res.ok === false) return json({ ok: false, error: `หน้าร้านจัดการเรื่องนี้แล้ว (${res.status}) ยกเลิกไม่ได้` });
    return json({ ok: true, status: "ยกเลิก" });
  } catch (e) {
    return json({ ok: false, error: "ยกเลิกที่ ERP ไม่สำเร็จ: " + String((e as Error).message || e) });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  try { await loadCfg(); } catch (e) { return json({ ok: false, error: String((e as Error).message || e) }, 500); }

  // เข้าสู่ระบบด้วยบัญชี ERP: แลกรหัสใช้ครั้งเดียวจากหน้า ERP เป็นรหัสพนักงาน แล้วออก session ของ ARANA Staff
  if (body.action === "erp_login") {
    const code = String(body.code || ""), state = String(body.state || "");
    if (!/^[0-9a-f]{64}$/i.test(code) || !state) return json({ ok: false, error: "ลิงก์เข้าสู่ระบบไม่ถูกต้อง" }, 400);
    try {
      const who = await erpRpc("ext_redeem_login_code", { p_key: ERP_KEY, p_code: code, p_state: state });
      if (!who?.emp_code || who.active === false) return json({ ok: false, error: "บัญชี ERP นี้ไม่ได้ผูกกับพนักงานที่ยังทำงานอยู่" });
      const { data, error } = await local.rpc("erp_issue_app_session", { p_emp_code: who.emp_code });
      if (error) return json({ ok: false, error: error.message }, 500);
      if (!data) return json({ ok: false, error: `ยังไม่มีบัญชี ARANA Staff สำหรับรหัสพนักงาน ${who.emp_code} — แจ้งผู้ดูแลระบบ` });
      return json({ ok: true, user: data });
    } catch (e) {
      return json({ ok: false, error: String((e as Error).message || e) });
    }
  }

  // เทียบกับ ERP (คุณออม 14/11, SQL ไฟล์ 33): ยืนยันตัวตนด้วย session ของผู้ใช้ (ตรวจในฐานข้อมูล)
  if (body.action === "compare_report" || body.action === "compare_cancel") {
    const token = String(body.session_token || "");
    if (!token) return json({ ok: false, error: "ข้อมูลไม่ครบ" }, 400);
    if (!ERP_ANON || !ERP_WRITE_KEY) return json({ ok: false, error: "ยังไม่ได้ตั้ง Secret ERP_EXT_WRITE_KEY" }, 500);
    return body.action === "compare_report"
      ? await compareReport(token, (body.payload || {}) as Record<string, unknown>)
      : await compareCancel(token, String(body.report_id || ""));
  }

  // ปุ่มในห้องตรวจ: ยืนยันตัวตนด้วย session ของผู้ใช้ (ตรวจในฐานข้อมูล)
  if (body.action === "push") {
    const token = String(body.session_token || ""), requestId = String(body.request_id || ""), op = String(body.op || "send");
    if (!token || !requestId || !["send", "reverse", "revert"].includes(op)) return json({ ok: false, error: "ข้อมูลไม่ครบ" }, 400);
    return await push(token, requestId, op, String(body.note || ""));
  }
  // อนุมัติคำขอแก้ไขใบสต๊อกที่ส่ง ERP แล้ว (คุณออม 14/11, SQL ไฟล์ 35)
  if (body.action === "correction") {
    const token = String(body.session_token || ""), id = String(body.correction_id || "");
    if (!token || !id) return json({ ok: false, error: "ข้อมูลไม่ครบ" }, 400);
    return await correction(token, id, String(body.note || ""));
  }

  // ดึงข้อมูล: รหัสลับร่วมระหว่างฐานข้อมูล (private.app_config erp_pull_key) กับฟังก์ชันนี้ (Secret ERP_PULL_TOKEN)
  const token = PULL_TOKEN;
  if (!token || req.headers.get("authorization") !== `Bearer ${token}`) {
    return new Response("forbidden", { status: 403, headers: CORS });
  }
  if (!ERP_ANON || !ERP_KEY) return json({ error: "ยังไม่ได้ตั้ง Secrets ERP_ANON_KEY / ERP_EXT_READ_KEY" }, 500);
  const wanted = Array.isArray(body.datasets) ? DATASETS.filter((d) => (body.datasets as string[]).includes(d)) : DATASETS;
  const result: Record<string, number | string> = {};
  for (const ds of wanted) {
    try { result[ds] = await pullDataset(ds); }
    catch (e) {
      const msg = String((e as Error).message || e);
      result[ds] = "error: " + msg;
      await local.rpc("erp_apply_page", { p_dataset: ds, p_rows: [], p_full_first: false, p_done: true, p_error: msg });
    }
  }
  return json(result);
});
