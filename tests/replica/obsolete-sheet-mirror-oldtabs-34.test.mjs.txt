// Checks SQL 34 (ส่งสำเนาเข้ากูเกิ้ลชีตเดิม: คิว + ทริกเกอร์ + ลองใหม่ + หน้าตั้งค่า) on the local replica. (คุณออม 14/11)
// Nothing here touches Supabase or Google. Run: node tests/replica/sheet-mirror.test.mjs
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
                 '19_โอนข้ามสาขา2ขั้น-รับโอน.sql', '21_รอบ5-แจ้งเตือนรูปแบบเดิม-ค่าคอมปิดแชท.sql', '23_ห้องแจ้งเตือน-รูปแบบข้อความตั้งค่าเอง.sql'])
  await db.exec(fs.readFileSync(SQL_1012 + f, 'utf8'));
await db.exec(`update users set role = 'Admin' where username = 'acct';
insert into users(username, name, nickname, role, branch_id, position) select 'online', 'ฟ้าใส ใจดี', 'ฟ้า', 'OnlineSales', id, 'แอดมิน' from branches where name = 'พิษณุโลก';
insert into users(username, name, nickname, role, branch_id, position) select 'crm', 'ซีอาร์เอ็ม โทรเก่ง', 'ซี', 'OnlineSales', id, 'CRM' from branches where name = 'พิษณุโลก';
insert into private.app_sessions(token_hash, user_id, expires_at) select digest(username, 'sha256'), id, now() + interval '1 day' from users where username in ('online', 'crm');
create or replace function public.get_pending_bills() returns table(id uuid, hn text, customer_name text, bill_date date, branch_name text, created_by_name text, status text)
language sql stable as $f$ select b.id, b.hn, b.customer_name, b.bill_date, br.name, u.name, b.status from bills b left join branches br on br.id = b.branch_id
  left join users u on u.id = b.created_by where b.commission_status = 'รอตรวจสอบ' order by b.bill_date, b.created_at $f$;`);
for (const f of ['25_บันทึกร่าง.sql', '26_ใบของฉัน-แก้ไขยกเลิก-ติดตามการแชร์.sql', '27_ยืนยันยอดสรุปรายวัน-สรุปสิ้นวัน-ตีกลับ.sql',
                 '28_สรุปสิ้นวันเฉพาะคนที่ยังไม่ยืนยันยอด.sql', '29_สรุปฉบับแก้ไขบอกส่วนต่าง.sql', '30_แก้รูรั่วสต๊อก.sql', '31_ฟอร์มคลัง-รูป-แจ้งเตือนไลน์.sql'])
  await db.exec(stripExtensions(fs.readFileSync(SQL_1012 + f, 'utf8')));
await db.exec(fs.readFileSync(SQL_1012 + '32_ตารางผู้ตรวจ-CRM.sql', 'utf8'));
await db.exec(fs.readFileSync(SQL_1012 + '33_เทียบค่าคอมกับERP.sql', 'utf8'));
const sql34 = fs.readFileSync(SQL_1012 + '34_ส่งสำเนาเข้ากูเกิ้ลชีต.sql', 'utf8');
const today = (await q1(`select to_char((now() at time zone 'Asia/Bangkok')::date,'YYYY-MM-DD') d`)).d;

const events = async (where = 'true') => (await db.query(`select * from sheet_mirror_queue where ${where} order by created_at, event_key`)).rows;
const bill = (extra = {}) => rpc('front', 'create_opd_bill', { p_payload: { branch_name: 'พิษณุโลก', hn: 'HN0001', customer_name: 'ลูกค้า หนึ่ง', date: today,
  customer_source: 'Walk-in หน้าร้าน', services: [{ program_code: 'PG1', price: 5000, commission: 100 }],
  sales: [{ type: 'upsell', old_program: 'Botox 50u', old_price: 3999, new_program: 'Botox 100u', new_price: 15000, pay_type: 'จ่ายเต็ม',
            amount_paid: 15000, commission_base: 11001, commission_pct: 3, commission_amt: 330.03 },
          { type: 'crosssell', new_program: 'Filler 1 cc', new_price: 20000, pay_type: 'แบ่งชำระ', installment_no: '1',
            amount_paid: 10000, commission_base: 10000, commission_pct: 1.5, commission_amt: 150, commission_note: 'แบ่งจ่าย 2 งวด' },
          { type: 'product', new_program: 'ครีมกันแดด', new_price: 2500, pay_type: 'จ่ายเต็ม', amount_paid: 2500, commission_base: 2500, commission_pct: 5, commission_amt: 125 }],
  ...extra } });
const deposit = (tok, extra) => q1(`select public.create_deposit_any_branch($1, $2::jsonb) r`, [tok, JSON.stringify({ branch_name: 'พิษณุโลก', customer_name: 'ลูกค้าโทร',
  hn: 'HN0777', channel: 'โทรศัพท์', program_code: 'PG1', package_price: 20000, deposit_amount: 2000, payment_method: 'โอน', deposit_date: today,
  images: [{ data: 'x', name: 'slip' }], ...extra })]);
const claim = async () => (await q1(`select public.sheet_mirror_claim(50) r`)).r;
const setOn = (on, labels = null) => q1(`select public.admin_sheet_mirror_save('acct', $1, $2::jsonb) r`, [on, labels == null ? null : JSON.stringify(labels)]);

await check('34 runs twice; checks 1 / 5 / 0 (cron job, 5 triggers, switch off by default)', async () => {
  await db.exec(sql34);
  const r = (await db.exec(sql34)).at(-1).rows[0];
  assert.deepEqual(Object.values(r).map(Number), [1, 5, 0]);
  assert.equal((await q1(`select command from cron.job where jobname = 'sheet_mirror_dispatch'`)).command, 'select private.sheet_mirror_call()');
});

await check('switch OFF (default): staff saves work as before, nothing is queued, nothing is called', async () => {
  await bill();
  await deposit('crm', {});
  assert.equal((await events()).length, 0);
  await q1(`select private.sheet_mirror_call()`);
  assert.equal((await q1(`select count(*)::int n from net.calls`)).n, 0);
});

let b1;
await check('switch ON: OPD bill → 1 event per sale line, snapshot = what the staff saved (no ค่ามือ line)', async () => {
  const s = (await setOn(true, { 'พิษณุโลก': 'ALYN พิษณุโลก', 'แม่สอด': '  ' })).r;
  assert.deepEqual(s, { enabled: true, branch_labels: { 'พิษณุโลก': 'ALYN พิษณุโลก' } });
  b1 = await bill();
  const ev = await events(`source_kind = 'sale'`);
  assert.equal(ev.length, 3);
  assert.deepEqual(ev.map(e => [e.action, e.status, e.snapshot.sale_type]).sort((a, b) => a[2] < b[2] ? -1 : 1),
    [['new', 'รอส่ง', 'crosssell'], ['new', 'รอส่ง', 'product'], ['new', 'รอส่ง', 'upsell']]);
  const up = ev.find(e => e.snapshot.sale_type === 'upsell').snapshot;
  assert.deepEqual([up.branch, up.staff_nick, up.customer_name, up.customer_source, Number(up.old_price), Number(up.amount_paid), Number(up.commission_pct), up.bill_date],
    ['พิษณุโลก', 'เอ', 'ลูกค้า หนึ่ง', 'Walk-in หน้าร้าน', 3999, 15000, 3, today]);
  assert.ok(ev.every(e => e.event_key === `sale:${e.source_id}:new`));
});

await check('claimed events map to the old form columns (mapping.js on real snapshots)', async () => {
  const c = await claim();
  assert.equal(c.settings.branch_labels['พิษณุโลก'], 'ALYN พิษณุโลก');
  const rows = c.items.flatMap(ev => Map_.rowsForEvent(ev, c.settings));
  const cr = rows.find(r => r.values['ขายเพิ่ม'] === 'Filler 1 cc').values;
  assert.equal(rows.every(r => r.target === 'upsell'), true);
  assert.deepEqual([cr['สาขา'], cr['ชื่อพนักงาน'], cr['ขายเพิ่มราคา'], cr['แบ่งจ่าย/มัดจำ'], cr['ยอดแบ่งจ่าย/มัดจำ'], cr['ยอดรวมที่ได้'], cr['เปอร์เซ็นต์ค่าคอม'], cr['หมายเหตุ'], cr['วันที่']],
    ['ALYN พิษณุโลก', 'เอ', 20000, 'แบ่งชำระ 1', 10000, 10000, 1.5, 'แบ่งจ่าย 2 งวด', today]);
  assert.ok((await events(`source_kind = 'sale'`)).every(e => e.attempts === 1), 'claim counts an attempt');
  assert.equal((await claim()).items.length, 0, 'claimed rows are leased (not handed out twice)');
});

await check('mark: failure → retry later with growing wait; 10 failures → ส่งไม่สำเร็จ; success → ส่งแล้ว', async () => {
  const [a, b, c] = await events(`source_kind = 'sale'`);
  await q1(`select public.sheet_mirror_mark($1, false, 'ชีตล่ม')`, [a.id]);
  let r = await q1(`select status, last_error, extract(epoch from next_try_at - now())::int s from sheet_mirror_queue where id = $1`, [a.id]);
  assert.deepEqual([r.status, r.last_error], ['รอส่ง', 'ชีตล่ม']); assert.ok(r.s >= 100 && r.s <= 130, 'first retry ≈ 2 min');
  await db.query(`update sheet_mirror_queue set attempts = 5 where id = $1`, [a.id]);
  await q1(`select public.sheet_mirror_mark($1, false, 'ชีตล่ม')`, [a.id]);
  r = await q1(`select extract(epoch from next_try_at - now())::int s from sheet_mirror_queue where id = $1`, [a.id]);
  assert.ok(r.s >= 1900 && r.s <= 1930, 'after 5 tries ≈ 32 min');
  await db.query(`update sheet_mirror_queue set attempts = 10 where id = $1`, [a.id]);
  await q1(`select public.sheet_mirror_mark($1, false, 'ชีตล่ม')`, [a.id]);
  assert.equal((await q1(`select status from sheet_mirror_queue where id = $1`, [a.id])).status, 'ส่งไม่สำเร็จ');
  await q1(`select public.sheet_mirror_mark($1, true, null, 'แถว 28124')`, [b.id]);
  await q1(`select public.sheet_mirror_mark($1, true, null, 'แถว 28125')`, [c.id]);
  r = await q1(`select status, result_note, sent_at is not null s from sheet_mirror_queue where id = $1`, [b.id]);
  assert.deepEqual([r.status, r.result_note, r.s], ['ส่งแล้ว', 'แถว 28124', true]);
});

await check('Admin status + retry: failures listed with a readable label; retry puts them back now and calls the sender', async () => {
  let st = (await q1(`select public.admin_sheet_mirror_status('acct') r`)).r;
  assert.deepEqual([st.enabled, Number(st.failed), Number(st.sent_today), st.problems.length], [true, 1, 2, 1]);
  assert.match(st.problems[0].label, new RegExp(`${today} · พิษณุโลก · เอ · ลูกค้า หนึ่ง`));
  assert.equal(st.problems[0].error, 'ชีตล่ม');
  await db.exec(`insert into private.app_config (key, value) values ('notify_dispatch_url', 'https://x.supabase.co/functions/v1/notify-dispatch'), ('notify_dispatch_key', 'k')
                 on conflict (key) do update set value = excluded.value`);
  assert.equal((await q1(`select public.admin_sheet_mirror_retry('acct', null) n`)).n, 1);
  assert.equal((await q1(`select url from net.calls order by at desc limit 1`)).url, 'https://x.supabase.co/functions/v1/sheet-mirror');
  st = (await q1(`select public.admin_sheet_mirror_status('acct') r`)).r;
  assert.deepEqual([Number(st.failed), Number(st.pending), st.url_ready], [0, 1, true]);
  await assert.rejects(q1(`select public.admin_sheet_mirror_status('front')`), /FORBIDDEN|ROLE|permission/i);
  await assert.rejects(q1(`select public.admin_sheet_mirror_save('front', true, null)`), /FORBIDDEN|ROLE|permission/i);
  await assert.rejects(q1(`select public.admin_sheet_mirror_retry('online', null)`), /FORBIDDEN|ROLE|permission/i);
});

await check('edit request: nothing sent while waiting; approve → old lines reversed (negative) + current lines as new rows; reject → nothing', async () => {
  await db.query(`update sheet_mirror_queue set status = 'ส่งแล้ว' where source_kind = 'sale'`);
  await db.exec(`update bills set commission_status = 'อนุมัติแล้ว' where id = '${b1}'`);
  const p = { edit_commission: true, hn: 'HN0001', customer_name: 'ลูกค้า หนึ่ง', date: today, services: [{ program_code: 'PG1', price: 5000, commission: 100 }],
    sales: [{ type: 'crosssell', new_program: 'Filler 2 cc', new_price: 30000, amount_paid: 30000, commission_pct: 1, commission_amt: 300 }] };
  const req = (await q1(`select public.submit_bill_edit('front', $1, $2::jsonb, 'ใส่ยอดผิด') r`, [b1, JSON.stringify(p)])).r.request_id;
  assert.equal((await events(`source_kind = 'sale'`)).length, 3, 'waiting for approval: no new rows');
  await q1(`select public.decide_bill_edit('acct', $1, true)`, [req]);
  const rev = await events(`action = 'reverse'`), ed = await events(`action = 'edit'`);
  assert.equal(rev.length, 3); assert.equal(ed.length, 1);
  assert.ok(rev.every(e => e.note === '(ขอแก้: ใส่ยอดผิด)' && e.event_key.endsWith(':reverse:' + req)));
  assert.equal((await events(`action = 'new' and source_kind = 'sale' and reversed`)).length, 3);
  assert.equal(ed[0].snapshot.new_program_name, 'Filler 2 cc');
  const mapped = Map_.rowsForEvent(rev.find(e => e.snapshot.sale_type === 'crosssell'), {}).at(0).values;
  assert.deepEqual([mapped['ยอดรวมที่ได้'], mapped['ยอดแบ่งจ่าย/มัดจำ'], mapped['สาขา']], [-10000, -10000, 'ARANA พิษณุโลก']);
  assert.match(mapped['หมายเหตุ'], /^แก้ไข จาก C&S — ยกเลิกรายการเดิม · \(ขอแก้: ใส่ยอดผิด\)/);
  assert.match(Map_.rowsForEvent(ed[0], {}).at(0).values['หมายเหตุ'], /^แก้ไข จาก C&S — รายการใหม่/);
  // second edit, rejected → nothing new
  const req2 = (await q1(`select public.submit_bill_edit('front', $1, $2::jsonb, 'อีกที') r`, [b1, JSON.stringify(p)])).r.request_id;
  const n = (await events()).length;
  await q1(`select public.decide_bill_edit('acct', $1, false, 'ไม่ต้องแก้')`, [req2]);
  assert.equal((await events()).length, n);
});

let dCrm, dFront;
await check('deposits: CRM/admin → CRM tab with commission computed in the same save; store → upsell tab มัดจำ', async () => {
  dCrm = (await deposit('crm', { hn: 'HN0901' })).r;
  dFront = (await deposit('front', { hn: 'HN0902', deposit_amount: 1000, channel: 'หน้าร้าน', note: 'จองคิวเสาร์' })).r;
  const e1 = (await events(`source_id = '${dCrm}'`))[0], e2 = (await events(`source_id = '${dFront}'`))[0];
  assert.deepEqual([e1.snapshot.closer_role, Number(e1.snapshot.commission_amt), Number(e1.snapshot.commission_pct)], ['CRM', 30, 1.5]);
  const r1 = Map_.rowsForEvent(e1, {})[0], r2 = Map_.rowsForEvent(e2, {})[0];
  assert.equal(r1.target, 'crm');
  assert.deepEqual([r1.values['สาขา'], r1.values['จองจาก'], r1.values['ประเภท'], r1.values['ยอดที่ชำระ'], r1.values['ค่าคอมที่ได้'], r1.values['ชื่อพนักงาน']],
    ['พิษณุโลก', 'โทรศัพท์', 'มัดจำ', 2000, 30, 'ซี']);
  assert.equal(r2.target, 'upsell');
  assert.deepEqual([r2.values['แบ่งจ่าย/มัดจำ'].startsWith('มัดจำ'), r2.values['ยอดรวมที่ได้'], r2.values['เปอร์เซ็นต์ค่าคอม']], [true, 1000, 1]);
});
await check('deposit cancelled by staff → one cancel row (negative), not repeated', async () => {
  await q1(`select public.cancel_my_deposit('front', $1, 'ใส่ยอดผิด')`, [dFront]);
  const c = await events(`source_id = '${dFront}' and action = 'cancel'`);
  assert.equal(c.length, 1);
  assert.match(c[0].note, /ใส่ยอดผิด/);
  const v = Map_.rowsForEvent(c[0], {})[0].values;
  assert.deepEqual([v['ยอดรวมที่ได้'], v['ยอดแบ่งจ่าย/มัดจำ']], [-1000, -1000]);
  assert.match(v['หมายเหตุ'], /^ยกเลิก จาก C&S/);
  await db.query(`update deposits set note = 'x' where id = $1`, [dFront]);
  assert.equal((await events(`source_id = '${dFront}'`)).length, 2);
});

await check('daily confirm → 1 Data row with the confirmed totals; same totals again → nothing; changed totals → another row', async () => {
  await db.exec(`update bills set created_by = (select id from users where username = 'acct') where created_by is null`);
  await q1(`select public.confirm_daily_summary('front')`);
  let d = await events(`source_kind = 'daily'`);
  assert.equal(d.length, 1);
  const v = Map_.rowsForEvent(d[0], {})[0];
  assert.equal(v.target, 'daily');
  assert.deepEqual([v.values['วันที่'], v.values['ชื่อพนักงาน'], v.values['สาขา']], [today, 'เอ', 'พิษณุโลก']);
  const totals = (await q1(`select sent_totals t from staff_daily_confirms limit 1`)).t;
  assert.deepEqual([v.values['ค่ามือ'], v.values['ขายเพิ่ม']], [Number(totals.fee), Number(totals.cross)]);
  await q1(`select public.confirm_daily_summary('front')`);
  assert.equal((await events(`source_kind = 'daily'`)).length, 1);
  await bill({ hn: 'HN0003', sales: [] });
  await q1(`select public.confirm_daily_summary('front')`);
  d = await events(`source_kind = 'daily'`);
  assert.equal(d.length, 2);
  assert.equal(Number(d[1].snapshot.fee), Number(totals.fee) + 100);
});

await check('a broken mirror never blocks a staff save (error inside the trigger is swallowed)', async () => {
  await db.exec(`create or replace function private.sm_sale_snapshot(p_line uuid) returns jsonb language plpgsql as $$ begin raise exception 'boom'; end $$;`);
  const n = (await events()).length;
  const id = await bill({ hn: 'HN0004' });
  assert.ok(id, 'bill saved');
  assert.equal((await q1(`select count(*)::int n from bill_sales where bill_id = $1`, [id])).n, 3);
  assert.equal((await events()).length, n);
  await db.exec(sql34);   // restores the real function
});

await check('switch OFF again: no new rows queued, pending rows wait (not sent); test button still works while off', async () => {
  await setOn(false);
  const n = (await events()).length;
  await bill({ hn: 'HN0005' });
  assert.equal((await events()).length, n);
  await db.query(`update sheet_mirror_queue set next_try_at = now() - interval '1 minute' where status = 'รอส่ง'`);
  const before = (await q1(`select count(*)::int n from net.calls`)).n;
  await q1(`select private.sheet_mirror_call()`);
  assert.equal((await q1(`select count(*)::int n from net.calls`)).n, before, 'off: sender not called for real rows');
  const t = (await q1(`select public.admin_sheet_mirror_test('acct') r`)).r;
  assert.ok(t);
  assert.equal((await q1(`select count(*)::int n from net.calls`)).n, before + 1, 'test calls the sender');
  const c = await claim();
  assert.deepEqual(c.items.map(i => i.source_kind), ['test'], 'off: only the test row is handed out');
  await q1(`select public.sheet_mirror_mark($1, true, null, 'การตอบแบบฟอร์ม: หัวแถว 3 ตรง 25 ช่อง')`, [t]);
  const st = (await q1(`select public.admin_sheet_mirror_status('acct') r`)).r;
  assert.deepEqual([st.enabled, st.last_test.status, st.last_test.note], [false, 'ส่งแล้ว', 'การตอบแบบฟอร์ม: หัวแถว 3 ตรง 25 ช่อง']);
  assert.equal(Number(st.pending) > 0, true, 'queued rows are kept for when it is switched on again');
});

await check('34 runs again with data in the queue: rows and switch are kept', async () => {
  const n = (await events()).length;
  await db.exec(sql34);
  assert.equal((await events()).length, n);
  assert.equal((await q1(`select private.sheet_mirror_on() v`)).v, false);
});
report();
