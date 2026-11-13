// Checks SQL 32 (auditor commission screening lines + CRM phone-close commission) on the local replica. (คุณออม 14/11)
// Nothing here touches Supabase. Run: node tests/replica/crm-screen.test.mjs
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
insert into users(username, name, nickname, role, branch_id, position) select 'online', 'ฟ้าใส ใจดี', 'ฟ้า', 'OnlineSales', id, 'แอดมิน' from branches where name = 'พิษณุโลก';
insert into users(username, name, nickname, role, branch_id, position) select 'crm', 'ซีอาร์เอ็ม โทรเก่ง', 'ซี', 'OnlineSales', id, 'CRM' from branches where name = 'พิษณุโลก';
insert into users(username, name, nickname, role, branch_id) select 'caudit', 'ตรวจคอม', 'ตอ', 'CommissionAudit', id from branches where name = 'พิษณุโลก';
insert into private.app_sessions(token_hash, user_id, expires_at) select digest(username, 'sha256'), id, now() + interval '1 day' from users where username in ('online', 'crm', 'caudit');
-- the live database has get_pending_bills from before the repo history; stand-in with the same shape
create or replace function public.get_pending_bills() returns table(id uuid, hn text, customer_name text, bill_date date, branch_name text, created_by_name text, status text)
language sql stable as $f$ select b.id, b.hn, b.customer_name, b.bill_date, br.name, u.name, b.status from bills b left join branches br on br.id = b.branch_id
  left join users u on u.id = b.created_by where b.commission_status = 'รอตรวจสอบ' order by b.bill_date, b.created_at $f$;`);
for (const f of ['25_บันทึกร่าง.sql', '26_ใบของฉัน-แก้ไขยกเลิก-ติดตามการแชร์.sql', '27_ยืนยันยอดสรุปรายวัน-สรุปสิ้นวัน-ตีกลับ.sql',
                 '28_สรุปสิ้นวันเฉพาะคนที่ยังไม่ยืนยันยอด.sql', '29_สรุปฉบับแก้ไขบอกส่วนต่าง.sql', '30_แก้รูรั่วสต๊อก.sql', '31_ฟอร์มคลัง-รูป-แจ้งเตือนไลน์.sql'])
  await db.exec(stripExtensions(fs.readFileSync(SQL_1012 + f, 'utf8')));
const sql32 = fs.readFileSync(SQL_1012 + '32_ตารางผู้ตรวจ-CRM.sql', 'utf8');
const today = (await q1(`select to_char((now() at time zone 'Asia/Bangkok')::date,'YYYY-MM-DD') d`)).d;

await check('32 runs twice; checks 3 / 1.5 / 1 / 2', async () => {
  await db.exec(sql32);
  const r = (await db.exec(sql32)).at(-1).rows[0];
  assert.deepEqual(Object.values(r).map(Number), [3, 1.5, 1, 2]);
});

const bill = (extra = {}) => rpc('front', 'create_opd_bill', { p_payload: { branch_name: 'พิษณุโลก', hn: 'HN0001', customer_name: 'ลูกค้า หนึ่ง', date: today,
  customer_source: 'Walk-in หน้าร้าน', services: [{ program_code: 'PG1', price: 5000, commission: 100 }],
  sales: [{ type: 'upsell', old_program: 'Botox 50u', old_price: 3999, new_program: 'Botox 100u', new_price: 15000, pay_type: 'จ่ายเต็ม',
            amount_paid: 15000, commission_base: 11001, commission_pct: 3, commission_amt: 330.03 },
          { type: 'crosssell', new_program: 'Filler 1 cc', new_price: 20000, pay_type: 'แบ่งชำระ', installment_no: '1',
            amount_paid: 10000, commission_base: 10000, commission_pct: 1.5, commission_amt: 150, commission_base_manual: true, commission_note: 'แบ่งจ่าย 2 งวด' },
          { type: 'product', new_program: 'ครีมกันแดด', new_price: 2500, pay_type: 'จ่ายเต็ม', amount_paid: 2500, commission_base: 2500, commission_pct: 2, commission_amt: 50 }],
  ...extra } });

let b1, b2;
await check('screening lines: every field staff entered, per bill, pending order kept, no photos sent (count only)', async () => {
  b1 = await bill();
  b2 = await bill({ hn: 'HN0002', customer_name: 'ลูกค้า สอง', sales: [] });
  await db.exec(`insert into bill_images(bill_id, file_url) values ('${b1}', 'storage:opd/a.jpg'), ('${b1}', 'storage:opd/b.jpg')`);
  const list = (await q1(`select public.list_pending_commission_lines('caudit') r`)).r;
  const x = list.find(r => r.id === b1), y = list.find(r => r.id === b2);
  assert.equal(list.indexOf(x) < list.indexOf(y), true, 'same order as get_pending_bills');
  assert.equal(x.image_count, 2); assert.equal(x.customer_source, 'Walk-in หน้าร้าน'); assert.equal(x.branch_name, 'พิษณุโลก');
  assert.equal(x.created_by_label, 'พนักงาน (เอ)'); assert.equal(x.status, 'รอตรวจสอบ');
  assert.deepEqual(x.services.map(s => [s.program_name, Number(s.price), Number(s.commission)]), [['โบท็อกซ์', 5000, 100]]);
  assert.deepEqual(x.sales.map(s => s.sale_type), ['upsell', 'crosssell', 'product']);
  const up = x.sales[0], cr = x.sales[1];
  assert.deepEqual([up.old_program_name, Number(up.old_price), up.new_program_name, Number(up.new_price), up.pay_type, Number(up.amount_paid),
    Number(up.commission_base), Number(up.commission_pct), Number(up.commission_amt)], ['Botox 50u', 3999, 'Botox 100u', 15000, 'จ่ายเต็ม', 15000, 11001, 3, 330.03]);
  assert.deepEqual([cr.pay_type, cr.installment_no, cr.commission_base_manual, cr.commission_note], ['แบ่งชำระ', '1', true, 'แบ่งจ่าย 2 งวด']);
  assert.equal(y.sales.length, 0); assert.equal(y.services.length, 1); assert.equal(y.image_count, 0);
  assert.ok(!JSON.stringify(list).includes('storage:opd'), 'photos themselves are not sent');
  await db.exec(`update bills set commission_status = 'อนุมัติแล้ว' where id = '${b2}'`);
  assert.equal((await q1(`select public.list_pending_commission_lines('acct') r`)).r.some(r => r.id === b2), false, 'approved bill drops out');
});
await check('screening lines: only commission auditors / admin (same as the old pending list)', async () => {
  await assert.rejects(q1(`select public.list_pending_commission_lines('front')`), /FORBIDDEN|ROLE|permission/i);
  await assert.rejects(q1(`select public.list_pending_commission_lines('online')`), /FORBIDDEN|ROLE|permission/i);
  await assert.rejects(q1(`select public.list_pending_commission_lines('nobody')`), /SESSION/);
});

const deposit = (tok, extra) => q1(`select public.create_deposit_any_branch($1, $2::jsonb) r`, [tok, JSON.stringify({ branch_name: 'พิษณุโลก', customer_name: 'ลูกค้าโทร',
  hn: 'HN0777', channel: 'โทรศัพท์', program_code: 'PG1', package_price: 20000, deposit_amount: 2000, payment_method: 'โอน', deposit_date: today,
  images: [{ data: 'x', name: 'slip' }], ...extra })]);
const dep = async id => q1(`select closer_role, rule_base::numeric b, commission_pct::numeric p, commission_amt::numeric a from deposits where id = $1`, [id]);

await check('CRM deposit: 1.5% of the deposit actually paid (no admin tier) · admin / store unchanged', async () => {
  let d = await dep((await deposit('crm', {})).r);
  assert.deepEqual([d.closer_role, Number(d.b), Number(d.p), Number(d.a)], ['CRM', 2000, 1.5, 30]);
  d = await dep((await deposit('online', { package_price: 800, deposit_amount: 1000, channel: 'LINE' })).r);
  assert.deepEqual([d.closer_role, Number(d.b), Number(d.p), Number(d.a)], ['แอดมิน', 499, 3, 14.97]);
  d = await dep((await deposit('front', { deposit_amount: 1000 })).r);
  assert.deepEqual([d.closer_role, Number(d.b), Number(d.p), Number(d.a)], ['หน้าร้าน', 1000, 1, 10]);
});
await check('CRM %: read from Settings → % ค่าคอม (commission_pcts.crm, first value); not set = 1.5', async () => {
  await q1(`select public.admin_save_app_setting('acct', 'commission_pcts', '{"frontdesk":[1],"admin":[1],"product_pcts":[5],"product_pct":5,"crm":[2]}'::jsonb)`);
  const d = await dep((await deposit('crm', { hn: 'HN0778', deposit_amount: 1000 })).r);
  assert.deepEqual([Number(d.p), Number(d.a)], [2, 20]);
  await q1(`select public.admin_save_app_setting('acct', 'commission_pcts', '{"frontdesk":[1],"admin":[1],"product_pcts":[5],"product_pct":5}'::jsonb)`);
  assert.equal(Number((await q1(`select private.crm_pct() p`)).p), 1.5);
});
await check('CRM round 2: customer comes and pays the rest → 1.5% of what was paid at the visit', async () => {
  const id = (await deposit('crm', { hn: 'HN0900', customer_name: 'คุณโทรมา' })).r;
  await q1(`update deposits set payment_status = 'ยืนยันแล้ว' where id = $1`, [id]);
  await bill({ hn: 'HN0900', customer_name: 'คุณโทรมา', services: [], sales: [{ type: 'crosssell', new_program: 'คอร์ส 10 ครั้ง', new_price: 20000,
    pay_type: 'จ่ายเพิ่มจากมัดจำ', amount_paid: 18000, commission_base: 18000, commission_pct: 1, commission_amt: 180 }] });
  const v = (await q1(`select public.list_chat_visits('acct', null, true) r`)).r.find(x => x.id === id);
  assert.deepEqual([v.closer_role, v.visit_status, Number(v.visit_paid), Number(v.visit_commission_pct), Number(v.visit_commission)], ['CRM', 'ยืนยันแล้ว', 18000, 1.5, 270]);
  const mine = (await q1(`select public.list_my_chat_commissions('crm') r`)).r.find(x => x.doc && Number(x.visit_commission) === 270);
  assert.ok(mine, 'CRM sees both rounds in ผลงานของฉัน');
});
await check('CRM appointment without deposit: closer CRM, visit at CRM %; admin appointment unchanged', async () => {
  const a = (await q1(`select public.create_chat_appointment('crm', $1::jsonb) r`, [JSON.stringify({ branch_name: 'พิษณุโลก', customer_name: 'นัดทางโทร',
    hn: 'HN0950', channel: 'โทรศัพท์', program_name: 'ฟิลเลอร์', appointment_date: today })])).r;
  const o = (await q1(`select public.create_chat_appointment('online', $1::jsonb) r`, [JSON.stringify({ branch_name: 'พิษณุโลก', customer_name: 'นัดทางแชท',
    hn: 'HN0951', channel: 'LINE', appointment_date: today })])).r;
  await bill({ hn: 'HN0950', customer_name: 'นัดทางโทร', services: [], sales: [{ type: 'crosssell', new_program: 'ฟิลเลอร์', new_price: 10000, pay_type: 'จ่ายเต็ม',
    amount_paid: 10000, commission_base: 10000, commission_pct: 1, commission_amt: 100 }] });
  await bill({ hn: 'HN0951', customer_name: 'นัดทางแชท', services: [], sales: [{ type: 'crosssell', new_program: 'ฟิลเลอร์', new_price: 10000, pay_type: 'จ่ายเต็ม',
    amount_paid: 10000, commission_base: 10000, commission_pct: 1, commission_amt: 100 }] });
  const list = (await q1(`select public.list_chat_visits('acct', null, true) r`)).r;
  const va = list.find(x => x.id === a), vo = list.find(x => x.id === o);
  assert.deepEqual([va.closer_role, Number(va.visit_commission_pct), Number(va.visit_commission)], ['CRM', 1.5, 150]);
  assert.deepEqual([vo.closer_role, Number(vo.visit_commission_pct), Number(vo.visit_commission)], ['แอดมิน', 1, 100]);
});
await check('OnlineSales (CRM) can read own ผลงานของฉัน + confirm daily totals on the server (no role gate)', async () => {
  const mine = await q1(`select public.arana_my_bills('crm') r`);
  assert.ok(mine.r && Array.isArray(mine.r.bills));
  assert.ok(Array.isArray((await q1(`select public.my_daily_confirm('crm') r`)).r));
});
await check('whole chain 25 → 32 runs a second time; CRM rule + screening still work', async () => {
  for (const f of ['25_บันทึกร่าง.sql', '26_ใบของฉัน-แก้ไขยกเลิก-ติดตามการแชร์.sql', '27_ยืนยันยอดสรุปรายวัน-สรุปสิ้นวัน-ตีกลับ.sql',
                   '28_สรุปสิ้นวันเฉพาะคนที่ยังไม่ยืนยันยอด.sql', '29_สรุปฉบับแก้ไขบอกส่วนต่าง.sql', '30_แก้รูรั่วสต๊อก.sql', '31_ฟอร์มคลัง-รูป-แจ้งเตือนไลน์.sql'])
    await db.exec(stripExtensions(fs.readFileSync(SQL_1012 + f, 'utf8')));
  await db.exec(sql32);
  const d = await dep((await deposit('crm', { hn: 'HN0990' })).r);
  assert.deepEqual([d.closer_role, Number(d.a)], ['CRM', 30]);
  assert.ok((await q1(`select public.list_pending_commission_lines('acct') r`)).r.some(r => r.id === b1));
});
report();
