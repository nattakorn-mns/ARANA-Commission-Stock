// ตรวจการแปลงแถว "ส่งข้อมูลสำรองเข้ากูเกิ้ลชีต" แท็บใหม่ของระบบ C&S (คุณออม 14/11 รอบ 2, SQL ไฟล์ 36)
//   supabase/functions/sheet-mirror/mapping.js (ฝั่ง C&S) + tools/google-sheet-mirror/Code.gs (ฝั่ง Apps Script: หัวคอลัมน์/เขียนทับตามเลขอ้างอิง)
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

// snapshot แบบที่ private.sm_state (SQL ไฟล์ 36) ส่งมา
const sale = (o) => ({ kind: 'sale', date: '2026-11-14', branch: 'พิษณุโลก', staff: 'มายด์', customer: 'ปาวีณา  จันตาเรียน', sale_type: 'crosssell',
  old_program_name: 'Botox เหมาริ้วรอย', old_price: 2999, pay_type: 'จ่ายเต็ม', installment_no: null, new_program_name: 'Filler Neuramis 1 cc', new_price: 4999,
  amount_paid: 4999, commission_base: 4999, commission_pct: 2, commission_amt: 99.98, commission_note: null, customer_source: 'ปิดจากแอดมิน',
  status: 'รอตรวจ', at: '2026-11-14T12:30:00Z', ...o });
const dep = (o) => ({ kind: 'deposit', date: '2026-11-13', branch: 'กำแพงเพชร', staff: 'น้ำ', customer: 'แก้วปารถนา โสดา', closer_role: 'แอดมิน',
  payment_method: 'กสิกร 123 (ARANA)', program_name: 'Set A Drip IV', package_price: 699, deposit_amount: 499, rule_base: 300, commission_pct: 3,
  commission_amt: 9, channel: 'Live สด', deposit_no: 'DEP-001', note: null, edit_reason: null, status: 'รอตรวจ', at: '2026-11-13T03:00:00Z', ...o });
const ev = (kind, snapshot, key) => ({ id: 'Q1', gen: 1, event_key: key || `${kind}:X1`, source_kind: kind, action: 'upsert', snapshot });

(async () => {
  await check('คอลัมน์แท็บ "จากระบบ C&S" = ตารางคัดกรองผู้ตรวจ (18 ช่อง) + เลขอ้างอิง + อัปเดตล่าสุด · ตรงกับ Code.gs', () => {
    const audit = fs.readFileSync(path.join(repo, 'js/modules/audit.js'), 'utf8');
    const m = /const AUD_CM_COLS = \[([\s\S]*?)\];/.exec(audit);
    assert.ok(m, 'หา AUD_CM_COLS ใน audit.js ไม่เจอ');
    const audCols = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]).filter(c => c !== 'รูป/OPD' && c !== 'จัดการ');
    assert.deepEqual(M.COLS, [...audCols, 'เลขอ้างอิง C&S', 'อัปเดตล่าสุด']);
    assert.deepEqual([...gsCtx.CS_COLS], M.COLS);
    assert.deepEqual([...gsCtx.CS_DAILY_COLS], M.DAILY_COLS);
    assert.equal(M.TAB_MAIN, 'จากระบบ C&S');
    assert.equal(M.TAB_DAILY, 'ยืนยันยอดรายวัน C&S');
    assert.equal(gsCtx.CS_DEFAULTS.CS_TAB_MAIN, M.TAB_MAIN);
    assert.equal(gsCtx.CS_DEFAULTS.CS_TAB_DAILY, M.TAB_DAILY);
  });
  await check('รายการขาย → 1 แถว ช่องตรงกับตารางผู้ตรวจ · เลขอ้างอิง = event_key', () => {
    const [r] = M.rowsForEvent(ev('sale', sale(), 'sale:L1'));
    assert.equal(r.target, 'cs'); assert.equal(r.key, 'sale:L1'); assert.ok(!r.partial);
    const v = r.values;
    assert.deepEqual(Object.keys(v), M.COLS);
    assert.deepEqual([v['วันที่'], v['สาขา'], v['พนักงาน'], v['ชื่อลูกค้า'], v['จองมาโปร'], v['จองราคา'], v['ค่ามือ'], v['ประเภท'], v['การชำระ'], v['รายการ'],
      v['ราคาเต็ม'], v['ยอดที่ชำระ'], v['ยอดที่ได้'], v['% ค่าคอม'], v['ยอดเงินที่ได้'], v['ช่องทาง'], v['หมายเหตุ'], v['สถานะ'], v['เลขอ้างอิง C&S'], v['อัปเดตล่าสุด']],
      ['2026-11-14', 'พิษณุโลก', 'มายด์', 'ปาวีณา จันตาเรียน', '', '', '', 'ขายเพิ่ม', 'จ่ายเต็ม', 'Filler Neuramis 1 cc',
       4999, 4999, 4999, 2, 99.98, 'ปิดจากแอดมิน', '', 'รอตรวจ', 'sale:L1', '2026-11-14T12:30:00Z']);
  });
  await check('อัพเซลส์: จองมาโปร/จองราคา · walkin = Walk-in · แบ่งชำระงวด · จ่ายส่วนที่เหลือ', () => {
    const up = M.rowsForEvent(ev('sale', sale({ sale_type: 'upsell', old_program_name: 'walkin', old_price: 0, amount_paid: 15000, commission_base: 15000 })))[0].values;
    assert.deepEqual([up['ประเภท'], up['จองมาโปร'], up['จองราคา']], ['อัพเซลส์', 'Walk-in', 0]);
    assert.equal(M.rowsForEvent(ev('sale', sale({ pay_type: 'แบ่งชำระ', installment_no: '2' })))[0].values['การชำระ'], 'แบ่งชำระ งวดที่ 2');
    assert.equal(M.rowsForEvent(ev('sale', sale({ pay_type: 'จ่ายเพิ่มจากมัดจำ' })))[0].values['การชำระ'], 'จ่ายส่วนที่เหลือ');
    assert.equal(M.rowsForEvent(ev('sale', sale({ sale_type: 'product' })))[0].values['ประเภท'], 'ขายสินค้า');
  });
  await check('ยอดที่ได้ไม่ตรงสูตร → หมายเหตุ "ไม่ตรงสูตร: ระบบคิด ฿X" (ยอดที่ได้ยังเป็นยอดที่ยืนยัน)', () => {
    // อัพเซลส์: ระบบคิด = ชำระ − ราคาจอง = 15000 − 9000 = 6000 · พนักงานยืนยัน 7000
    const s = sale({ sale_type: 'upsell', old_price: 9000, amount_paid: 15000, commission_base: 7000, commission_note: 'ลูกค้าได้ส่วนลดพิเศษ' });
    const v = M.rowsForEvent(ev('sale', s))[0].values;
    assert.equal(v['ยอดที่ได้'], 7000);
    assert.equal(v['หมายเหตุ'], 'ลูกค้าได้ส่วนลดพิเศษ · ไม่ตรงสูตร: ระบบคิด ฿6,000.00');
    assert.equal(M.baseWarn(sale({ sale_type: 'upsell', old_price: 9000, amount_paid: 15000, commission_base: 6000 })), '');
    assert.equal(M.baseWarn(sale({ sale_type: 'upsell', old_price: 9000, amount_paid: 15000, pay_type: 'จ่ายเพิ่มจากมัดจำ', commission_base: 15000 })), '');
    assert.equal(M.baseWarn(sale({ commission_base: null })), '');
  });
  await check('สถานะ 5 แบบ ผ่านตรง · ค่าแปลก = รอตรวจ', () => {
    for (const st of ['รอตรวจ', 'อนุมัติแล้ว', 'ตีกลับ', 'ยกเลิก', 'แก้ไขแล้ว']) assert.equal(M.rowsForEvent(ev('sale', sale({ status: st })))[0].values['สถานะ'], st);
    assert.equal(M.rowsForEvent(ev('sale', sale({ status: 'อะไรก็ไม่รู้' })))[0].values['สถานะ'], 'รอตรวจ');
  });
  await check('ค่ามือ → แถวประเภท "ค่ามือ" ช่องค่ามือ + รายการโปรแกรม', () => {
    const v = M.rowsForEvent(ev('fee', { kind: 'fee', date: '2026-11-14', branch: 'แม่สอด', staff: 'ฝน', customer: 'ก', fee: 350, programs: 'Botox, Filler',
      customer_source: 'Walk-in', status: 'อนุมัติแล้ว', at: 'x' }, 'fee:B1:U1'))[0].values;
    assert.deepEqual([v['ประเภท'], v['ค่ามือ'], v['รายการ'], v['ยอดเงินที่ได้'], v['สถานะ'], v['เลขอ้างอิง C&S']], ['ค่ามือ', 350, 'Botox, Filler', '', 'อนุมัติแล้ว', 'fee:B1:U1']);
  });
  await check('มัดจำ → ประเภท "มัดจำ…" ตามคนปิด · ยอดที่ได้ = ยอดตามกติกา · ขอแก้ไขขึ้นในหมายเหตุ', () => {
    const a = M.rowsForEvent(ev('deposit', dep(), 'deposit:D1'))[0].values;
    assert.deepEqual([a['ประเภท'], a['การชำระ'], a['รายการ'], a['ราคาเต็ม'], a['ยอดที่ชำระ'], a['ยอดที่ได้'], a['% ค่าคอม'], a['ยอดเงินที่ได้'], a['ช่องทาง'], a['หมายเหตุ']],
      ['มัดจำทางแชท', 'กสิกร 123 (ARANA)', 'Set A Drip IV', 699, 499, 300, 3, 9, 'Live สด', 'DEP-001']);
    assert.equal(M.rowsForEvent(ev('deposit', dep({ closer_role: 'CRM' })))[0].values['ประเภท'], 'มัดจำ CRM');
    assert.equal(M.rowsForEvent(ev('deposit', dep({ closer_role: 'หน้าร้าน', rule_base: null, package_price: 0 })))[0].values['ประเภท'], 'มัดจำหน้าร้าน');
    const nb = M.rowsForEvent(ev('deposit', dep({ rule_base: null, package_price: 0 })))[0].values;
    assert.deepEqual([nb['ยอดที่ได้'], nb['ราคาเต็ม']], [499, '']);
    const ed = M.rowsForEvent(ev('deposit', dep({ edit_reason: 'ใส่ยอดผิด', note: 'โอนสองครั้ง' })))[0].values;
    assert.equal(ed['หมายเหตุ'], 'DEP-001 · โอนสองครั้ง · ขอแก้ไข: ใส่ยอดผิด');
  });
  await check('ยืนยันยอดรายวัน → แท็บ "ยืนยันยอดรายวัน C&S" รวมยอดให้', () => {
    const [r] = M.rowsForEvent(ev('daily', { kind: 'daily', date: '2026-11-14', branch: 'พิษณุโลก', staff: 'มายด์', fee: 500, upsell: 120.5, cross: 80, product: 0,
      status: 'ส่งแล้ว', times: 2, at: 'x' }, 'daily:U1:B1:2026-11-14'));
    assert.equal(r.target, 'cs_daily');
    assert.deepEqual(Object.keys(r.values), M.DAILY_COLS);
    assert.deepEqual([r.values['รวม'], r.values['ส่งครั้งที่'], r.values['สถานะ']], [700.5, 2, 'ส่งแล้ว']);
  });
  await check('รายการถูกลบ (ไม่มี snapshot) → แถวเปลี่ยนสถานะเป็น "ยกเลิก" อย่างเดียว · ชนิดแปลก = ผิด · ทดสอบ = ไม่เขียน', () => {
    const [r] = M.rowsForEvent(ev('sale', null, 'sale:GONE'));
    assert.equal(r.partial, true);
    assert.deepEqual(r.values, { 'สถานะ': 'ยกเลิก', 'เลขอ้างอิง C&S': 'sale:GONE', 'อัปเดตล่าสุด': '' });
    assert.throws(() => M.rowsForEvent(ev('อื่น', {})), /UNKNOWN_KIND/);
    assert.deepEqual(M.rowsForEvent(ev('test', null, 'test:1')), [{ key: 'test:1', target: 'test', values: {} }]);
  });
  await check('ผลตอบกลับ → สำเร็จเมื่อทุกแถวสำเร็จ', () => {
    const rows = [{ key: 'a' }, { key: 'b' }];
    assert.deepEqual(M.eventOutcome(rows, [{ key: 'a', ok: true, row: 5, updated: true }, { key: 'b', ok: true, row: 9, updated: false }]), { ok: true, note: 'แก้แถว 5, แถวใหม่ 9' });
    assert.equal(M.eventOutcome(rows, [{ key: 'a', ok: true }]).ok, false);
    assert.match(M.eventOutcome(rows, [{ key: 'a', ok: true }, { key: 'b', ok: false, error: 'BUSY' }]).error, /BUSY/);
  });

  // ---- ฝั่ง Apps Script ----
  await check('Apps Script หัวคอลัมน์: แท็บว่าง = หัวครบ · มีคอลัมน์ของตัวเอง/สลับลำดับ = ใช้ของเดิม + ต่อช่องที่ขาดทางขวา', () => {
    const p0 = gsCtx.csPlanHeader([], gsCtx.CS_COLS);
    assert.deepEqual([...p0.header], M.COLS); assert.equal(p0.added, M.COLS.length);
    const p1 = gsCtx.csPlanHeader(['สถานะ', 'วันที่', 'ของฉัน', '', ''], gsCtx.CS_COLS);
    assert.equal(p1.index['สถานะ'], 0); assert.equal(p1.index['วันที่'], 1); assert.equal(p1.index['ของฉัน'], 2);
    assert.equal(p1.header.length, 3 + M.COLS.length - 2);
    assert.equal(p1.added, M.COLS.length - 2);
    const p2 = gsCtx.csPlanHeader([...M.COLS], gsCtx.CS_COLS);
    assert.equal(p2.added, 0);
  });
  await check('Apps Script เขียนทับตามเลขอ้างอิง: แถวเดิม = แก้ที่เดิม · แถวใหม่ = ต่อท้าย · ส่งซ้ำ = ไม่เพิ่มแถว · ไม่แตะคอลัมน์ของผู้ใช้', () => {
    const plan = gsCtx.csPlanHeader(['ของฉัน', ...M.COLS], gsCtx.CS_COLS);
    const W = plan.header.length, kIdx = plan.index['เลขอ้างอิง C&S'], sIdx = plan.index['สถานะ'];
    const mk = (key, st) => { const r = new Array(W).fill(''); r[0] = 'โน้ตของฉัน'; r[kIdx] = key; r[sIdx] = st; return r; };
    const data = [mk('sale:A', 'รอตรวจ'), mk('sale:B', 'รอตรวจ')];
    const rowB = M.rowsForEvent(ev('sale', sale({ status: 'อนุมัติแล้ว' }), 'sale:B'))[0];
    const rowC = M.rowsForEvent(ev('sale', sale(), 'sale:C'))[0];
    const m1 = gsCtx.csMergeRows(data, plan, [rowB, rowC], 'Asia/Bangkok');
    assert.equal(data.length, 3);
    assert.equal(data[1][sIdx], 'อนุมัติแล้ว'); assert.equal(data[1][0], 'โน้ตของฉัน');
    assert.equal(data[2][kIdx], 'sale:C');
    assert.deepEqual([m1.changedFrom, m1.changedTo, [...m1.appended]], [1, 1, [2]]);
    assert.deepEqual(JSON.parse(JSON.stringify(m1.results)), [{ key: 'sale:B', ok: true, row: 3, updated: true }, { key: 'sale:C', ok: true, row: 4, updated: false }]);
    // ส่งซ้ำทั้งก้อน (รอบ 00:05) → จำนวนแถวเท่าเดิม
    const m2 = gsCtx.csMergeRows(data, plan, [rowB, rowC], 'Asia/Bangkok');
    assert.equal(data.length, 3); assert.equal(m2.appended.length, 0);
  });
  await check('Apps Script แถวบางส่วน (รายการถูกลบ): มีแถว = เปลี่ยนสถานะเป็นยกเลิก ตัวเลขเดิมคงไว้ · ไม่มีแถว = ไม่เขียน', () => {
    const plan = gsCtx.csPlanHeader([...M.COLS], gsCtx.CS_COLS);
    const data = [M.COLS.map(c => c === 'เลขอ้างอิง C&S' ? 'sale:X' : c === 'ยอดเงินที่ได้' ? 99 : c === 'สถานะ' ? 'รอตรวจ' : '')];
    const gone = M.rowsForEvent(ev('sale', null, 'sale:X'))[0];
    const gone2 = M.rowsForEvent(ev('sale', null, 'sale:NEVER'))[0];
    const m = gsCtx.csMergeRows(data, plan, [gone, gone2], 'Asia/Bangkok');
    assert.equal(data.length, 1);
    assert.equal(data[0][plan.index['สถานะ']], 'ยกเลิก');
    assert.equal(data[0][plan.index['ยอดเงินที่ได้']], 99);
    assert.equal(m.results[1].ok, true); assert.match(m.results[1].info, /ไม่ต้องเขียน/);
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
  await check('เลิกเขียนแท็บเดิมแล้ว: ไม่มีชื่อแท็บเดิม/ป้ายสาขาในโค้ดส่ง', () => {
    const code = fs.readFileSync(path.join(repo, 'tools/google-sheet-mirror/Code.gs'), 'utf8') + fs.readFileSync(path.join(repo, 'supabase/functions/sheet-mirror/mapping.js'), 'utf8');
    assert.doesNotMatch(code, /UPSELL_TAB|CRM_TAB|DAILY_TAB|_cs_keys|branch_labels/);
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
