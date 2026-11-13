// Checks SQL 33 (เทียบกับ ERP: สำเนาค่าคอม ERP แบบใหม่ + ข้อมูลหน้าเทียบ + เรื่องที่พนักงานแจ้ง) on the local replica. (คุณออม 14/11)
// Nothing here touches Supabase. Run: node tests/replica/erp-compare.test.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { makeDb, helpers, applyBase, stripExtensions, SQL_1012, REPO } from './setup.mjs';

const db = await makeDb();
const { rpc, q1, check, report } = helpers(db);
await applyBase(db);
await db.exec(`alter table users add column if not exists password_hash text, add column if not exists position text;
alter table deposits add column if not exists audited_by uuid, add column if not exists audited_at timestamptz, add column if not exists program_id uuid;
update users set password_hash = public.crypt('pw', public.gen_salt('bf'));
create or replace function extensions.crypt(text, text) returns text language sql as $$ select public.crypt($1, $2) $$;
create or replace function extensions.gen_salt(text) returns text language sql as $$ select public.gen_salt($1) $$;`);
const sess = fs.readFileSync(REPO + '/supabase/migrations/20260912103000_secure_app_sessions.sql', 'utf8').replace(/\r\n/g, '\n');
const cs = sess.indexOf('create or replace function public.create_app_session');
await db.exec(sess.slice(cs, sess.indexOf('$$;', sess.indexOf('as $$', cs) + 5) + 3));
const mig = fs.readFileSync(REPO + '/supabase/migrations/20260912090000_shared_opd_and_deposits.sql', 'utf8').replace(/\r\n/g, '\n');
const cd = mig.indexOf('create or replace function public.create_deposit');
await db.exec(mig.slice(cd, mig.indexOf('$$;', mig.indexOf('as $$', cd) + 5) + 3));
await db.exec(fs.readFileSync(SQL_1012 + '06_รับของเข้า-เลขPO-ล็อต-วันหมดอายุ.sql', 'utf8'));
for (const f of ['09_ดึงข้อมูลจากERPอัตโนมัติ.sql', '12_นำส่งERP-รับของตามPO-เทียบเบิก.sql', '05_แจ้งเตือนTelegram-LINE-สรุปรายวัน.sql'])
  await db.exec(stripExtensions(fs.readFileSync(SQL_1012 + f, 'utf8')));
for (const f of ['13_HNตรงกับERP-รายชื่อลูกค้า.sql', '15_เชื่อมมัดจำ-รอยืนยัน-ข้ามสาขา.sql', '17_เข้าสู่ระบบด้วยบัญชีERP.sql', '18_รอบ2-ตั้งค่า-ขอแก้ไข-ประวัติ.sql',
                 '19_โอนข้ามสาขา2ขั้น-รับโอน.sql', '21_รอบ5-แจ้งเตือนรูปแบบเดิม-ค่าคอมปิดแชท.sql', '23_ห้องแจ้งเตือน-รูปแบบข้อความตั้งค่าเอง.sql'])
  await db.exec(fs.readFileSync(SQL_1012 + f, 'utf8'));
await db.exec(`update users set role = 'Admin' where username = 'acct';
insert into users(username, name, nickname, role, branch_id) select 'caudit', 'ตรวจคอม', 'ตอ', 'CommissionAudit', id from branches where name = 'พิษณุโลก';
insert into private.app_sessions(token_hash, user_id, expires_at) select digest(username, 'sha256'), id, now() + interval '1 day' from users where username in ('caudit');
update users set erp_emp_code = 'EMP1', name = 'ฝน  ใจดี' where username = 'front';
update users set erp_emp_code = 'EMP2', name = 'มายด์ สวยงาม' where username = 'other';
create or replace function public.get_pending_bills() returns table(id uuid, hn text, customer_name text, bill_date date, branch_name text, created_by_name text, status text)
language sql stable as $f$ select b.id, b.hn, b.customer_name, b.bill_date, br.name, u.name, b.status from bills b left join branches br on br.id = b.branch_id
  left join users u on u.id = b.created_by where b.commission_status = 'รอตรวจสอบ' order by b.bill_date, b.created_at $f$;`);
for (const f of ['25_บันทึกร่าง.sql', '26_ใบของฉัน-แก้ไขยกเลิก-ติดตามการแชร์.sql', '27_ยืนยันยอดสรุปรายวัน-สรุปสิ้นวัน-ตีกลับ.sql',
                 '28_สรุปสิ้นวันเฉพาะคนที่ยังไม่ยืนยันยอด.sql', '29_สรุปฉบับแก้ไขบอกส่วนต่าง.sql', '30_แก้รูรั่วสต๊อก.sql', '31_ฟอร์มคลัง-รูป-แจ้งเตือนไลน์.sql'])
  await db.exec(stripExtensions(fs.readFileSync(SQL_1012 + f, 'utf8')));
await db.exec(fs.readFileSync(SQL_1012 + '32_ตารางผู้ตรวจ-CRM.sql', 'utf8'));
const sql33 = fs.readFileSync(SQL_1012 + '33_เทียบค่าคอมกับERP.sql', 'utf8');
const today = (await q1(`select to_char((now() at time zone 'Asia/Bangkok')::date,'YYYY-MM-DD') d`)).d;
const apply = async (ds, rows, first = true, done = true) => (await q1(`select public.erp_apply_page($1, $2::jsonb, $3, $4) n`, [ds, JSON.stringify(rows), first, done])).n;
const sc = (i, o = {}) => ({ id: `00000000-0000-0000-0000-0000000005${String(i).padStart(2, '0')}`, service_date: today, branch: 'สาขาพิษณุโลก', customer_hn: 'HN0001',
  service_name: 'โบท็อกซ์', staff_commissions: [{ name: 'ฝน ใจดี', amount: 80, source: 'service_usage', emp_code: 'EMP1' }], total_staff_amount: 80,
  updated_at: `2026-11-14T00:00:${String(i).padStart(2, '0')}Z`, ...o });

await check('33 runs twice; old-shape ERP page still applies (no new fields → not voided)', async () => {
  await db.exec(sql33);
  const r = (await db.exec(sql33)).at(-1).rows[0];
  assert.deepEqual(Object.values(r).map(Number).slice(0, 2), [7, 5]);
  await apply('service_commissions', [sc(1)]);
  const row = await q1(`select voided, receipt_no from erp_service_commissions where id = '${sc(1).id}'`);
  assert.deepEqual([row.voided, row.receipt_no], [false, null]);
  assert.equal((await q1(`select count(*)::int n from private.app_config where key = 'erp_sc_full_repull'`)).n, 0, 'old shape does not trigger a full re-pull');
});
await check('new-shape ERP page: voided/base/receipt no/keyed-by stored · triggers one full re-pull, then incremental again', async () => {
  await apply('service_commissions', [sc(1, { voided: true, voided_at: '2026-11-14T01:00:00Z', base_amount: 5000, receipt_no: 'RC-1', keyed_by_name: 'แนน',
    created_at: '2026-11-13T00:00:00Z', updated_at: '2026-11-14T01:00:00Z' })]);
  const row = await q1(`select voided, base_amount::numeric b, receipt_no, keyed_by_name, erp_created_at is not null c from erp_service_commissions where id = '${sc(1).id}'`);
  assert.deepEqual([row.voided, Number(row.b), row.receipt_no, row.keyed_by_name, row.c], [true, 5000, 'RC-1', 'แนน', true]);
  let cur = (await q1(`select public.erp_sync_cursor('service_commissions') c`)).c;
  assert.equal(cur.since, null, 'full re-pull starts from the beginning');
  await apply('service_commissions', [sc(2, { voided: false })], true, false);
  cur = (await q1(`select public.erp_sync_cursor('service_commissions') c`)).c;
  assert.equal(cur.since, null, 'still running (interrupted run restarts)');
  await apply('service_commissions', [sc(3, { voided: false })], true, true);
  assert.equal((await q1(`select value from private.app_config where key = 'erp_sc_full_repull'`)).value, 'done');
  cur = (await q1(`select public.erp_sync_cursor('service_commissions') c`)).c;
  assert.ok(cur.since, 'back to incremental');
  await apply('service_commissions', [sc(4, { voided: false })]);
  assert.equal((await q1(`select value from private.app_config where key = 'erp_sc_full_repull'`)).value, 'done', 'only once');
});

let bill1;
await check('compare data: staff sees only own lines (other staff ERP lines stripped) · auditor sees all · range limit', async () => {
  bill1 = await rpc('front', 'create_opd_bill', { p_payload: { branch_name: 'พิษณุโลก', hn: 'HN0001', customer_name: 'ลูกค้า หนึ่ง', date: today,
    services: [{ program_code: 'PG1', price: 5000, commission: 100 }],
    sales: [{ type: 'crosssell', new_program: 'Filler 1 cc', new_price: 20000, pay_type: 'จ่ายเต็ม', amount_paid: 20000, commission_base: 20000, commission_pct: 1.5, commission_amt: 300 }] } });
  await rpc('other', 'create_opd_bill', { p_payload: { branch_name: 'แม่สอด', hn: 'HN0002', customer_name: 'ลูกค้า สอง', date: today, services: [{ program_code: 'PG1', price: 5000, commission: 50 }] } });
  await apply('service_commissions', [sc(5, { voided: false, staff_commissions: [
    { name: 'ฝน ใจดี', amount: 80, source: 'service_usage', emp_code: 'EMP1' }, { name: 'มายด์ สวยงาม', amount: 77, source: 'service_usage', emp_code: 'EMP2' },
    { name: 'ฝน  ใจดี', amount: 250, commission_amount: 250, hand_fee_amount: 0, source: 'receipt' }] })]);
  const from = today, to = today;
  const mine = (await q1(`select public.erp_compare_data('front', $1::date, $2::date, null) r`, [from, to])).r;
  assert.equal(mine.scope, 'own');
  assert.deepEqual(mine.cs_lines.map(l => [l.src, l.fee_kind, Number(l.amount)]).sort(), [['sale', 'ค่าคอม', 300], ['service', 'ค่ามือ', 100]]);
  const row5 = mine.erp_rows.find(r => r.id === sc(5).id);
  assert.deepEqual(row5.staff_commissions.map(l => Number(l.amount)), [80, 250], 'other staff line removed; name match without emp_code kept');
  assert.ok(!mine.erp_rows.some(r => r.id === sc(1).id), 'voided ERP rows not sent');
  const asOther = (await q1(`select public.erp_compare_data('front', $1::date, $2::date, (select id from users where username='other')) r`, [from, to])).r;
  assert.ok(asOther.cs_lines.every(l => Number(l.amount) !== 50), 'staff cannot look at someone else');
  const all = (await q1(`select public.erp_compare_data('caudit', $1::date, $2::date, null) r`, [from, to])).r;
  assert.equal(all.scope, 'all'); assert.equal(all.cs_lines.length, 3);
  assert.equal(all.erp_rows.find(r => r.id === sc(5).id).staff_commissions.length, 3);
  await assert.rejects(q1(`select public.erp_compare_data('front', '2026-01-01', '2026-12-31', null)`), /BAD_RANGE/);
});

let rep1;
await check('ERP wrong: prepare → finish (sent) → ERP status pulled back → "หน้าร้านแก้แล้ว" · retry after failure reuses the report', async () => {
  const staff = (await q1(`select id from users where username='front'`)).id;
  const p = { staff_user_id: staff, match_key: 'k1', fee_kind: 'ค่ามือ', line_date: today, branch: 'พิษณุโลก', hn: 'HN0001', customer_name: 'ลูกค้า หนึ่ง',
    program: 'โบท็อกซ์', cs_amount: 100, erp_amount: 80, cs_ids: ['cs:service:x'], erp_ids: [`erp:${sc(5).id}:0:hand`], erp_sc_id: sc(5).id, note: 'ควรเป็น 100' };
  const prep = (await q1(`select public.erp_compare_report_prepare('front', $1::jsonb) r`, [JSON.stringify(p)])).r;
  rep1 = prep.report_id;
  assert.deepEqual([prep.erp_payload.staff_emp_code, prep.erp_payload.reporter_emp_code, prep.erp_payload.service_commission_id, Number(prep.erp_payload.cs_amount)],
    ['EMP1', 'EMP1', sc(5).id, 100]);
  await q1(`select public.erp_compare_report_finish($1, false, null, 'ERP ตอบกลับ 500')`, [rep1]);
  assert.equal((await q1(`select status from erp_compare_reports where id=$1`, [rep1])).status, 'ส่งไม่สำเร็จ');
  const again = (await q1(`select public.erp_compare_report_prepare('front', $1::jsonb) r`, [JSON.stringify(p)])).r;
  assert.equal(again.report_id, rep1, 'same reference → ERP does not create twice');
  await q1(`select public.erp_compare_report_finish($1, true, '00000000-0000-0000-0000-0000000009e1', null)`, [rep1]);
  assert.equal((await q1(`select status from erp_compare_reports where id=$1`, [rep1])).status, 'ส่งแล้ว');
  await assert.rejects(q1(`select public.erp_compare_report_prepare('front', $1::jsonb)`, [JSON.stringify(p)]), /ALREADY_REPORTED/);
  await assert.rejects(q1(`select public.erp_compare_report_prepare('other', $1::jsonb)`, [JSON.stringify(p)]), /NOT_YOUR_LINE/);
  await apply('cs_commission_reports', [{ id: rep1, erp_report_id: '00000000-0000-0000-0000-0000000009e1', status: 'แก้แล้ว', resolve_note: 'แก้ในคิวแล้ว',
    resolved_by_name: 'แนน', updated_at: '2026-11-14T03:00:00Z' }]);
  const r = await q1(`select status, erp_note, erp_resolved_by from erp_compare_reports where id=$1`, [rep1]);
  assert.deepEqual([r.status, r.erp_note, r.erp_resolved_by], ['หน้าร้านแก้แล้ว', 'แก้ในคิวแล้ว', 'แนน']);
  await assert.rejects(q1(`select public.erp_compare_report_cancel('front', $1)`, [rep1]), /ALREADY_HANDLED/);
  const seen = (await q1(`select public.erp_compare_data('front', $1::date, $1::date, null) r`, [today])).r.reports;
  assert.equal(seen.find(x => x.id === rep1).status, 'หน้าร้านแก้แล้ว');
});
await check('ERP wrong cancel: sent report → needs ERP first; finish closes it · not-yet-sent closes locally', async () => {
  const staff = (await q1(`select id from users where username='front'`)).id;
  const p = { staff_user_id: staff, match_key: 'k2', fee_kind: 'ค่าคอม', line_date: today, cs_amount: 300, erp_amount: 250 };
  const id = (await q1(`select public.erp_compare_report_prepare('front', $1::jsonb) r`, [JSON.stringify(p)])).r.report_id;
  await q1(`select public.erp_compare_report_finish($1, true, null, null)`, [id]);
  const c = (await q1(`select public.erp_compare_report_cancel('front', $1) r`, [id])).r;
  assert.equal(c.needs_erp, true);
  await q1(`select public.erp_compare_report_cancel_finish($1, 'พนักงานยกเลิก')`, [id]);
  assert.equal((await q1(`select status from erp_compare_reports where id=$1`, [id])).status, 'ยกเลิก');
  // แจ้งใหม่ได้หลังยกเลิก
  const id2 = (await q1(`select public.erp_compare_report_prepare('front', $1::jsonb) r`, [JSON.stringify(p)])).r.report_id;
  assert.notEqual(id2, id);
  await q1(`select public.erp_compare_report_finish($1, false, null, 'x')`, [id2]);
  const c2 = (await q1(`select public.erp_compare_report_cancel('front', $1) r`, [id2])).r;
  assert.deepEqual([c2.needs_erp, c2.status], [false, 'ยกเลิก']);
});
await check('I was wrong: note required · duplicate blocked · auditor takes it (staff cannot) · undo · cancel', async () => {
  const staff = (await q1(`select id from users where username='front'`)).id;
  const p = { staff_user_id: staff, match_key: 'k3', fee_kind: 'ค่าคอม', line_date: today, cs_amount: 300, erp_amount: 250, bill_id: bill1, note: '' };
  await assert.rejects(q1(`select public.erp_compare_report_me_wrong('front', $1::jsonb)`, [JSON.stringify(p)]), /NOTE_REQUIRED/);
  p.note = 'ใส่ยอดตั้งต้นผิด'; p.edit_request_ok = true;
  const id = (await q1(`select public.erp_compare_report_me_wrong('front', $1::jsonb) r`, [JSON.stringify(p)])).r;
  await assert.rejects(q1(`select public.erp_compare_report_me_wrong('front', $1::jsonb)`, [JSON.stringify(p)]), /ALREADY_REPORTED/);
  await assert.rejects(q1(`select public.erp_compare_report_prepare('front', $1::jsonb)`, [JSON.stringify(p)]), /ALREADY_REPORTED/);
  await assert.rejects(q1(`select public.erp_compare_ack('front', $1, null, false)`, [id]), /FORBIDDEN/);
  await q1(`select public.erp_compare_ack('caudit', $1, 'แก้บิลได้เลย', false)`, [id]);
  assert.equal((await q1(`select status from erp_compare_reports where id=$1`, [id])).status, 'ผู้ตรวจรับเรื่อง');
  await assert.rejects(q1(`select public.erp_compare_report_cancel('front', $1)`, [id]), /ALREADY_HANDLED/);
  await q1(`select public.erp_compare_ack('caudit', $1, null, true)`, [id]);
  const c = (await q1(`select public.erp_compare_report_cancel('front', $1) r`, [id])).r;
  assert.deepEqual([c.needs_erp, c.status], [false, 'ยกเลิก']);
  await assert.rejects(q1(`select public.erp_compare_report_cancel('other', $1)`, [id]), /FORBIDDEN/);
  assert.equal((await q1(`select count(*)::int n from audit_logs where target_type = 'erp_compare_report'`)).n, 1);
});
await check('service-only functions refuse app sessions role checks; 33 again keeps reports + mirror', async () => {
  const before = (await q1(`select count(*)::int n from erp_compare_reports`)).n;
  await db.exec(sql33);
  assert.equal((await q1(`select count(*)::int n from erp_compare_reports`)).n, before);
  assert.equal((await q1(`select voided from erp_service_commissions where id = '${sc(1).id}'`)).voided, true);
  await assert.rejects(q1(`select public.erp_compare_data('nobody', '2026-11-01', '2026-11-02', null)`), /SESSION/);
});
report();
