// Checks SQL 31 (photo fingerprints + dup flags, receive date, short LINE stock notices, nightly summary without names) on the local replica.
// Nothing here touches Supabase. Run: node tests/replica/stock-forms.test.mjs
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
await db.exec(`update users set role = 'Admin', erp_emp_code = 'EMP1' where username = 'acct';
update users set name = 'ณัฎฐากร ทดสอบ', nickname = 'ออม' where username = 'front';
insert into notify_rooms (name, provider, target_id, secret_name) values ('เทส', 'line', 'G1', 'LINE_TOKEN_STOCK_OUT');
insert into notify_channel_rooms select key, (select id from notify_rooms limit 1) from notify_channels;`);
for (const f of ['25_บันทึกร่าง.sql', '26_ใบของฉัน-แก้ไขยกเลิก-ติดตามการแชร์.sql', '27_ยืนยันยอดสรุปรายวัน-สรุปสิ้นวัน-ตีกลับ.sql',
                 '28_สรุปสิ้นวันเฉพาะคนที่ยังไม่ยืนยันยอด.sql', '29_สรุปฉบับแก้ไขบอกส่วนต่าง.sql', '30_แก้รูรั่วสต๊อก.sql'])
  await db.exec(stripExtensions(fs.readFileSync(SQL_1012 + f, 'utf8')));
const sql31 = fs.readFileSync(SQL_1012 + '31_ฟอร์มคลัง-รูป-แจ้งเตือนไลน์.sql', 'utf8');
const today = (await q1(`select to_char((now() at time zone 'Asia/Bangkok')::date,'YYYY-MM-DD') d`)).d;
const save = async (tok, type, extra = {}) => {
  const id = crypto.randomUUID();
  await rpc(tok, 'save_stock_request', { p_request_id: id, p_branch_name: tok === 'other' ? 'แม่สอด' : 'พิษณุโลก', p_move_type: type,
    p_log_date: today, p_images: ['storage:out/a.jpg'], p_lines: [{ product_code: 'P1', qty: 1 }, { product_code: 'P2', qty: 2 }], ...extra });
  return id;
};
const flags = async (ids, kind = 'slip') => (await q1(`select public.list_slip_photo_flags('acct', $1::uuid[], $2) r`, [ids, kind])).r;

await check('31 runs twice; checks 2 / 1 / 1 / 1 / 3 / 2 / >0 / 1', async () => {
  await db.exec(sql31);
  const r = (await db.exec(sql31)).at(-1).rows[0];
  const v = Object.values(r).map(Number);
  assert.deepEqual([v[0], v[1], v[2], v[3], v[4], v[5], v[7]], [2, 1, 1, 1, 3, 2, 1]);
  assert.ok(v[6] > 0, 'short-notice topics copied the 23:30 rooms');
});

let a, b;
await check('fingerprints saved per photo; same photo on another slip in the branch = "รูปซ้ำใบก่อน"', async () => {
  a = await save('front', 'OUT', { p_images: ['storage:out/a.jpg', 'storage:out/b.jpg'], p_photo_hashes: ['a1b2c3d4e5f60718', 'bad'] });
  assert.equal(Number((await q1(`select count(*) n from slip_photo_hashes where request_id = $1`, [a])).n), 1, 'invalid hash skipped');
  b = await save('front', 'OUT', { p_images: ['storage:out/c.jpg'], p_photo_hashes: ['a1b2c3d4e5f6071f'] });   // 3 bits apart
  const f = await flags([a, b]);
  const fb = f.find(x => x.request_id === b), fa = f.find(x => x.request_id === a);
  assert.equal(fb.dup.length, 1); assert.equal(fb.dup[0].request_id, a); assert.equal(fb.dup[0].kind_word, 'เบิกใช้');
  assert.equal(fa.dup.length, 0, 'the earlier slip is not flagged');
  assert.equal(fa.photo_count, 2); assert.deepEqual(fa.photos, ['storage:out/a.jpg', 'storage:out/b.jpg']);
});
await check('other branch / far hash / cancelled earlier slip → no flag; old web page without hashes still saves', async () => {
  const c = await save('other', 'OUT', { p_photo_hashes: ['a1b2c3d4e5f60718'] });
  assert.equal((await flags([c]))[0].dup.length, 0);
  const d = await save('front', 'OUT', { p_photo_hashes: ['5e4d3c2b1a09f8e7'] });
  assert.equal((await flags([d]))[0].dup.length, 0);
  await db.exec(`update stock_logs set audit_status = 'ตีกลับ' where request_id = '${a}'`);
  assert.equal((await flags([b]))[0].dup.length, 0);
  const e = await save('front', 'IN', { p_lines: [], p_others: [{ name: 'ทิชชู่', qty: 1 }] });
  assert.equal((await flags([e]))[0].photo_count, 1);
  await assert.rejects(q1(`select public.list_slip_photo_flags('front', array['${e}']::uuid[], 'slip')`));
});

let t;
await check('receive_transfer: receive date stored (backdate ok, not before transfer/not future); old 5-arg call still works', async () => {
  t = await save('front', 'TRANSFER', { p_to_branch_name: 'แม่สอด', p_lines: [{ product_code: 'P1', qty: 2 }] });
  await rpc('acct', 'audit_stock_request', { p_request_id: t, p_status: 'อนุมัติแล้ว' });
  await assert.rejects(q1(`select public.receive_transfer('other', $1, '[{"product_code":"P1","qty":2}]', '["storage:r/1.jpg"]', null, current_date + 5)`, [t]), /FUTURE_DATE/);
  await assert.rejects(q1(`select public.receive_transfer('other', $1, '[{"product_code":"P1","qty":2}]', '["storage:r/1.jpg"]', null, current_date - 3)`, [t]), /RECEIVE_BEFORE_SEND/);
  await q1(`select public.receive_transfer('other', $1, '[{"product_code":"P1","qty":2}]', '["storage:r/1.jpg"]', 'ok', $2::date, '["0f0f0f0f0f0f0f0f"]')`, [t, today]);
  const r = (await q1(`select public.list_transfer_receipts('acct') r`)).r.find(x => x.request_id === t);
  assert.equal(r.receive_date, today);
  assert.equal((await flags([t], 'receive'))[0].photo_count, 1);
  const t2 = await save('front', 'TRANSFER', { p_to_branch_name: 'แม่สอด', p_lines: [{ product_code: 'P2', qty: 1 }] });
  await rpc('acct', 'audit_stock_request', { p_request_id: t2, p_status: 'อนุมัติแล้ว' });
  await q1(`select public.receive_transfer('other', $1, '[{"product_code":"P2","qty":1}]', '["x"]', null)`, [t2]);
});

await check('short notice: format, per branch, only new slips since last round, names first(nick), photo markers', async () => {
  await db.exec(`delete from notify_queue; delete from stock_notice_runs;`);
  const n = Number((await q1(`select public.notify_build_stock_short('12:00') n`)).n);
  assert.ok(n >= 2, 'out + in messages');
  const msgs = (await db.query(`select channel_key, text_body from notify_queue where kind = 'stock_short' order by channel_key, text_body`)).rows;
  const out = msgs.find(m => m.channel_key === 'line_stock_short_out' && m.text_body.includes('สาขาพิษณุโลก')).text_body;
  const dmy = today.split('-').reverse().join('/');
  assert.ok(out.startsWith(dmy + '\nสาขาพิษณุโลก\n\nเบิกของใช้ทั่วไป\nณัฎฐากร(ออม) '), out);
  assert.match(out, /\n\nโอนข้ามสาขา\nณัฎฐากร\(ออม\) 2 รายการ → แม่สอด\n/);   // 2 ใบโอน ใบละ 1 รายการ
  assert.match(out, /\n\nลิ้งรูป\n\[\[photo:storage:out\/a\.jpg\]\]/);
  const inMs = msgs.find(m => m.channel_key === 'line_stock_short_in' && m.text_body.includes('สาขาแม่สอด')).text_body;
  assert.match(inMs, /รับโอน\nสาขาอื่น\(ซี\) 2 รายการ จากพิษณุโลก\n\nลิ้งรูป\n\[\[photo:storage:r\/1\.jpg\]\]$/);   // รูป "x" (ไม่ใช่ Storage) ไม่ใส่ลิงก์
  assert.equal(Number((await q1(`select public.notify_build_stock_short('12:00') n`)).n), 0, 'same slot twice = nothing');
  assert.equal(Number((await q1(`select public.notify_build_stock_short('17:00') n`)).n), 0, 'no new slips = nothing');
  await save('front', 'OUT');
  assert.equal(Number((await q1(`select public.notify_build_stock_short('manual') n`)).n), 1);
  assert.match((await q1(`select text_body t from notify_queue where kind = 'stock_short' order by created_at desc limit 1`)).t, /^\d{2}\/\d{2}\/\d{4}\nสาขาพิษณุโลก\n\nเบิกของใช้ทั่วไป\nณัฎฐากร\(ออม\) 2 รายการ\n\nลิ้งรูป\n/);
});
await check('one_message combines branches; mode_a off stops scheduled rounds; settings validated', async () => {
  await q1(`select public.admin_save_app_setting('acct', 'stock_line_notice', '{"mode_a":true,"times":["10:00"],"mode_b":false,"one_message":true}'::jsonb)`);
  await save('front', 'OUT'); await save('other', 'OUT');
  await db.exec(`delete from notify_queue`);
  assert.equal(Number((await q1(`select public.notify_build_stock_short('manual') n`)).n), 1);
  const m = (await q1(`select text_body t from notify_queue where kind = 'stock_short'`)).t;
  assert.match(m, /สาขาพิษณุโลก[\s\S]*\n\nสาขาแม่สอด/);
  await q1(`select public.admin_save_app_setting('acct', 'stock_line_notice', '{"mode_a":false,"times":["12:00"],"mode_b":true,"one_message":false}'::jsonb)`);
  await save('front', 'OUT');
  assert.equal(Number((await q1(`select public.notify_build_stock_short('16:00') n`)).n), 0);
  assert.equal(Number((await q1(`select public.notify_stock_short_tick() n`)).n), 0);
  await assert.rejects(q1(`select public.admin_save_app_setting('acct', 'stock_line_notice', '{"mode_a":true,"times":["23:30"]}'::jsonb)`), /INVALID_SETTING/);
  await assert.rejects(q1(`select public.admin_save_app_setting('acct', 'stock_line_notice', '{"mode_a":true,"times":[]}'::jsonb)`), /INVALID_SETTING/);
});

await check('23:30 summary: no requester names; OPD supplies + รับโอน lines', async () => {
  const bill = (await q1(`insert into bills(hn, customer_name, branch_id) select 'H','c', id from branches where name='พิษณุโลก' returning id`)).id;
  await db.exec(`insert into stock_logs(opd_bill_id, branch_id, product_id, direction, move_type, qty, log_date)
    select '${bill}', b.id, p.id, 'OUT', 'OUT', 3, '${today}' from branches b, products p where b.name='พิษณุโลก' and p.code='P1'`);
  const out = (await q1(`select private.stock_daily_text($1::date, true) t`, [today])).t;
  assert.ok(!/ณัฎฐากร|· เอ ·|ออม/.test(out.split('ตีกลับ')[0]), out);
  assert.match(out, /เบิก OPD ยา A 3 ซีซี \(1 บิล\)/);
  const inT = (await q1(`select private.stock_daily_text($1::date, false) t`, [today])).t;
  assert.match(inT, /▪ แม่สอด\n  รับโอนจาก พิษณุโลก ยา A 2 ซีซี · รอตรวจรับ/);
});
await check('drafts list returns small thumbs from the payload', async () => {
  const d = (await q1(`select public.save_staff_draft('front', null, 'stock_out', 'พิษณุโลก', 'x', '{"photos":[],"thumbs":["data:image/jpeg;base64,AA"]}'::jsonb) r`)).r;
  const list = (await q1(`select public.list_my_drafts('front') r`)).r;
  assert.deepEqual(list.find(x => x.id === d.id).thumbs, ['data:image/jpeg;base64,AA']);
});
report();
