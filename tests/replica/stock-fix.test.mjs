// Checks SQL 35 (ขอแก้ไข/ขอยกเลิกใบสต๊อกหลังอนุมัติ · ผู้ตรวจแก้ไขแทน · รูปบังคับ) on the local replica. (คุณออม 14/11)
// Nothing here touches Supabase. Run: node tests/replica/stock-fix.test.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { makeDb, helpers, applyBase, stripExtensions, SQL_1012, REPO } from './setup.mjs';

const db = await makeDb();
const { rpc, q1, stock, check, report } = helpers(db);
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
insert into users(username, name, nickname, role, branch_id) select 'front2', 'พนักงาน สอง', 'ดี', 'Frontdesk', id from branches where name = 'พิษณุโลก';
insert into private.app_sessions(token_hash, user_id, expires_at) select digest('front2', 'sha256'), id, now() + interval '1 day' from users where username = 'front2';
insert into notify_rooms (name, provider, target_id, secret_name) values ('เทส', 'line', 'G1', 'LINE_TOKEN_STOCK_OUT');
insert into notify_channel_rooms select key, (select id from notify_rooms limit 1) from notify_channels;`);
for (const f of ['25_บันทึกร่าง.sql', '26_ใบของฉัน-แก้ไขยกเลิก-ติดตามการแชร์.sql', '27_ยืนยันยอดสรุปรายวัน-สรุปสิ้นวัน-ตีกลับ.sql',
                 '28_สรุปสิ้นวันเฉพาะคนที่ยังไม่ยืนยันยอด.sql', '29_สรุปฉบับแก้ไขบอกส่วนต่าง.sql', '30_แก้รูรั่วสต๊อก.sql'])
  await db.exec(stripExtensions(fs.readFileSync(SQL_1012 + f, 'utf8')));
await db.exec(fs.readFileSync(SQL_1012 + '31_ฟอร์มคลัง-รูป-แจ้งเตือนไลน์.sql', 'utf8'));
const sql35 = fs.readFileSync(SQL_1012 + '35_ขอแก้ไขสต๊อก.sql', 'utf8');

const today = (await q1(`select to_char((now() at time zone 'Asia/Bangkok')::date,'YYYY-MM-DD') d`)).d;
const ago = async (n) => (await q1(`select to_char((now() at time zone 'Asia/Bangkok')::date - $1::int,'YYYY-MM-DD') d`, [n])).d;
const uid = async (u) => (await q1(`select id from users where username = $1`, [u])).id;
const fn = async (name, ...args) => (await q1(`select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) r`, args)).r;
const save = async (tok, type, extra = {}) => {
  const id = crypto.randomUUID();
  await rpc(tok, 'save_stock_request', { p_request_id: id, p_branch_name: tok === 'other' ? 'แม่สอด' : 'พิษณุโลก', p_move_type: type,
    p_log_date: today, p_images: ['storage:out/a.jpg'], p_lines: [{ product_code: 'P1', qty: 5 }], ...extra });
  return id;
};
const approve = (id) => rpc('acct', 'audit_stock_request', { p_request_id: id, p_status: 'อนุมัติแล้ว' });
const ask = (tok, id, kind, action, payload, extra = {}) =>
  q1(`select public.request_stock_correction($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10) r`,
     [tok, id, kind, action, JSON.stringify(payload), JSON.stringify(extra.reasons ?? ['ใส่จำนวนผิด']), extra.note ?? null,
      extra.proxy ?? null, extra.requester ?? null, extra.requesterReason ?? null]).then(x => x.r);
const ok = (tok, id, force = false) => q1(`select public.approve_stock_correction($1,$2,null,$3) r`, [tok, id, force]).then(x => x.r);

await check('35 runs twice; checks 1 / 2 / 9 / 2 / 1', async () => {
  await db.exec(sql35);
  const r = (await db.exec(sql35)).at(-1).rows[0];
  assert.deepEqual(Object.values(r).map(Number), [1, 2, 9, 2, 1]);
});

await check('photos: junk strings / empty array rejected on save and receive; real markers pass', async () => {
  await assert.rejects(save('front', 'OUT', { p_images: ['x'] }), /EVIDENCE_REQUIRED/);
  await assert.rejects(save('front', 'OUT', { p_images: [] }), /EVIDENCE_REQUIRED/);
  await assert.rejects(save('front', 'OUT', { p_images: ['storage:a/1.jpg', ''] }), /EVIDENCE_REQUIRED/);
  await save('front', 'OUT', { p_images: ['data:image/jpeg;base64,AAAA', 'https://x.supabase.co/a.jpg'] });
  const t = await save('front', 'TRANSFER', { p_to_branch_name: 'แม่สอด' });
  await approve(t);
  await assert.rejects(q1(`select public.receive_transfer('other', $1, '[{"product_code":"P1","qty":5}]', '["x"]')`, [t]), /EVIDENCE_REQUIRED/);
});

let o;
await check('S1 เบิกใช้ 5 → 3: request waits, nothing moves until approved; then stock back on original date', async () => {
  const before = await stock('พิษณุโลก', 'P1');
  o = await save('front', 'OUT', { p_log_date: await ago(2) });
  await assert.rejects(ask('front', o, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 3 }], p_images: ['storage:fix/1.jpg'] }), /NOT_APPROVED_YET/);
  await approve(o);
  assert.equal(await stock('พิษณุโลก', 'P1'), before - 5);
  await assert.rejects(ask('front2', o, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 3 }], p_images: ['storage:fix/1.jpg'] }), /NOT_YOUR_SLIP/);
  await assert.rejects(ask('front', o, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 3 }], p_images: ['storage:out/a.jpg'] }), /NEW_PHOTO_REQUIRED/);
  await assert.rejects(ask('front', o, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 3 }] }), /EVIDENCE_REQUIRED/);
  await assert.rejects(ask('front', o, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 3 }], p_images: ['storage:fix/1.jpg'] }, { reasons: [] }), /REASON_REQUIRED/);
  const r = await ask('front', o, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 3 }], p_images: ['storage:out/a.jpg', 'storage:fix/1.jpg'] });
  assert.equal(r.stage, 'S1'); assert.equal(r.status, 'รออนุมัติแก้ไข');
  await assert.rejects(ask('front', o, 'out', 'cancel', { p_images: ['storage:fix/2.jpg'] }), /CORRECTION_OPEN/);
  assert.equal(await stock('พิษณุโลก', 'P1'), before - 5, 'nothing moves before approval');
  const mine = await fn('list_my_stock_requests', 'front', 'out', 7);
  const row = mine.find(x => x.request_id === o);
  assert.equal(row.status, 'รออนุมัติแก้ไข'); assert.equal(row.correction.status, 'รออนุมัติแก้ไข');
  const list = await fn('list_stock_corrections', 'acct', ['out'], true);
  assert.equal(list.length, 1); assert.equal(list[0].stage, 'S1'); assert.equal(list[0].payload.p_lines[0].product_name, 'ยา A');
  const res = await ok('acct', r.id);
  assert.equal(res.mode, 'S1');
  assert.equal(await stock('พิษณุโลก', 'P1'), before - 3);
  const nw = await q1(`select log_date::text d, audit_status, erp_sync_status, corrected_from::text cf, correction_note from stock_logs where request_id = $1`, [res.new_request_id]);
  assert.equal(nw.d, await ago(2), 'new slip keeps the original date');
  assert.equal(nw.audit_status, 'อนุมัติแล้ว'); assert.equal(nw.erp_sync_status, 'รอส่ง'); assert.equal(nw.cf, o);
  assert.match(nw.correction_note, /แก้ไขหลังอนุมัติ: ใส่จำนวนผิด/);
  const old = await q1(`select audit_status, superseded_at is not null s, stock_applied from stock_logs where request_id = $1`, [o]);
  assert.equal(old.audit_status, 'ตีกลับ'); assert.ok(old.s); assert.equal(old.stock_applied, false);
  assert.equal(Number((await q1(`select count(*) n from stock_log_images where stock_log_id in (select id from stock_logs where request_id = $1)`, [res.new_request_id])).n), 2);
});

await check('staff cancels own request; decline needs a reason; one open request at a time', async () => {
  const s = await save('front', 'OUT'); await approve(s);
  const r = await ask('front', s, 'out', 'cancel', { p_images: ['storage:fix/c.jpg'] }, { reasons: ['บันทึกซ้ำ'] });
  await assert.rejects(fn('cancel_my_stock_correction', 'front2', r.id), /NOT_OPEN/);
  await fn('cancel_my_stock_correction', 'front', r.id);
  const r2 = await ask('front', s, 'out', 'cancel', { p_images: ['storage:fix/c2.jpg'] }, { reasons: ['บันทึกซ้ำ'] });
  await assert.rejects(fn('decline_stock_correction', 'acct', r2.id, ' '), /NOTE_REQUIRED/);
  await assert.rejects(fn('decline_stock_correction', 'front', r2.id, 'no'), /FORBIDDEN|42501|ROLE/i);
  await fn('decline_stock_correction', 'acct', r2.id, 'รูปไม่ชัด');
  const mine = (await fn('list_my_stock_requests', 'front', 'out', 7)).find(x => x.request_id === s);
  assert.equal(mine.status, 'อนุมัติแล้ว'); assert.equal(mine.correction.status, 'ไม่อนุมัติ'); assert.equal(mine.correction.decision_note, 'รูปไม่ชัด');
});

await check('cancel whole slip (S1): stock fully returned, no new slip', async () => {
  const before = await stock('พิษณุโลก', 'P2');
  const s = await save('front', 'OUT', { p_lines: [{ product_code: 'P2', qty: 4 }] }); await approve(s);
  const r = await ask('front', s, 'out', 'cancel', { p_images: ['storage:fix/d.jpg'] }, { reasons: ['ไม่ได้ใช้/ไม่ได้รับจริง'] });
  const res = await ok('acct', r.id);
  assert.equal(res.new_request_id, null);
  assert.equal(await stock('พิษณุโลก', 'P2'), before);
});

await check('S2: sent to ERP → approve says ERP_REVERSE_FIRST; force-manual (out) makes manual text; prepare/finish path works', async () => {
  const s = await save('front', 'OUT'); await approve(s);
  await db.query(`update stock_logs set erp_sync_status = 'ส่งสำเร็จ', erp_ref = 'RQ-001' where request_id = $1`, [s]);
  const r = await ask('front', s, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 2 }], p_images: ['storage:fix/e.jpg'] });
  assert.equal(r.stage, 'S2');
  await assert.rejects(ok('acct', r.id), /ERP_REVERSE_FIRST/);
  const res = await ok('acct', r.id, true);
  assert.equal(res.mode, 'S3M'); assert.equal(res.status, 'ต้องปรับยอดใน ERP ด้วยมือ');
  assert.match(res.erp_manual_text, /RQ-001/); assert.match(res.erp_manual_text, /คืนเข้าคลัง 3/);
  assert.equal((await q1(`select max(erp_sync_status) s from stock_logs where request_id = $1`, [res.new_request_id])).s, 'ไม่ต้องส่ง');
  await fn('record_correction_erp_doc', 'acct', r.id, 'ADJ-9');
  assert.equal((await q1(`select status, erp_manual_doc from stock_corrections where id = $1`, [r.id])).erp_manual_doc, 'ADJ-9');
  // ทางปกติผ่าน Edge Function: prepare → (ERP ยกเลิกใบเดิม) → finish → ใบใหม่รอส่ง
  const s2 = await save('front', 'OUT'); await approve(s2);
  await db.query(`update stock_logs set erp_sync_status = 'ส่งสำเร็จ', erp_ref = 'RQ-002' where request_id = $1`, [s2]);
  const r2 = await ask('front', s2, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 4 }], p_images: ['storage:fix/f.jpg'] });
  const prep = await fn('stock_correction_prepare', 'acct', r2.id);
  assert.equal(prep.stage, 'S2'); assert.equal(prep.ext_ref, s2); assert.equal(prep.by_emp_code, 'EMP1');
  const fin = await fn('stock_correction_finish', 'acct', r2.id, null);
  assert.deepEqual(fin.send, [fin.new_request_id]);
  assert.equal((await q1(`select max(erp_sync_status) s from stock_logs where request_id = $1`, [s2])).s, 'ไม่ต้องส่ง');
  const doc = await fn('erp_push_prepare', 'acct', fin.new_request_id, 'send');
  assert.match(doc.docs[0].payload.note, /แก้ไขจากใบเดิม/);
});

await check('S2M: keyed by hand in ERP → old slip "ต้องยกเลิกที่ ERP", new slip blocked from sending until cancelled', async () => {
  const s = await save('front', 'OUT'); await approve(s);
  await db.query(`update stock_logs set erp_sync_status = 'ส่งสำเร็จ', erp_manual = true, erp_ref = 'M-1' where request_id = $1`, [s]);
  const r = await ask('front', s, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 1 }], p_images: ['storage:fix/g.jpg'] });
  const res = await ok('acct', r.id);
  assert.equal(res.mode, 'S2M');
  assert.equal((await q1(`select max(erp_sync_status) s from stock_logs where request_id = $1`, [s])).s, 'ต้องยกเลิกที่ ERP');
  await assert.rejects(fn('erp_push_prepare', 'acct', res.new_request_id, 'send'), /ยังไม่ได้ยกเลิกใน ERP/);
  const sync = await fn('list_stock_logs_erp_sync', 'acct', null);
  assert.equal(sync.find(x => x.request_id === res.new_request_id).fixed_from_blocked, true);
});

await check('META: only requester changes (reason required) → no stock move, history keeps both names', async () => {
  const s = await save('front', 'OUT'); await approve(s);
  const before = await stock('พิษณุโลก', 'P1');
  const f2 = await uid('front2');
  await assert.rejects(ask('front', s, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 5 }], p_images: ['storage:fix/h.jpg'] },
                           { reasons: ['ผิดชื่อคนเบิก'], requester: f2 }), /REQUESTER_REASON_REQUIRED/);
  const r = await ask('front', s, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 5 }], p_images: ['storage:fix/h.jpg'] },
                      { reasons: ['ผิดชื่อคนเบิก'], requester: f2, requesterReason: 'ดีเป็นคนเบิกจริง' });
  assert.equal(r.stage, 'META');
  await ok('acct', r.id);
  assert.equal(await stock('พิษณุโลก', 'P1'), before);
  assert.equal((await q1(`select created_by::text c from stock_logs where request_id = $1`, [s])).c, f2);
  const log = await q1(`select note from audit_logs where target_id = $1 and action = 'อนุมัติการแก้ไขใบสต๊อก'`, [s]);
  assert.match(log.note, /คนเบิก: พนักงาน \(เอ\) → พนักงาน \(ดี\) เพราะ ดีเป็นคนเบิกจริง/);
});

await check('auditor "แก้ไขใบนี้": reason required, auto-approved, note "แก้ไขแทน เพราะ …" shown to staff', async () => {
  const s = await save('front', 'OUT'); await approve(s);
  const before = await stock('พิษณุโลก', 'P1');
  await assert.rejects(ask('front2', s, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 2 }], p_images: ['storage:fix/i.jpg'] }, { proxy: 'x' }), /FORBIDDEN|42501/);
  const r = await ask('acct', s, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 2 }], p_images: ['storage:fix/i.jpg'] }, { proxy: 'พนักงานลาป่วย' });
  assert.equal(r.auto, true); assert.equal(r.mode, 'S1');
  assert.equal(await stock('พิษณุโลก', 'P1'), before + 3);
  const mine = (await fn('list_my_stock_requests', 'front', 'out', 7)).find(x => x.request_id === r.new_request_id);
  assert.equal(mine.correction_note, 'แก้ไขแทน เพราะ พนักงานลาป่วย');
  assert.equal(mine.corrected_from, s);
  // ผู้ตรวจไม่มีรูปเดิมในหน้าเว็บ → p_keep_old_images เก็บรูปเดิมไว้ข้างหน้า
  const s2 = await save('front', 'OUT'); await approve(s2);
  const r2 = await ask('acct', s2, 'out', 'edit', { p_lines: [{ product_code: 'P1', qty: 4 }], p_images: ['storage:fix/i2.jpg'], p_keep_old_images: true, p_photo_hashes: ['a1b2c3d4e5f60799'] }, { proxy: 'ใส่ผิด' });
  assert.deepEqual(r2.mode, 'S1');
  const pl = (await q1(`select payload from stock_corrections where id = $1`, [r2.id])).payload;
  assert.deepEqual(pl.p_images, ['storage:out/a.jpg', 'storage:fix/i2.jpg']); assert.deepEqual(pl.p_photo_hashes, [null, 'a1b2c3d4e5f60799']);
  assert.equal(pl.p_keep_old_images, undefined);
});

await check('S3T: transfer received 5 → should be 3 → return pair B→A 2 (received in itself), original untouched', async () => {
  const t = await save('front', 'TRANSFER', { p_to_branch_name: 'แม่สอด' }); await approve(t);
  await q1(`select public.receive_transfer('other', $1, '[{"product_code":"P1","qty":5}]', '["storage:r/1.jpg"]')`, [t]);
  await fn('decide_transfer_receipt', 'acct', t, 'approve', null);
  const a0 = await stock('พิษณุโลก', 'P1'), b0 = await stock('แม่สอด', 'P1');
  const r = await ask('front', t, 'transfer', 'edit', { p_lines: [{ product_code: 'P1', qty: 3 }], p_images: ['storage:fix/j.jpg'] });
  assert.equal(r.stage, 'S3T');
  const res = await ok('acct', r.id);
  assert.equal(res.pairs.length, 1);
  assert.equal(await stock('พิษณุโลก', 'P1'), a0 + 2); assert.equal(await stock('แม่สอด', 'P1'), b0 - 2);
  const p = await q1(`select b.name f, tb.name t, qty, receive_status, audit_status, note from stock_logs sl join branches b on b.id = sl.branch_id
                      join branches tb on tb.id = sl.to_branch_id where request_id = $1`, [res.pairs[0]]);
  assert.equal(p.f, 'แม่สอด'); assert.equal(p.t, 'พิษณุโลก'); assert.equal(Number(p.qty), 2); assert.equal(p.receive_status, 'รับครบ');
  assert.match(p.note, /^โอนกลับ แก้ไขจากใบโอน/);
  assert.equal((await q1(`select status from transfer_receipts where request_id = $1`, [res.pairs[0]])).status, 'รับครบ');
  assert.equal((await q1(`select receive_status from stock_logs where request_id = $1`, [t])).receive_status, 'รับครบ', 'original stays');
  const doc = await fn('erp_push_prepare', 'acct', res.pairs[0], 'send');
  assert.equal(doc.docs.length, 2); assert.match(doc.docs[0].payload.note, /โอนกลับ/);
});

await check('S3R: receive count fixed after approval → dest stock adjusted; if ERP sent → manual ERP text', async () => {
  const t = await save('front', 'TRANSFER', { p_to_branch_name: 'แม่สอด' }); await approve(t);
  await q1(`select public.receive_transfer('other', $1, '[{"product_code":"P1","qty":5}]', '["storage:r/2.jpg"]')`, [t]);
  await fn('decide_transfer_receipt', 'acct', t, 'approve', null);
  await db.query(`update stock_logs set erp_sync_status = 'ส่งสำเร็จ', erp_ref = 'TR-7' where request_id = $1`, [t]);
  const b0 = await stock('แม่สอด', 'P1');
  await assert.rejects(ask('other', t, 'receive', 'cancel', { p_images: ['storage:fix/k.jpg'] }), /RECEIVE_CANCEL_NOT_ALLOWED/);
  await assert.rejects(ask('other', t, 'receive', 'edit', { p_lines: [{ product_code: 'P1', qty: 9 }], p_images: ['storage:fix/k.jpg'] }).then(x => ok('acct', x.id)), /RECEIVED_MORE_THAN_SENT/);
  await db.query(`update stock_corrections set status = 'ยกเลิกคำขอ' where request_id = $1`, [t]);
  const r = await ask('other', t, 'receive', 'edit', { p_lines: [{ product_code: 'P1', qty: 4 }], p_images: ['storage:fix/k.jpg'] }, { reasons: ['ใส่จำนวนผิด'] });
  assert.equal(r.stage, 'S3R');
  const res = await ok('acct', r.id);
  assert.equal(res.status, 'ต้องปรับยอดใน ERP ด้วยมือ'); assert.match(res.erp_manual_text, /ลดยอดรับโอน 1/);
  assert.equal(await stock('แม่สอด', 'P1'), b0 - 1);
  const tr = await q1(`select status, loss_lines from transfer_receipts where request_id = $1`, [t]);
  assert.equal(tr.status, 'รับไม่ครบ-ของหาย'); assert.equal(Number(tr.loss_lines[0].lost), 1);
});

await check('S1 transfer (not yet received): edit to other branch → old cancelled, new waits to be received', async () => {
  const t = await save('front', 'TRANSFER', { p_to_branch_name: 'แม่สอด' }); await approve(t);
  await db.exec(`insert into branches(name) values ('กำแพงเพชร') on conflict do nothing`);
  const a0 = await stock('พิษณุโลก', 'P1');
  const r = await ask('front', t, 'transfer', 'edit', { p_to_branch_name: 'กำแพงเพชร', p_lines: [{ product_code: 'P1', qty: 5 }], p_images: ['storage:fix/l.jpg'] }, { reasons: ['ผิดสาขา'] });
  assert.equal(r.stage, 'S1');
  const res = await ok('acct', r.id);
  assert.equal(await stock('พิษณุโลก', 'P1'), a0);
  assert.equal((await q1(`select receive_status from stock_logs where request_id = $1`, [t])).receive_status, 'ยกเลิก-แก้เป็นใบใหม่');
  assert.equal((await q1(`select receive_status from stock_logs where request_id = $1`, [res.new_request_id])).receive_status, 'รอรับโอน');
});

await check('list_stock_requesters lists active staff of the branch', async () => {
  const l = await fn('list_stock_requesters', 'front', 'พิษณุโลก');
  assert.ok(l.some(x => x.label.includes('(ดี)')));
  assert.ok(!l.some(x => x.label.includes('(ซี)')));
});

report();
