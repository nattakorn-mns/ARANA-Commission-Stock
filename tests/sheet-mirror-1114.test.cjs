// ตรวจการแปลงแถวสำเนาเข้ากูเกิ้ลชีตเดิม (คุณออม 14/11, SQL ไฟล์ 34)
//   supabase/functions/sheet-mirror/mapping.js  (ฝั่ง C&S) + tools/google-sheet-mirror/Code.gs (ฝั่ง Apps Script: หาหัวตาราง/คอลัมน์)
// ไม่แตะฐานข้อมูล/กูเกิ้ลจริง · Run: node tests/sheet-mirror-1114.test.cjs .
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const repo = path.resolve(process.argv[2] || '.');
const M = require(path.join(repo, 'supabase/functions/sheet-mirror/mapping.js'));
const gsCtx = { console };
vm.createContext(gsCtx);
vm.runInContext(fs.readFileSync(path.join(repo, 'tools/google-sheet-mirror/Code.gs'), 'utf8'), gsCtx);
const results = [];
async function check(name, fn) { try { await fn(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.stack || e.message }); } }

const sale = (o) => ({ line_id: 'L1', bill_id: 'B1', bill_date: '2026-11-14', created_at: '2026-11-14T12:30:00+00:00', branch: 'พิษณุโลก',
  staff_nick: 'มายด์', staff_name: 'มายด์ดี สวยงาม', customer_name: 'ปาวีณา  จันตาเรียน', customer_source: 'ปิดจากแอดมิน',
  sale_type: 'crosssell', old_program_name: 'Botox เหมาริ้วรอย', old_price: 2999, new_program_name: 'Filler Neuramis 1 cc', new_price: 4999,
  pay_type: 'จ่ายเต็ม', installment_no: null, amount_paid: 4999, commission_base: 4999, commission_pct: 2, commission_amt: 99.98, commission_note: null, ...o });
const ev = (kind, snapshot, o = {}) => ({ id: 'Q1', event_key: `${kind}:X:new`, source_kind: kind, action: 'new', note: null, snapshot, ...o });

// แถวตัวอย่างจากชีตจริง (แท็บ การตอบแบบฟอร์ม แถวที่ 4) — หัวคอลัมน์แถวที่ 3
const FORM_HEADER = ['ปี', 'เดือน', 'ประทับเวลา', 'ที่อยู่อีเมล', 'วันที่', 'ร้าน/สาขา', 'ชื่อพนักงาน', 'ชื่อลูกค้า', '📍จองมาโปร', '📍จองราคา', '➡️อัพเพิ่ม', '➡️อัพเพิ่มราคา',
  '✅ขายเพิ่ม', '✅ขายเพิ่มราคา', '⏩แบ่งจ่าย/มัดจำ', '⏩ ยอดแบ่งจ่าย/มัดจำ', '💟ขายสินค้า', '💟สินค้าราคา', '✅ยอดรวมที่ได้', '⛔หมายเหตุ', '🔼เปอร์เซ็นต์ค่าคอม',
  'ช่องทาง', 'เดือน', 'ปี', 'ลำดับ'];
const CRM_HEADER = ['ประทับเวลา', 'ที่อยู่อีเมล', 'วันที่', 'สาขา', 'จองจาก', 'ชื่อพนักงาน', 'ชื่อลูกค้า', '✅ประเภท', '✅จองโปร', '✅โปรราคาเต็ม', '🎯ยอดที่ชำระ', '⛔หมายเหตุ',
  '🌟เปอร์เซ็นต์ค่าคอม', 'ในระบบ', 'ลค.เข้ามาใช้บริการ', 'ค่าคอมที่ได้', 'คอลัมน์ 1', '', '', 'จองจาก'];
const DATA_HEADER = ['ประทับเวลา', '⛔วันที่', '📍ชื่อพนักงาน', '📍สาขา', '◾ค่ามือ', '◾อัพเซลล์', '◾ขายเพิ่ม', '◾ขายของ'];

(async () => {
  await check('ขายเพิ่ม จ่ายเต็ม = แถวแบบฟอร์มเดิม (ยอดรวมที่ได้ = ยอดที่ชำระ เหมือนข้อความ Telegram)', () => {
    const [r] = M.rowsForEvent(ev('sale', sale()), {});
    assert.equal(r.target, 'upsell');
    const v = r.values;
    assert.deepEqual([v['ปี'], v['เดือน'], v['วันที่'], v['สาขา'], v['ชื่อพนักงาน'], v['ชื่อลูกค้า'], v['จองมาโปร'], v['จองราคา'], v['ขายเพิ่ม'], v['ขายเพิ่มราคา'],
      v['อัพเพิ่ม'], v['แบ่งจ่าย/มัดจำ'], v['ยอดรวมที่ได้'], v['หมายเหตุ'], v['เปอร์เซ็นต์ค่าคอม'], v['ช่องทาง'], v['เดือน#2'], v['ปี#2'], v['ที่อยู่อีเมล']],
      [2026, 'พ.ย. 2026', '2026-11-14', 'ARANA พิษณุโลก', 'มายด์', 'ปาวีณา จันตาเรียน', 'Botox เหมาริ้วรอย', 2999, 'Filler Neuramis 1 cc', 4999,
       '', '', 4999, '', 2, 'ปิดจากแอดมิน', 'พ.ย.', 2026, 'ระบบ C&S']);
    assert.equal(v['ประทับเวลา'], '2026-11-14T12:30:00+00:00');
  });
  await check('อัพเซล / ขายสินค้า / แบ่งชำระ / walkin / ชื่อร้านที่ตั้งเอง', () => {
    const up = M.rowsForEvent(ev('sale', sale({ sale_type: 'upsell', new_program_name: 'Botox 100u', new_price: 15000, amount_paid: 15000, commission_pct: 1.5 })),
      { branch_labels: { 'พิษณุโลก': 'ALYN พิษณุโลก' } })[0].values;
    assert.deepEqual([up['อัพเพิ่ม'], up['อัพเพิ่มราคา'], up['ขายเพิ่ม'], up['ยอดรวมที่ได้'], up['สาขา'], up['เปอร์เซ็นต์ค่าคอม']], ['Botox 100u', 15000, '', 15000, 'ALYN พิษณุโลก', 1.5]);
    const pr = M.rowsForEvent(ev('sale', sale({ sale_type: 'product', new_program_name: 'ครีมทารักแร้ 1หลอด', new_price: 390, amount_paid: 390, old_program_name: 'walkin', old_price: 0 })), {})[0].values;
    assert.deepEqual([pr['ขายสินค้า'], pr['สินค้าราคา'], pr['จองมาโปร'], pr['จองราคา'], pr['ยอดรวมที่ได้']], ['ครีมทารักแร้ 1หลอด', 390, '', '', 390]);
    const pt = M.rowsForEvent(ev('sale', sale({ pay_type: 'แบ่งชำระ', installment_no: '2', new_price: 20000, amount_paid: 10000, commission_note: 'งวด 2/2' })), {})[0].values;
    assert.deepEqual([pt['ขายเพิ่มราคา'], pt['แบ่งจ่าย/มัดจำ'], pt['ยอดแบ่งจ่าย/มัดจำ'], pt['ยอดรวมที่ได้'], pt['หมายเหตุ']], [20000, 'แบ่งชำระ 2', 10000, 10000, 'งวด 2/2']);
    const nn = M.rowsForEvent(ev('sale', sale({ staff_nick: null, staff_name: 'สมศรี  ใจงาม' })), {})[0].values;
    assert.equal(nn['ชื่อพนักงาน'], 'สมศรี');
  });
  await check('แก้ไข/ยกเลิก: แถวใหม่ ไม่ลบแถวเดิม · ถอยรายการเดิม = ยอดติดลบ + หมายเหตุ', () => {
    const rv = M.rowsForEvent(ev('sale', sale({ commission_note: 'เดิม' }), { action: 'reverse', note: '(ขอแก้: ใส่ยอดผิด)' }), {})[0].values;
    assert.deepEqual([rv['ขายเพิ่มราคา'], rv['ยอดรวมที่ได้'], rv['จองราคา'], rv['เปอร์เซ็นต์ค่าคอม']], [-4999, -4999, 2999, 2]);
    assert.equal(rv['หมายเหตุ'], 'แก้ไข จาก C&S — ยกเลิกรายการเดิม · (ขอแก้: ใส่ยอดผิด) · เดิม');
    const ed = M.rowsForEvent(ev('sale', sale(), { action: 'edit', note: '(ขอแก้: x)' }), {})[0].values;
    assert.deepEqual([ed['ยอดรวมที่ได้'], ed['หมายเหตุ']], [4999, 'แก้ไข จาก C&S — รายการใหม่ · (ขอแก้: x)']);
  });
  const dep = (o) => ({ deposit_id: 'D1', deposit_no: 'DEP-001', deposit_date: '2026-11-13', created_at: '2026-11-13T03:00:00Z', branch: 'กำแพงเพชร', closer_role: 'แอดมิน',
    channel: 'Live สด', customer_name: 'แก้วปารถนา โสดา', program_name: 'Set A Drip IV 1แถม1', package_price: 699, deposit_amount: 499, commission_pct: 1, commission_amt: 4.99,
    note: '-', staff_nick: 'ชมพู', staff_name: 'ชมพู่ ดี', ...o });
  await check('มัดจำทางแชท (แอดมิน/CRM) → แท็บ ตอบฟอร์ม CRM แบบแถวเดิม', () => {
    const [r] = M.rowsForEvent(ev('deposit', dep()), {});
    assert.equal(r.target, 'crm');
    assert.deepEqual(r.values, { 'ประทับเวลา': '2026-11-13T03:00:00Z', 'ที่อยู่อีเมล': 'ระบบ C&S', 'วันที่': '2026-11-13', 'สาขา': 'กำแพงเพชร', 'จองจาก': 'Live สด',
      'ชื่อพนักงาน': 'ชมพู', 'ชื่อลูกค้า': 'แก้วปารถนา โสดา', 'ประเภท': 'มัดจำ', 'จองโปร': 'Set A Drip IV 1แถม1', 'โปรราคาเต็ม': 699, 'ยอดที่ชำระ': 499,
      'หมายเหตุ': 'DEP-001', 'เปอร์เซ็นต์ค่าคอม': 1, 'ค่าคอมที่ได้': 4.99 });
    assert.equal(M.rowsForEvent(ev('deposit', dep({ closer_role: 'CRM' })), {})[0].target, 'crm');
    const c = M.rowsForEvent(ev('deposit', dep(), { action: 'cancel', note: 'ยกเลิกโดยผู้บันทึก: ใส่ยอดผิด' }), {})[0].values;
    assert.deepEqual([c['ยอดที่ชำระ'], c['ค่าคอมที่ได้'], c['โปรราคาเต็ม'], c['หมายเหตุ']], [-499, -4.99, 699, 'ยกเลิก จาก C&S · ยกเลิกโดยผู้บันทึก: ใส่ยอดผิด · DEP-001']);
  });
  await check('มัดจำหน้าร้าน → แท็บ การตอบแบบฟอร์ม ช่องแบ่งจ่าย/มัดจำ', () => {
    const [r] = M.rowsForEvent(ev('deposit', dep({ closer_role: 'หน้าร้าน', channel: 'หน้าร้าน', deposit_amount: 1000, commission_pct: 1 })), {});
    assert.equal(r.target, 'upsell');
    assert.deepEqual([r.values['แบ่งจ่าย/มัดจำ'], r.values['ยอดแบ่งจ่าย/มัดจำ'], r.values['ยอดรวมที่ได้'], r.values['สาขา'], r.values['ช่องทาง']],
      ['มัดจำ Set A Drip IV 1แถม1', 1000, 1000, 'ARANA กำแพงเพชร', 'หน้าร้าน']);
  });
  await check('ยืนยันยอดรายวัน → แท็บ Data (ค่ามือ อัพเซลล์ ขายเพิ่ม ขายของ) สาขาไม่มีคำนำหน้า', () => {
    const [r] = M.rowsForEvent(ev('daily', { for_date: '2026-11-14', branch: 'แม่สอด', at: '2026-11-14T13:00:00Z', staff_nick: 'กุ๊กไก่', fee: 255, upsell: 1500, cross: 1987.5, product: 390 }), {});
    assert.equal(r.target, 'daily');
    assert.deepEqual(r.values, { 'ประทับเวลา': '2026-11-14T13:00:00Z', 'วันที่': '2026-11-14', 'ชื่อพนักงาน': 'กุ๊กไก่', 'สาขา': 'แม่สอด',
      'ค่ามือ': 255, 'อัพเซลล์': 1500, 'ขายเพิ่ม': 1987.5, 'ขายของ': 390 });
  });
  await check('รหัสแถว = event_key (ส่งซ้ำ = รหัสเดิม) · ประเภทที่ไม่รู้จัก error · ทดสอบไม่มีข้อมูล', () => {
    const e = ev('sale', sale(), { event_key: 'sale:L1:new' });
    assert.equal(M.rowsForEvent(e, {})[0].key, M.rowsForEvent(e, {})[0].key);
    assert.equal(M.rowsForEvent(e, {})[0].key, 'sale:L1:new');
    assert.throws(() => M.rowsForEvent(ev('stock', {}), {}), /UNKNOWN_KIND/);
    assert.deepEqual(M.rowsForEvent(ev('test', {}, { event_key: 'test:1' }), {}), [{ key: 'test:1', target: 'test', values: {} }]);
  });
  await check('ผลตอบกลับจาก Apps Script → สำเร็จเมื่อทุกแถวผ่าน (เขียนซ้ำ = ผ่าน) · ไม่มีผล/ผิด = ลองใหม่', () => {
    const rows = [{ key: 'a' }, { key: 'b' }];
    assert.deepEqual(M.eventOutcome(rows, [{ key: 'a', ok: true, row: 10 }, { key: 'b', ok: true, dup: true, row: 9 }]), { ok: true, note: 'แถว 10, เคยเขียนแล้ว แถว 9' });
    assert.equal(M.eventOutcome(rows, [{ key: 'a', ok: true, row: 10 }]).ok, false);
    assert.match(M.eventOutcome(rows, [{ key: 'a', ok: true }, { key: 'b', ok: false, error: 'ไม่พบแท็บ Data' }]).error, /ไม่พบแท็บ Data/);
  });
  await check('Apps Script: ตัดอีโมจิจากหัวคอลัมน์ + ชื่อเรียกต่างกันเป็นชื่อเดียว', () => {
    assert.equal(gsCtx.csNormHeader('⏩ ยอดแบ่งจ่าย/มัดจำ'), 'ยอดแบ่งจ่าย/มัดจำ');
    assert.equal(gsCtx.csNormHeader('🔼เปอร์เซ็นต์ค่าคอม'), 'เปอร์เซ็นต์ค่าคอม');
    assert.equal(gsCtx.csNormHeader('ร้าน/สาขา'), 'สาขา');
    assert.equal(gsCtx.csNormHeader('◾อัพเซลล์'), 'อัพเซลล์');
    assert.equal(gsCtx.csNormHeader('📍  ชื่อพนักงาน'), 'ชื่อพนักงาน');
    assert.equal(gsCtx.csNormHeader('ลค.เข้ามาใช้บริการ'), 'ลค.เข้ามาใช้บริการ');
  });
  await check('Apps Script: แท็บฟอร์มหัว 3 ชั้น → เลือกแถวที่ 3 · เดือน/ปี ชุดที่สองเป็น #2 · ทุกช่องที่ C&S ส่งมีคอลัมน์รองรับ', () => {
    const top = [FORM_HEADER.map(() => 'ข้อมูลอัพเซลล์'), FORM_HEADER.map((h, i) => i === 8 ? 'จองมาโปร' : ''), FORM_HEADER, FORM_HEADER.map(() => 'x')];
    const h = gsCtx.csPickHeaderRow(top, gsCtx.CS_KNOWN);
    assert.equal(h.index, 2);
    const keys = gsCtx.csColumnKeys(FORM_HEADER);
    assert.deepEqual([keys[22], keys[23], keys[24]], ['เดือน#2', 'ปี#2', 'ลำดับ']);
    for (const k of Object.keys(M.rowsForEvent(ev('sale', sale()), {})[0].values)) assert.ok(keys.includes(k), 'ไม่มีคอลัมน์รองรับ ' + k);
    for (const k of Object.keys(M.rowsForEvent(ev('deposit', dep({ closer_role: 'หน้าร้าน' })), {})[0].values)) assert.ok(keys.includes(k), 'ไม่มีคอลัมน์รองรับ ' + k);
  });
  await check('Apps Script: แท็บ CRM และแท็บ Data รองรับทุกช่องที่ส่ง', () => {
    const ck = gsCtx.csColumnKeys(CRM_HEADER);
    for (const k of Object.keys(M.rowsForEvent(ev('deposit', dep()), {})[0].values)) assert.ok(ck.includes(k), 'CRM ไม่มี ' + k);
    assert.equal(gsCtx.csPickHeaderRow([CRM_HEADER], gsCtx.CS_KNOWN).index, 0);
    const dk = gsCtx.csColumnKeys(DATA_HEADER);
    for (const k of Object.keys(M.rowsForEvent(ev('daily', { for_date: '2026-11-14', staff_nick: 'a' }), {})[0].values)) assert.ok(dk.includes(k), 'Data ไม่มี ' + k);
    // แท็บ Data มีหัวรุ่นเก่า (ไม่มีค่ามือ) ในแถว 2 → ต้องเลือกแถว 1
    const old = ['ประทับเวลา', 'วันที่', '📍  ชื่อพนักงาน', '📍  สาขา', '◾อัพเซลล์', '◾ขายเพิ่ม', '◾ขายของ'];
    assert.equal(gsCtx.csPickHeaderRow([DATA_HEADER, old, ['14/2/2024', '9/1/2024', 'นอม', 'พิษณุโลก']], gsCtx.CS_KNOWN).index, 0);
  });
  await check('Apps Script: รหัสลับต้องตรงทุกตัวอักษร · ยังไม่ตั้ง/สั้นเกิน = ปฏิเสธ', () => {
    let secret = '';
    gsCtx.PropertiesService = { getScriptProperties: () => ({ getProperty: () => secret }) };
    assert.equal(gsCtx.csSecretOk('anything'), false);
    secret = 'short';
    assert.equal(gsCtx.csSecretOk('short'), false);
    secret = 'a'.repeat(32) + 'b'.repeat(32);
    assert.equal(gsCtx.csSecretOk('a'.repeat(32) + 'b'.repeat(32)), true);
    assert.equal(gsCtx.csSecretOk('a'.repeat(32) + 'b'.repeat(31) + 'c'), false);
    assert.equal(gsCtx.csSecretOk(undefined), false);
  });
  await check('ลับไม่หลุดไปหน้าเว็บ: js/ ไม่มี SHEET_MIRROR / CS_SECRET / script.google.com', () => {
    const files = fs.readdirSync(path.join(repo, 'js'), { recursive: true }).filter(f => String(f).endsWith('.js'));
    for (const f of files) {
      const s = fs.readFileSync(path.join(repo, 'js', String(f)), 'utf8');
      assert.doesNotMatch(s, /SHEET_MIRROR_(URL|SECRET)|CS_SECRET|script\.google\.com\/macros/, String(f));
    }
  });

  for (const r of results) console.log(r.status, r.name, r.detail ? '\n   ' + r.detail : '');
  const f = results.filter(r => r.status === 'FAIL').length;
  console.log(`\n${results.length - f} PASS / ${f} FAIL`);
  process.exitCode = f ? 1 : 0;
})();
