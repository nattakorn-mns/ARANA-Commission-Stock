// Checks SQL 36 (ขอแก้ไขมัดจำ + ส่งข้อมูลสำรองเข้าแท็บใหม่ "จากระบบ C&S") on the local replica. (คุณออม 14/11 รอบ 2)
// Runs 25→34 then 36 twice (35 = สต๊อก ของอีกห้อง ไม่เกี่ยว). Nothing here touches Supabase or Google.
// Run: node tests/replica/deposit-edit-sheet36.test.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeDb, helpers, applyBase, stripExtensions, SQL_1012, REPO } from './setup.mjs';

const require = createRequire(import.meta.url);
const Map_ = require(REPO + '/supabase/functions/sheet-mirror/mapping.js');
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
                 '19_โอนข้ามสาขา2ขั้น-รับโอน.sql', '21_รอบ5-แจ้งเตือนรูปแบบเดิม-ค่าคอมปิดแชท.sql'])
  await db.exec(fs.readFileSync(SQL_1012 + f, 'utf8'));
// ห้องแจ้งเตือนมีเลขห้อง → ไฟล์ 23 สร้างห้องให้ (ข้อความเข้าคิวได้จริง)
await db.exec(`update notify_channels set target_id = '-100111' where provider = 'telegram'; update notify_channels set target_id = 'C' || key where provider = 'line';`);
await db.exec(fs.readFileSync(SQL_1012 + '23_ห้องแจ้งเตือน-รูปแบบข้อความตั้งค่าเอง.sql', 'utf8'));
await db.exec(`update users set role = 'Admin' where username = 'acct';
insert into users(username, name, nickname, role, branch_id, position) select 'online', 'ฟ้าใส ใจดี', 'ฟ้า', 'OnlineSales', id, 'แอดมิน' from branches where name = 'พิษณุโลก';
insert into users(username, name, nickname, role, branch_id, position) select 'crm', 'ซีอาร์เอ็ม โทรเก่ง', 'ซี', 'OnlineSales', id, 'CRM' from branches where name = 'พิษณุโลก';
insert into users(username, name, nickname, role, branch_id, position) select 'caud', 'ผู้ตรวจ ค่าคอม', 'ตอ', 'CommissionAudit', id, null from branches where name = 'พิษณุโลก';
insert into private.app_sessions(token_hash, user_id, expires_at) select digest(username, 'sha256'), id, now() + interval '1 day' from users where username in ('online', 'crm', 'caud');
create or replace function public.get_pending_bills() returns table(id uuid, hn text, customer_name text, bill_date date, branch_name text, created_by_name text, status text)
language sql stable as $f$ select b.id, b.hn, b.customer_name, b.bill_date, br.name, u.name, b.status from bills b left join branches br on br.id = b.branch_id
  left join users u on u.id = b.created_by where b.commission_status = 'รอตรวจสอบ' order by b.bill_date, b.created_at $f$;`);
for (const f of ['25_บันทึกร่าง.sql', '26_ใบของฉัน-แก้ไขยกเลิก-ติดตามการแชร์.sql', '27_ยืนยันยอดสรุปรายวัน-สรุปสิ้นวัน-ตีกลับ.sql',
                 '28_สรุปสิ้นวันเฉพาะคนที่ยังไม่ยืนยันยอด.sql', '29_สรุปฉบับแก้ไขบอกส่วนต่าง.sql', '30_แก้รูรั่วสต๊อก.sql', '31_ฟอร์มคลัง-รูป-แจ้งเตือนไลน์.sql'])
  await db.exec(stripExtensions(fs.readFileSync(SQL_1012 + f, 'utf8')));
for (const f of ['32_ตารางผู้ตรวจ-CRM.sql', '33_เทียบค่าคอมกับERP.sql', '34_ส่งสำเนาเข้ากูเกิ้ลชีต.sql']) await db.exec(fs.readFileSync(SQL_1012 + f, 'utf8'));
const sql36 = fs.readFileSync(SQL_1012 + '36_ค่าคอม-มัดจำ-ชีตใหม่.sql', 'utf8');
const today = (await q1(`select to_char((now() at time zone 'Asia/Bangkok')::date,'YYYY-MM-DD') d`)).d;

const queue = async (where = 'true') => (await db.query(`select * from sheet_mirror_queue where ${where} order by event_key`)).rows;
const bill = (extra = {}) => rpc('front', 'create_opd_bill', { p_payload: { branch_name: 'พิษณุโลก', hn: 'HN0001', customer_name: 'ลูกค้า หนึ่ง', date: today,
  customer_source: 'Walk-in หน้าร้าน', services: [{ program_code: 'PG1', price: 5000, commission: 100 }],
  sales: [{ type: 'upsell', old_program: 'Botox 50u', old_price: 3999, new_program: 'Botox 100u', new_price: 15000, pay_type: 'จ่ายเต็ม',
            amount_paid: 15000, commission_base: 12000, commission_pct: 3, commission_amt: 360, commission_note: 'HR อนุมัติราคาพิเศษ' },
          { type: 'crosssell', new_program: 'Filler 1 cc', new_price: 20000, pay_type: 'จ่ายเต็ม', amount_paid: 20000, commission_base: 20000, commission_pct: 1.5, commission_amt: 300 }],
  ...extra } });
const deposit = (tok, extra) => q1(`select public.create_deposit_any_branch($1, $2::jsonb) r`, [tok, JSON.stringify({ branch_name: 'พิษณุโลก', customer_name: 'ลูกค้าโทร',
  hn: 'HN0777', channel: 'โทรศัพท์', program_code: 'PG1', program_name: 'โปรแกรมหนึ่ง', package_price: 20000, deposit_amount: 2000, payment_method: 'โอน', deposit_date: today,
  images: [{ data: 'x', name: 'slip' }], ...extra })]);
const claim = async (n = 100) => (await q1(`select public.sheet_mirror_claim($1) r`, [n])).r;
const setOn = (on) => q1(`select public.admin_sheet_mirror_save('acct', $1, null) r`, [on]);
const dep = async (id) => q1(`select * from deposits where id = $1`, [id]);
const outbox = async (kind) => (await db.query(`select text_body as text, channel_key from notify_queue where kind = $1 and channel_key = 'tg_upsell_items' order by created_at`, [kind])).rows;

// ---------- ข้อมูลที่มีอยู่ก่อนรันไฟล์ 36 ----------
let dOld;
await check('before 36: file 34 queue rows of the old design exist (switch on) — 36 clears unsent ones', async () => {
  await setOn(true);
  await bill({ hn: 'HN0100' });
  dOld = (await deposit('crm', { hn: 'HN0101' })).r;
  assert.ok((await queue(`action = 'new' and source_kind <> 'test'`)).length >= 3);
});

await check('36 runs twice; checks 3 / 6 / 0 / 0 / switch (on here)', async () => {
  await db.exec(sql36);
  const r = (await db.exec(sql36)).at(-1).rows[0];
  assert.deepEqual(Object.values(r).map(Number), [3, 6, 0, 0, 1]);
  assert.equal((await q1(`select schedule from cron.job where jobname = 'sheet_mirror_reconcile'`)).schedule, '5 17 * * *');
  assert.equal((await queue(`action in ('new','edit','reverse','cancel') and source_kind <> 'test'`)).length, 0, 'old-format unsent rows removed');
  for (const f of ['sm_on_sale', 'sm_sale_snapshot', 'sm_deposit_snapshot']) assert.equal((await q1(`select count(*)::int n from pg_proc where proname = $1`, [f])).n, 0, f);
});

// ---------- B) ชีตใหม่ ----------
let b1, keys;
await check('new bill → 1 queue row per sale line + 1 per staff ค่ามือ, keyed by reference (upsert), sender kicked once', async () => {
  await db.exec(`insert into private.app_config (key, value) values ('notify_dispatch_url', 'https://x.supabase.co/functions/v1/notify-dispatch'), ('notify_dispatch_key', 'k')
                 on conflict (key) do update set value = excluded.value`);
  const calls0 = (await q1(`select count(*)::int n from net.calls`)).n;
  b1 = await bill();
  const lines = (await db.query(`select id from bill_sales where bill_id = $1`, [b1])).rows.map(r => r.id);
  const fee = (await q1(`select distinct created_by u from bill_services where bill_id = $1`, [b1])).u;
  keys = [...lines.map(l => 'sale:' + l), `fee:${b1}:${fee}`];
  const q = await queue(`event_key = any($1)`.replace('$1', `array['${keys.join("','")}']`));
  assert.equal(q.length, 3);
  assert.ok(q.every(e => e.action === 'upsert' && e.status === 'รอส่ง' && e.gen === 1));
  assert.equal((await q1(`select count(*)::int n from net.calls`)).n, calls0 + 1, 'one kick per save');
  assert.equal((await q1(`select url from net.calls order by at desc limit 1`)).url, 'https://x.supabase.co/functions/v1/sheet-mirror');
});

await check('claim hands out the live state; mapping.js turns it into auditor-table rows (warning in หมายเหตุ, status รอตรวจ)', async () => {
  const c = await claim();
  const mine = c.items.filter(i => keys.includes(i.event_key));
  assert.equal(mine.length, 3);
  const rows = mine.flatMap(ev => Map_.rowsForEvent(ev));
  const up = rows.find(r => r.values['ประเภท'] === 'อัพเซลส์').values;
  assert.deepEqual([up['วันที่'], up['สาขา'], up['ชื่อลูกค้า'], up['จองมาโปร'], up['จองราคา'], up['รายการ'], up['ยอดที่ชำระ'], up['ยอดที่ได้'], up['ยอดเงินที่ได้'], up['สถานะ']],
    [today, 'พิษณุโลก', 'ลูกค้า หนึ่ง', 'Botox 50u', 3999, 'Botox 100u', 15000, 12000, 360, 'รอตรวจ']);
  assert.equal(up['หมายเหตุ'], 'HR อนุมัติราคาพิเศษ · ไม่ตรงสูตร: ระบบคิด ฿11,001.00');
  const fee = rows.find(r => r.values['ประเภท'] === 'ค่ามือ').values;
  assert.deepEqual([fee['ค่ามือ'], fee['สถานะ']], [100, 'รอตรวจ']);
  assert.ok(rows.every(r => r.target === 'cs' && r.values['อัปเดตล่าสุด']));
  for (const ev of mine) await q1(`select public.sheet_mirror_mark($1, true, null, 'แถวใหม่', $2)`, [ev.id, ev.gen]);
  assert.ok((await queue(`event_key = '${keys[0]}'`))[0].status === 'ส่งแล้ว');
});

await check('approve bill → same keys re-queued (gen+1), state อนุมัติแล้ว — no new keys', async () => {
  const n = (await queue()).length;
  await db.exec(`update bills set commission_status = 'อนุมัติแล้ว' where id = '${b1}'`);
  assert.equal((await queue()).length, n, 'no new rows, update in place');
  const q = await queue(`event_key = '${keys[0]}'`);
  assert.deepEqual([q[0].status, q[0].gen], ['รอส่ง', 2]);
  const ev = (await claim()).items.find(i => i.event_key === keys[0]);
  assert.equal(Map_.rowsForEvent(ev)[0].values['สถานะ'], 'อนุมัติแล้ว');
});

await check('a change while a send is in flight: stale gen does not mark ส่งแล้ว — it goes again right away', async () => {
  const ev = (await queue(`event_key = '${keys[1]}'`))[0];
  await db.exec(`update bills set commission_status = 'ตีกลับ' where id = '${b1}'`);   // gen bumps
  await q1(`select public.sheet_mirror_mark($1, true, null, 'แก้แถว 5', $2)`, [ev.id, ev.gen]);
  const r = (await queue(`event_key = '${keys[1]}'`))[0];
  assert.equal(r.status, 'รอส่ง');
  const c = await claim();
  const again = c.items.find(i => i.event_key === keys[1]);
  assert.ok(again, 'handed out again');
  assert.equal(Map_.rowsForEvent(again)[0].values['สถานะ'], 'ตีกลับ');
  await q1(`select public.sheet_mirror_mark($1, true, null, 'แก้แถว 5', $2)`, [again.id, again.gen]);
  assert.equal((await queue(`event_key = '${keys[1]}'`))[0].status, 'ส่งแล้ว');
});

await check('failure → backoff; mark signature kept compatible (4 args still works)', async () => {
  const ev = (await queue(`event_key = '${keys[2]}'`))[0];
  await q1(`select public.sheet_mirror_mark($1, false, 'ชีตล่ม')`, [ev.id]);
  const r = await q1(`select status, last_error, extract(epoch from next_try_at - now())::int s from sheet_mirror_queue where id = $1`, [ev.id]);
  assert.deepEqual([r.status, r.last_error], ['รอส่ง', 'ชีตล่ม']);
  assert.ok(r.s >= 100, 'retry later');
  const st = (await q1(`select public.admin_sheet_mirror_status('acct') r`)).r;
  assert.ok(st.problems.some(p => p.kind === 'fee' && /ลูกค้า หนึ่ง/.test(p.label)), 'problem label read from live data');
  assert.deepEqual(st.tabs, ['จากระบบ C&S', 'ยืนยันยอดรายวัน C&S']);
});

await check('bill edit approved → old lines become แก้ไขแล้ว, new line gets its own key', async () => {
  const p = { edit_commission: true, hn: 'HN0001', customer_name: 'ลูกค้า หนึ่ง', date: today, services: [{ program_code: 'PG1', price: 5000, commission: 100 }],
    sales: [{ type: 'crosssell', new_program: 'Filler 2 cc', new_price: 30000, amount_paid: 30000, commission_base: 30000, commission_pct: 1, commission_amt: 300 }] };
  await db.exec(`update bills set commission_status = 'รอตรวจสอบ' where id = '${b1}'`);
  const req = (await q1(`select public.submit_bill_edit('front', $1, $2::jsonb, 'ใส่ยอดผิด') r`, [b1, JSON.stringify(p)])).r.request_id;
  await q1(`select public.decide_bill_edit('acct', $1, true)`, [req]);
  const c = await claim();
  const old = c.items.find(i => i.event_key === keys[0]);
  assert.equal(Map_.rowsForEvent(old)[0].values['สถานะ'], 'แก้ไขแล้ว');
  const fresh = c.items.filter(i => i.source_kind === 'sale' && !keys.includes(i.event_key));
  assert.ok(fresh.some(i => i.snapshot.new_program_name === 'Filler 2 cc' && i.snapshot.status === 'รอตรวจ'));
});

// ---------- A) ขอแก้ไขมัดจำ ----------
let dA, reqA;
await check('staff edit request: applies at once, commission recomputed by the rule, request รออนุมัติ, notify says ขอแก้ไข', async () => {
  dA = (await deposit('crm', { hn: 'HN0901' })).r;
  const before = await dep(dA);
  assert.equal(Number(before.commission_amt), 30);
  const r = (await q1(`select public.submit_deposit_edit('crm', $1, $2::jsonb, 'ใส่ยอดผิด') r`, [dA, JSON.stringify({
    deposit_date: today, branch_name: 'แม่สอด', customer_name: 'ลูกค้าโทร แก้ชื่อ', channel: 'LINE', program_name: 'โปรแกรมสอง', package_price: 30000, deposit_amount: 3000,
    payment_method: 'บัญชีใหม่', note: 'แก้แล้ว', is_surgery: false, images: [{ data: 'storage:dep/new.jpg', name: 'slip2' }] })])).r;
  reqA = r.request_id;
  const d = await dep(dA);
  assert.deepEqual([d.customer_name, d.channel, d.program_name, Number(d.deposit_amount), d.payment_method, d.note],
    ['ลูกค้าโทร แก้ชื่อ', 'LINE', 'โปรแกรมสอง', 3000, 'บัญชีใหม่', 'แก้แล้ว']);
  assert.equal((await q1(`select name from branches where id = $1`, [d.branch_id])).name, 'แม่สอด');
  assert.equal(Number(d.commission_amt), 45, 'CRM 1.5% of 3000');
  assert.equal(Number(r.commission_amt), 45);
  assert.equal((await q1(`select count(*)::int n from deposit_images where deposit_id = $1`, [dA])).n, 2, 'new slip appended, old kept');
  const req = await q1(`select * from deposit_edit_requests where id = $1`, [reqA]);
  assert.deepEqual([req.status, Number(req.old_payload.deposit_amount), Number(req.new_payload.deposit_amount)], ['รออนุมัติ', 2000, 3000]);
  const n = await outbox('deposit_edit_request');
  assert.equal(n.length, 1);
  assert.match(n[0].text, /^\[ขอแก้ไขมัดจำ\]/);
  assert.match(n[0].text, /สถานะ: ขอแก้ไข — รออนุมัติ/);
  assert.match(n[0].text, /ใส่ยอดผิด/);
});

await check('my deposits list shows the pending edit; second request on same deposit is refused', async () => {
  const mine = (await q1(`select public.get_my_deposits('crm') r`)).r.find(x => x.id === dA);
  assert.deepEqual([mine.edit_status, mine.edit_reason, mine.linked_bill_id, mine.closer_role], ['รออนุมัติ', 'ใส่ยอดผิด', null, 'CRM']);
  await assert.rejects(q1(`select public.submit_deposit_edit('crm', $1, '{}'::jsonb, 'อีกที')`, [dA]), /REQUEST_ALREADY_OPEN/);
});

await check('sheet: deposit row shows ขอแก้ไข note while pending; auditor list shows the change', async () => {
  const ev = (await claim()).items.find(i => i.event_key === 'deposit:' + dA);
  const v = Map_.rowsForEvent(ev)[0].values;
  assert.deepEqual([v['ประเภท'], v['ยอดที่ชำระ'], v['ยอดเงินที่ได้'], v['สถานะ']], ['มัดจำ CRM', 3000, 45, 'รอตรวจ']);
  assert.match(v['หมายเหตุ'], /ขอแก้ไข: ใส่ยอดผิด/);
  const list = (await q1(`select public.list_deposit_edits('caud', 'รออนุมัติ') r`)).r;
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].deposit_id, list[0].requested_by_name, list[0].branch_name], [dA, 'ซีอาร์เอ็ม โทรเก่ง', 'แม่สอด']);
});

await check('reject → old data restored (branch, amount, commission), request ไม่อนุมัติ, notify says คืนข้อมูลเดิม; note required', async () => {
  await assert.rejects(q1(`select public.decide_deposit_edit('caud', $1, false, '  ')`, [reqA]), /NOTE_REQUIRED/);
  await assert.rejects(q1(`select public.decide_deposit_edit('crm', $1, true)`, [reqA]), /FORBIDDEN|ROLE|permission/i);
  const r = (await q1(`select public.decide_deposit_edit('caud', $1, false, 'ยอดเดิมถูกแล้ว') r`, [reqA])).r;
  assert.equal(r.affected, 1);
  const d = await dep(dA);
  assert.deepEqual([d.customer_name, d.channel, Number(d.deposit_amount), Number(d.commission_amt), d.payment_method, d.note],
    ['ลูกค้าโทร', 'โทรศัพท์', 2000, 30, 'โอน', null]);
  assert.equal((await q1(`select name from branches where id = $1`, [d.branch_id])).name, 'พิษณุโลก');
  assert.equal((await q1(`select status from deposit_edit_requests where id = $1`, [reqA])).status, 'ไม่อนุมัติ');
  const n = await outbox('deposit_edit_rejected');
  assert.equal(n.length, 1);
  assert.match(n[0].text, /คืนข้อมูลเดิมแล้ว/);
  assert.equal((await q1(`select public.decide_deposit_edit('caud', $1, true) r`, [reqA])).r.affected, 0, 'already decided');
});

await check('approve → new data stays; notify [แก้ไขมัดจำ — อนุมัติแล้ว]; my list shows อนุมัติแล้ว', async () => {
  const req = (await q1(`select public.submit_deposit_edit('crm', $1, $2::jsonb, 'ยอดผิดจริง') r`, [dA, JSON.stringify({ deposit_amount: 2500 })])).r.request_id;
  await q1(`select public.decide_deposit_edit('acct', $1, true)`, [req]);
  const d = await dep(dA);
  assert.deepEqual([Number(d.deposit_amount), Number(d.commission_amt), d.customer_name], [2500, 37.5, 'ลูกค้าโทร']);
  const n = await outbox('deposit_edit_approved');
  assert.equal(n.length, 1);
  assert.match(n[0].text, /^\[แก้ไขมัดจำ — อนุมัติแล้ว\]/);
  assert.equal((await q1(`select public.get_my_deposits('crm') r`)).r.find(x => x.id === dA).edit_status, 'อนุมัติแล้ว');
});

await check('auditor-sent-back deposit: edit puts it back to รอตรวจสอบ; reject restores ตีกลับ', async () => {
  const id = (await deposit('online', { hn: 'HN0950' })).r;
  await db.query(`update deposits set payment_status = 'ตีกลับ', audit_note = 'สลิปไม่ชัด' where id = $1`, [id]);
  const req = (await q1(`select public.submit_deposit_edit('online', $1, $2::jsonb, 'แนบสลิปใหม่') r`, [id, JSON.stringify({ images: [{ data: 'storage:x', name: 's' }] })])).r.request_id;
  assert.equal((await dep(id)).payment_status, 'รอตรวจสอบ');
  await q1(`select public.decide_deposit_edit('caud', $1, false, 'ยังไม่ชัด')`, [req]);
  assert.equal((await dep(id)).payment_status, 'ตีกลับ');
});

await check('refused: someone else\'s deposit, linked to a bill, cancelled, closed period, no reason', async () => {
  const id = (await deposit('crm', { hn: 'HN0960' })).r;
  await assert.rejects(q1(`select public.submit_deposit_edit('online', $1, '{}'::jsonb, 'x')`, [id]), /NOT_YOUR_DEPOSIT/);
  await assert.rejects(q1(`select public.submit_deposit_edit('crm', $1, '{}'::jsonb, ' ')`, [id]), /NOTE_REQUIRED/);
  await db.query(`update deposits set linked_bill_id = $2 where id = $1`, [id, b1]);
  await assert.rejects(q1(`select public.submit_deposit_edit('crm', $1, '{}'::jsonb, 'x')`, [id]), /DEPOSIT_LINKED/);
  const id2 = (await deposit('crm', { hn: 'HN0961' })).r;
  await q1(`select public.cancel_my_deposit('crm', $1, 'ส่งซ้ำ')`, [id2]);
  await assert.rejects(q1(`select public.submit_deposit_edit('crm', $1, '{}'::jsonb, 'x')`, [id2]), /DEPOSIT_CANCELLED/);
  const id3 = (await deposit('crm', { hn: 'HN0962', deposit_date: '2026-01-10' })).r;
  await db.exec(`insert into commission_periods (period_end, period_start) values ('2026-01-25', '2025-12-26') on conflict do nothing`);
  await assert.rejects(q1(`select public.submit_deposit_edit('crm', $1, '{}'::jsonb, 'x')`, [id3]), /PERIOD_CLOSED/);
  await assert.rejects(q1(`select public.submit_deposit_edit('crm', $1, $2::jsonb, 'x')`, [dA, JSON.stringify({ deposit_amount: 0 })]), /INVALID_AMOUNT/);
  assert.equal(Number((await dep(dA)).deposit_amount), 2500, 'failed edit leaves data unchanged');
});

await check('closing a period counts pending deposit edits', async () => {
  const id = (await deposit('crm', { hn: 'HN0970', deposit_date: '2026-02-10' })).r;
  await q1(`select public.submit_deposit_edit('crm', $1, $2::jsonb, 'x') r`, [id, JSON.stringify({ deposit_amount: 999 })]);
  await assert.rejects(q1(`select public.close_commission_period('acct', '2026-02-25')`), /PENDING_EDITS/);
});

// ---------- รอบส่งซ้ำ / ปุ่มผู้ดูแล / สวิตช์ ----------
await check('reconcile (00:05) + Admin "ส่งข้อมูลสำรองทั้งหมดตอนนี้": re-queues last 35 days, idempotent (no duplicate keys)', async () => {
  await db.query(`update sheet_mirror_queue set status = 'ส่งแล้ว'`);
  const keys0 = (await queue()).length;
  const n1 = (await q1(`select public.admin_sheet_mirror_resync_all('acct') n`)).n;
  assert.ok(n1 > 0);
  const k1 = (await queue()).length;
  const n2 = (await q1(`select private.sheet_mirror_reconcile(35) n`)).n;
  assert.equal(n2, n1);
  assert.equal((await queue()).length, k1, 'same keys, updated in place');
  assert.ok(k1 >= keys0);
  // 1 แถวคิวต่อ 1 รายการในช่วง 35 วัน (รายการเก่ากว่านั้น เช่น ม.ค./ก.พ. ไม่ถูกส่งซ้ำ)
  assert.equal((await queue(`status = 'รอส่ง' and source_kind <> 'test'`)).length, n1);
  assert.equal((await queue(`status = 'รอส่ง' and source_kind = 'deposit' and source_id in (select id::text from deposits where deposit_date < current_date - 40)`)).length, 0);
  assert.equal((await queue(`event_key like 'deposit:%' and source_id = '${dOld}'`)).length, 1, 'pre-36 deposit included');
  await assert.rejects(q1(`select public.admin_sheet_mirror_resync_all('caud')`), /FORBIDDEN|ROLE|permission/i);
});

await check('daily confirm → daily key; confirm again with same totals → same key', async () => {
  await db.exec(`update bills set created_by = (select id from users where username = 'acct') where created_by is null`);
  await q1(`select public.confirm_daily_summary('front')`);
  const d = await queue(`source_kind = 'daily'`);
  assert.ok(d.length >= 1);
  const ev = (await claim(200)).items.find(i => i.source_kind === 'daily');
  const r = Map_.rowsForEvent(ev)[0];
  assert.equal(r.target, 'cs_daily');
  assert.equal(r.values['วันที่'], today);
  await q1(`select public.confirm_daily_summary('front')`);
  assert.equal((await queue(`source_kind = 'daily'`)).length, d.length);
});

await check('a broken mirror never blocks a staff save', async () => {
  await db.exec(`create or replace function private.sm_touch(p_kind text, p_source text, p_kick boolean default true) returns void language plpgsql as $$ begin raise exception 'boom'; end $$;`);
  const id = await bill({ hn: 'HN0400' });
  assert.ok(id);
  assert.equal((await q1(`select count(*)::int n from bill_sales where bill_id = $1`, [id])).n, 2);
  const d = (await deposit('crm', { hn: 'HN0401' })).r;
  assert.ok(d);
  await db.exec(sql36);   // restores
});

await check('switch OFF → nothing queued, resync refused; switching ON again back-fills 35 days', async () => {
  await setOn(false);
  const n = (await queue()).length;
  await bill({ hn: 'HN0500' });
  assert.equal((await queue()).length, n);
  await assert.rejects(q1(`select public.admin_sheet_mirror_resync_all('acct')`), /SWITCH_OFF/);
  assert.equal((await claim()).items.filter(i => i.source_kind !== 'test').length, 0, 'off: nothing handed out');
  const on = (await setOn(true)).r;
  assert.ok(on.queued > 0);
  assert.ok((await queue()).length > n, 'the bill saved while off is now queued');
});

await check('a deleted line → claim gives null snapshot → partial row marked ยกเลิก', async () => {
  await db.exec(`insert into sheet_mirror_queue (event_key, source_kind, source_id, action, status, next_try_at, gen)
                 values ('sale:00000000-0000-0000-0000-000000000001', 'sale', '00000000-0000-0000-0000-000000000001', 'upsert', 'รอส่ง', now(), 1)`);
  const ev = (await claim(500)).items.find(i => i.event_key === 'sale:00000000-0000-0000-0000-000000000001');
  assert.equal(ev.snapshot, null);
  const [r] = Map_.rowsForEvent(ev);
  assert.deepEqual([r.partial, r.values['สถานะ']], [true, 'ยกเลิก']);
});

await check('36 runs again with data: queue, requests and switch are kept; claim/mark not callable by the web app', async () => {
  const n = (await queue()).length, r = (await q1(`select count(*)::int n from deposit_edit_requests`)).n;
  await db.exec(sql36);
  assert.equal((await queue()).length, n);
  assert.equal((await q1(`select count(*)::int n from deposit_edit_requests`)).n, r);
  assert.equal((await q1(`select private.sheet_mirror_on() v`)).v, true);
  for (const f of ['sheet_mirror_claim(integer)', 'sheet_mirror_mark(uuid,boolean,text,text,integer)'])
    for (const role of ['anon', 'authenticated']) assert.equal((await q1(`select has_function_privilege($1, 'public.${f}', 'execute') v`, [role])).v, false, role + ' ' + f);
});
report();
