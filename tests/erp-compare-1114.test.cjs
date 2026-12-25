// ตรวจตรรกะ "เทียบกับ ERP" (คุณออม 14/11, SQL ไฟล์ 33) — js/erp-compare.js + หน้า erp-compare-page.js ใน Node VM ไม่แตะฐานข้อมูลจริง
// Run: node tests/erp-compare-1114.test.cjs .
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const repo = path.resolve(process.argv[2] || '.');
const C = require(path.join(repo, 'js/erp-compare.js'));
const results = [];
async function check(name, fn) { try { await fn(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.stack || e.message }); } }

const users = [
  { id: 'U1', name: 'ฝน  ใจดี', nickname: 'ฝน', erp_emp_code: 'EMP1' },
  { id: 'U2', name: 'มายด์ สวยงาม', nickname: 'มายด์', erp_emp_code: 'EMP2' },
  { id: 'U3', name: 'ชื่อซ้ำ', erp_emp_code: null }, { id: 'U4', name: 'ชื่อซ้ำ', erp_emp_code: null },
];
const cs = (o) => ({ src: 'service', id: 'S' + Math.random().toString(36).slice(2, 8), bill_id: 'B1', date: '2026-11-13', branch: 'พิษณุโลก', hn: 'HN1',
  customer_name: 'คุณขวัญใจ', staff_user_id: 'U1', fee_kind: 'ค่ามือ', amount: 100, program: 'Botox', ...o });
let rid = 0;
const erp = (lines, o) => ({ id: 'E' + (++rid), service_date: '2026-11-13', branch: 'สาขาพิษณุโลก', customer_hn: 'HN1', customer_name: 'คุณขวัญใจ',
  service_name: 'Botox', staff_commissions: lines, voided: false, receipt_no: 'RC-1', keyed_by_name: 'แนน', ...o });
const hand = (amt, o) => ({ name: 'ฝน ใจดี', amount: amt, source: 'service_usage', emp_code: 'EMP1', ...o });
const comm = (amt, o) => ({ name: 'ฝน ใจดี', amount: amt, commission_amount: amt, hand_fee_amount: 0, source: 'receipt', emp_code: 'EMP1', program: 'Filler 1 cc', ...o });
const run = (csLines, erpRows, from = '2026-10-26', to = '2026-11-25', reports = []) => C.run({ users, cs_lines: csLines, erp_rows: erpRows, from, to, reports });

(async () => {
  await check('รอบเงินเดือน 26–25: 14/11 → 26 ต.ค.–25 พ.ย. · 26/11 → 26 พ.ย.–25 ธ.ค. · ข้ามปี', () => {
    assert.deepEqual([C.payrollPeriod('2026-11-14').from, C.payrollPeriod('2026-11-14').to], ['2026-10-26', '2026-11-25']);
    assert.deepEqual([C.payrollPeriod('2026-11-26').from, C.payrollPeriod('2026-11-26').to], ['2026-11-26', '2026-12-25']);
    assert.deepEqual([C.payrollPeriod('2027-01-10').from, C.payrollPeriod('2027-01-10').to], ['2026-12-26', '2027-01-25']);
    assert.equal(C.payrollPeriod('2026-11-25').to, '2026-11-25');
    assert.match(C.payrollPeriod('2026-11-14').label, /26 ต\.ค\. – 25 พ\.ย\. 2569/);
  });
  await check('ตัวเลือกรอบ: ไม่ย้อนก่อนรอบแรกที่เทียบได้ (ต.ค. เทียบไม่ได้)', () => {
    const o = C.periodOptions('2027-01-05', 6);
    assert.deepEqual(o.map(p => p.to), ['2027-01-25', '2026-12-25', '2026-11-25']);
    assert.equal(C.periodOptions('2026-10-01', 6)[0].to, '2026-11-25');
  });
  await check('กติกาแยกค่ามือ/ค่าคอม = ERP splitStaffFee (บรรทัดใหม่/เก่า/แก้ค่ามือ/แหล่งที่ไม่นับ)', () => {
    assert.deepEqual(C.splitStaffFee({ amount: 30, source: 'service_usage' }), { include: true, comm: 0, hand: 30 });
    assert.deepEqual(C.splitStaffFee({ amount: 50, source: 'receipt' }), { include: true, comm: 50, hand: 0 });
    assert.deepEqual(C.splitStaffFee({ amount: 99, commission_amount: 40, hand_fee_amount: 59, source: 'receipt' }), { include: true, comm: 40, hand: 59 });
    assert.deepEqual(C.splitStaffFee({ amount: 20, source: 'service_usage_edit', role: 'Beauty Consult · ค่าคอมมิชชั่น' }), { include: true, comm: 20, hand: 0 });
    assert.equal(C.splitStaffFee({ amount: 20, source: 'other' }).include, false);
    // ต้นฉบับใน ERP ต้องยังเป็นกติกาเดียวกัน (ถ้ามีไฟล์ worktree ให้เทียบตัวอักษรของเงื่อนไขหลัก)
    const erpSrc = path.resolve(repo, '..', '..', '_cs_sso', 'src', 'lib', 'staff-fee-split.js');
    if (fs.existsSync(erpSrc)) {
      const t = fs.readFileSync(erpSrc, 'utf8');
      assert.ok(t.includes('src === "service_usage" || src === "service_usage_edit" || src === "receipt" || src === "deposit"'));
      assert.ok(t.includes('const isReceipt = src === "receipt" || src === "deposit" || isEditComm;'));
    }
  });
  await check('ชื่อสาขา/ชื่อคน/HN: ตัด "สาขา" · Back Office = พิษณุโลก · ช่องว่างซ้ำ', () => {
    assert.equal(C.normBranch('สาขาแม่สอด'), 'แม่สอด'); assert.equal(C.normBranch('สาขา Back Office'), 'พิษณุโลก'); assert.equal(C.normBranch(''), 'พิษณุโลก');
    assert.equal(C.normName('  ฝน   ใจดี '), 'ฝน ใจดี'); assert.equal(C.normHn(' hn 12 '), 'HN12');
  });
  await check('หาพนักงาน: รหัสพนักงานก่อน → ชื่อเต็ม (ช่องว่างซ้ำได้) → ชื่อซ้ำหลายคน = ไม่เจอ', () => {
    const r = C.makeStaffResolver(users);
    assert.equal(r('EMP2', 'ใครก็ได้').id, 'U2');
    assert.equal(r(null, 'ฝน ใจดี').id, 'U1');
    assert.equal(r(null, 'ชื่อซ้ำ'), null);
    assert.equal(r('EMP9', 'ไม่มีคนนี้'), null);
  });
  await check('ยอดรวมกลุ่มตรง (หลายบรรทัด) = ตรงกันทั้งกลุ่ม แม้แตกบรรทัดไม่เหมือนกัน', () => {
    const res = run([cs({ amount: 60 }), cs({ amount: 40, program: 'Laser' })], [erp([hand(100)])]);
    assert.deepEqual(res.counts, { match: 1, mismatch: 0, cs_only: 0, erp_only: 0 });
  });
  await check('ยอดไม่ตรง: จับคู่ตามโปรแกรมในกลุ่ม ต่าง = ERP − ที่ส่ง', () => {
    const res = run([cs({ fee_kind: 'ค่าคอม', amount: 300, program: 'Filler 1 cc', src: 'sale' }), cs({ fee_kind: 'ค่าคอม', amount: 50, program: 'ครีมกันแดด', src: 'sale' })],
      [erp([comm(250), comm(50, { program: 'ครีมกันแดด' })])]);
    assert.equal(res.counts.mismatch, 1); assert.equal(res.counts.match, 1);
    const m = res.items.find(i => i.status === 'mismatch');
    assert.equal(m.diff, -50); assert.equal(m.program, 'Filler 1 cc'); assert.equal(m.erp[0].bill_ref, 'RC-1'); assert.equal(m.erp[0].keyed_by_name, 'แนน');
  });
  await check('ค่ามือ กับ ค่าคอม แยกกันเสมอ (บรรทัดใหม่ที่มีทั้งสองอย่างแตกเป็น 2 บรรทัด)', () => {
    const res = run([cs({ amount: 59 }), cs({ fee_kind: 'ค่าคอม', amount: 40, src: 'sale' })],
      [erp([{ name: 'ฝน ใจดี', emp_code: 'EMP1', amount: 99, commission_amount: 40, hand_fee_amount: 59, source: 'receipt' }])]);
    assert.deepEqual(res.counts, { match: 2, mismatch: 0, cs_only: 0, erp_only: 0 });
  });
  await check('ERP ลงห่างกันไม่เกิน 1 วัน = ตรงกัน (บอกจำนวนวัน) · เกิน 1 วัน = มีฝั่งเดียวทั้งคู่', () => {
    let res = run([cs({ date: '2026-11-10' })], [erp([hand(100)], { service_date: '2026-11-11' })]);
    assert.equal(res.counts.match, 1); assert.equal(res.items[0].dayShift, 1);
    res = run([cs({ date: '2026-11-10' })], [erp([hand(100)], { service_date: '2026-11-12' })]);
    assert.equal(res.counts.cs_only, 1); assert.equal(res.counts.erp_only, 1);
  });
  await check('ต่างวัน (≤1) และยอดต่าง = ยอดไม่ตรง (คนเดิม ลูกค้าเดิม ประเภทเดิม)', () => {
    const res = run([cs({ date: '2026-11-10', amount: 100 })], [erp([hand(80)], { service_date: '2026-11-11' })]);
    assert.equal(res.counts.mismatch, 1); assert.equal(res.items[0].diff, -20);
  });
  await check('มีฝั่งเดียว: ERP ยังไม่ลง / ยังไม่ได้ส่ง · คนละพนักงาน/คนละ HN ไม่จับคู่กัน', () => {
    const res = run([cs({ hn: 'HN9' })], [erp([hand(100, { name: 'มายด์ สวยงาม', emp_code: 'EMP2' })])]);
    assert.equal(res.counts.cs_only, 1); assert.equal(res.counts.erp_only, 1);
    assert.equal(res.items.find(i => i.status === 'erp_only').staff_user_id, 'U2');
  });
  await check('แถว ERP ที่ยกเลิกแล้วไม่นับ · บรรทัดที่หาคนไม่เจอยังขึ้น (ใช้ชื่อจาก ERP)', () => {
    const res = run([], [erp([hand(100)], { voided: true }), erp([hand(70, { name: 'คนนอก', emp_code: null })])]);
    assert.equal(res.items.length, 1); assert.equal(res.items[0].staffKey, 'n:คนนอก'); assert.equal(res.items[0].staff_user_id, null);
  });
  await check('เฉพาะรายการในรอบ (ข้อมูลเผื่อ ±1 วันใช้จับคู่เท่านั้น)', () => {
    const res = run([cs({ date: '2026-11-28' }), cs({ date: '2026-11-25', amount: 10 })], [erp([hand(10)], { service_date: '2026-11-26' })]);
    assert.equal(res.items.length, 1); assert.equal(res.items[0].status, 'match'); assert.equal(res.items[0].date, '2026-11-25');
  });
  await check('เรื่องที่แจ้งไปแล้วผูกกับรายการด้วยเลขบรรทัด · ป้ายสถานะ + ค้างอยู่ที่ใคร (สรุปรายคน)', () => {
    const a = cs({ id: 'X1', amount: 100 }); const b = cs({ id: 'X2', hn: 'HN2', amount: 30 });
    const rows = [erp([hand(80)], { id: 'SC1' }), erp([hand(30)], { id: 'SC2', customer_hn: 'HN2' }), erp([hand(5)], { id: 'SC3', customer_hn: 'HN3' })];
    const reports = [{ id: 'R1', kind: 'erp_wrong', status: 'ส่งแล้ว', cs_ids: ['cs:service:X1'], erp_ids: [] }];
    const res = run([a, b], rows, '2026-10-26', '2026-11-25', reports);
    const mis = res.items.find(i => i.status === 'mismatch');
    assert.equal(C.findReport(mis, reports).id, 'R1');
    assert.equal(C.reportLabel(C.findReport(mis, reports)).who, 'หน้าร้าน');
    const p = res.summary.find(s => s.staffKey === 'u:U1');
    assert.equal(p.mismatch, 1); assert.equal(p.erp_only, 1); assert.equal(p.waitFront, 1); assert.equal(p.notReported, 1);
    assert.equal(p.csTotal, 130); assert.equal(p.erpTotal, 115); assert.equal(p.diff, -15);
    assert.equal(C.reportLabel({ kind: 'me_wrong', status: 'ผู้ตรวจรับเรื่อง' }).text, 'ผู้ตรวจรับเรื่อง');
    assert.equal(C.reportLabel({ kind: 'erp_wrong', status: 'หน้าร้านแก้แล้ว' }).tone, 'ok');
  });
  await check('รหัสรายการ (key) คงที่ไม่ขึ้นกับลำดับข้อมูล', () => {
    const l1 = cs({ id: 'K1', amount: 100 }), r1 = erp([hand(80)], { id: 'SCK' });
    const k1 = run([l1], [r1]).items[0].key, k2 = run([l1], [r1]).items[0].key;
    assert.equal(k1, k2); assert.equal(k1, 'cs:service:K1,erp:SCK:0:hand');
  });

  // ── หน้าเว็บ ──
  function page(dbResult, extra = {}) {
    const els = new Map(), toasts = [], modals = [], navs = [];
    const el = (id) => { if (!els.has(id)) els.set(id, { id, innerHTML: '', value: '', disabled: false }); return els.get(id); };
    const ctx = vm.createContext({ console, Date, Map, Set, Math, JSON, Promise, Array, Object, String, Number,
      document: { getElementById: (id) => (id === 'cmp-body' || id === 'cmp-branch-box' || id === 'cmp-note' || id === 'cmp-send') ? el(id) : null, querySelector: () => null },
      lucide: { createIcons() {} }, Toast: { show: (...x) => toasts.push(x) }, openModal: (h) => modals.push(h), closeModalDirect() {},
      navigate: (r) => navs.push(r), confirm: () => true, prompt: () => 'โอเค',
      todayISO: () => '2026-11-14', formatCurrency: (n) => String(n), formatDateTime: (x) => String(x),
      DB: { stockErrorText: (e) => e.message, erpCompareDataSupabase: async () => dbResult, calls: [],
        async erpCompareReportSupabase(p) { this.calls.push(['report', p]); return { ok: true }; },
        async erpCompareMeWrongSupabase(p) { this.calls.push(['me', p]); return 'id'; },
        async fixMyFeeSupabase(p) { this.calls.push(['fix', p]); return { state: 'รอยืนยัน' }; },
        async requestBillEditSupabase(b, r) { this.calls.push(['edit', b, r]); return true; },
        async erpCompareCancelSupabase(id) { this.calls.push(['cancel', id]); return { ok: true }; } }, ...extra });
    ctx.window = ctx;
    vm.runInContext(fs.readFileSync(path.join(repo, 'js/erp-compare.js'), 'utf8'), ctx);
    vm.runInContext(fs.readFileSync(path.join(repo, 'js/modules/erp-compare-page.js'), 'utf8'), ctx);
    const container = { innerHTML: '' };
    return { ctx, el, container, toasts, modals, navs, render: async () => { vm.runInContext('renderErpCompare', ctx)(container); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); } };
  }
  const sample = (scope) => ({ scope, from: '2026-10-26', to: '2026-11-25', erp_new_fields: true, erp_last_pull: '2026-11-14T05:00:00Z', me: { id: 'U1', role: scope === 'all' ? 'Audit' : 'Frontdesk' },
    users, reports: [],
    cs_lines: [cs({ id: 'P1', amount: 100, fee_kind: 'ค่าคอม' }), cs({ id: 'P2', hn: 'HN7', amount: 50, fee_kind: 'ค่าคอม' }), cs({ id: 'P3', hn: 'HN9', amount: 45 })],
    erp_rows: [erp([comm(80, { program: 'Botox' })], { id: 'SCP' }), erp([comm(30, { name: 'มายด์ สวยงาม', emp_code: 'EMP2' })], { id: 'SCQ', customer_hn: 'HN8' })] });

  await check('หน้าเว็บ: ยังไม่รันไฟล์ 33 → "ยังไม่เปิดใช้" ไม่ขึ้น error', async () => {
    const p = page(null); await p.render();
    assert.match(p.el('cmp-body').innerHTML, /ยังไม่เปิดใช้/);
  });
  await check('หน้าเว็บ พนักงาน: 3 ช่องสรุป + ปุ่ม 2 ทางเท่ากัน · แจ้ง "ERP ผิด" ส่ง payload ครบ', async () => {
    const p = page(sample('own')); await p.render();
    const h = p.el('cmp-body').innerHTML;
    assert.match(h, /ยอดไม่ตรง/); assert.match(h, /ERP ผิด แจ้งหน้าร้านแก้/); assert.match(h, /ฉันส่งผิดเอง/);
    // (คุณออม 20/12) ดูได้ทีละกล่อง — กดกล่อง "มีฝั่งเดียว" แล้วจึงเห็นปุ่มของกลุ่มนั้น · ปุ่มฝั่ง ERP อยู่ซ้ายเสมอ
    assert.doesNotMatch(h, /แจ้งหน้าร้านให้ลง/);
    vm.runInContext("cmpPickBox('one')", p.ctx);
    const h1 = p.el('cmp-body').innerHTML;
    assert.match(h1, /แจ้งหน้าร้านให้ลง/); assert.doesNotMatch(h1, /ERP ผิด แจ้งหน้าร้านแก้/);
    assert.doesNotMatch(h1, /cmp-btn2"><button class="btn btn-ghost"/);
    vm.runInContext("cmpPickBox('mis')", p.ctx);
    const idx = vm.runInContext("cmpState.items.findIndex(i => i.status === 'mismatch')", p.ctx);
    vm.runInContext(`cmpOpenReport(${idx}, 'erp_wrong')`, p.ctx);
    assert.equal(p.modals.length, 1);
    p.el('cmp-note').value = 'ยอดตั้งต้นผิด';
    await vm.runInContext(`cmpSendReport(${idx}, 'erp_wrong')`, p.ctx);
    const [kind, pl] = p.ctx.DB.calls[0];
    assert.equal(kind, 'report'); assert.equal(pl.erp_sc_id, 'SCP'); assert.equal(pl.cs_amount, 100); assert.equal(pl.erp_amount, 80);
    assert.equal(pl.staff_user_id, 'U1'); assert.equal(pl.fee_kind, 'ค่าคอม'); assert.equal(pl.note, 'ยอดตั้งต้นผิด');
    assert.equal(vm.runInContext("cmpState.items.filter(i => i.fee_kind !== 'ค่าคอม').length", p.ctx), 0);   // ค่ามือไม่ปนในแท็บค่าคอม
  });
  await check('หน้าเว็บ พนักงาน: "ฉันส่งผิดเอง" แก้ยอดที่แถวเดิม · ต้องใส่ยอดใหม่และเหตุผล · คำนวณจาก %', async () => {
    const d = sample('own'); d.cs_lines[0] = { ...d.cs_lines[0], src: 'sale', base: 2000, pct: 5 };
    const p = page(d); await p.render();
    const idx = vm.runInContext("cmpState.items.findIndex(i => i.status === 'mismatch')", p.ctx);
    vm.runInContext(`cmpFixOpen(${idx})`, p.ctx);
    assert.match(p.el('cmp-body').innerHTML, /แก้ยอดที่ฉันส่ง/); assert.equal(p.modals.length, 0);
    await vm.runInContext(`cmpFixSend(${idx})`, p.ctx); assert.equal(p.ctx.DB.calls.length, 0);      // ยอดเท่าเดิม
    vm.runInContext("cmpFixSet(0,'pct','4')", p.ctx);
    assert.equal(vm.runInContext('cmpState.fix.rows[0].amount', p.ctx), '80');
    await vm.runInContext(`cmpFixSend(${idx})`, p.ctx); assert.equal(p.ctx.DB.calls.length, 0);      // ยังไม่ใส่เหตุผล
    vm.runInContext("cmpState.fix.note='ใช้ % ผิด'", p.ctx);
    await vm.runInContext(`cmpFixSend(${idx})`, p.ctx);
    const [kind, pl] = p.ctx.DB.calls[0];
    assert.equal(kind, 'fix'); assert.equal(pl.fixes.length, 1); assert.equal(pl.fixes[0].amount, '80'); assert.equal(pl.note, 'ใช้ % ผิด');
  });
  await check('ป้ายรอยืนยัน · แจ้งใหม่ใช้เรื่องล่าสุด', () => {
    assert.equal(C.reportLabel({ kind: 'me_wrong', status: 'ส่งแล้ว', confirm_state: 'รอยืนยัน' }).who, 'ผู้ตรวจ');
    assert.match(C.reportLabel({ kind: 'me_wrong', status: 'ส่งแล้ว', confirm_state: 'รอหน้าร้านแก้', front: { still_wrong: true } }).text, /ยังไม่ตรง/);
    const it = { key: 'k', cs: [{ id: 'a' }], erp: [] };
    assert.equal(C.findReport(it, [{ id: 1, status: 'ส่งแล้ว', cs_ids: ['a'], created_at: '2026-12-26' }, { id: 2, status: 'ส่งแล้ว', cs_ids: ['a'], created_at: '2026-12-25' }]).id, 1);
  });
  await check('หน้าเว็บ ผู้ตรวจ: สรุปรายคน กดชื่อกางรายการ · มีเรื่องแล้วขึ้นสถานะ + ปุ่มยกเลิก', async () => {
    const d = sample('all');
    d.reports = [{ id: 'R9', kind: 'erp_wrong', status: 'ส่งแล้ว', cs_ids: ['cs:service:P1'], erp_ids: ['erp:SCP:0:hand'], match_key: 'x' }];
    const p = page(d); await p.render();
    let h = p.el('cmp-body').innerHTML;
    assert.match(h, /พนักงานยังไม่ส่ง/); assert.match(h, /ฝน/); assert.match(h, /มายด์/); assert.match(h, /หน้าร้าน 1/);
    const i = vm.runInContext("cmpState.people.findIndex(p => p.staffKey === 'u:U1')", p.ctx);
    vm.runInContext(`cmpToggle(${i})`, p.ctx);
    h = p.el('cmp-body').innerHTML;
    assert.match(h, /ส่งแล้ว รอหน้าร้านแก้/); assert.match(h, /ยกเลิกเรื่องนี้/); assert.match(h, /cmp-billno">RC-1/);
    await vm.runInContext("cmpCancel('R9')", p.ctx);
    assert.deepEqual(p.ctx.DB.calls[0], ['cancel', 'R9']);
  });

  // (คุณออม 14/11 รอบ 2) รายการ C&S ที่ตีกลับ/ยกเลิก ไม่นับในการเทียบ (ฐานข้อมูลตัดแล้ว หน้าเว็บกันอีกชั้น) · ความคลาดเคลื่อนยังเป็น 0.01
  await check('ตีกลับ/ยกเลิก ไม่นับ · รอตรวจ/อนุมัติแล้ว นับ · ต่าง 0.01 = ตรง', () => {
    const lines = C.explodeCs([cs({ status: 'ตีกลับ' }), cs({ status: 'ยกเลิก ' }), cs({ status: 'รอตรวจสอบ' }), cs({ status: 'อนุมัติแล้ว' }), cs({})]);
    assert.equal(lines.length, 3);
    const r = run([cs({ amount: 100.01 })], [erp([hand(100)])]);
    assert.equal(r.items.filter(x => x.status === 'match').length, 1);
  });

  // (คุณออม 25/12) น่าจะส่งซ้ำ
  await check('น่าจะส่งซ้ำ: ขึ้นเฉพาะบรรทัดที่เกิน ERP', () => {
    const L = (id, o) => ({ src: 'sale', id, date: '2026-12-11', branch: 'พิษณุโลก', hn: 'HN2790', customer_name: 'ลูกค้า ก', staff_user_id: 'U1', fee_kind: 'ค่าคอม', amount: 75, program: 'Filler 3 จุด', base: 5000, ...o });
    const E = (id, o) => ({ side: 'erp', id, date: '2026-12-11', branch: 'พิษณุโลก', hn: 'HN2790', customer_name: 'ลูกค้า ก', staff_user_id: 'U1', staffKey: 'u:U1', fee_kind: 'ค่าคอม', amount: 75, program: 'Filler 3 จุด', ...o });
    const go = (cs, er) => C.compare(C.explodeCs(cs), er).filter(x => x.dup).map(x => x.dup);
    assert.deepEqual(go([L('a'), L('b')], [E('e1')]), ['erp']);
    assert.deepEqual(go([L('a'), L('b')], [E('e1'), E('e2')]), []);                       // ERP มีครบสองรายการ
    assert.deepEqual(go([L('a'), L('b')], []), ['cs']);                                    // เตือนบรรทัดเดียว ไม่เตือนทั้งคู่
    assert.deepEqual(go([L('a'), L('b', { hn: 'HN9', customer_name: 'คนอื่น ข' })], [E('e1')]), []);
    assert.deepEqual(go([L('a'), L('b', { program: 'Botox' })], [E('e1')]), []);
    assert.deepEqual(go([L('a'), L('b', { date: '2026-12-12' })], [E('e1')]), []);
    assert.deepEqual(go([L('a'), L('b', { staff_user_id: 'U2' })], [E('e1')]), []);
    assert.deepEqual(go([L('a'), L('b', { amount: 80 })], [E('e1')]), []);
    assert.deepEqual(go([L('a', { hn: '-' }), L('b', { hn: '-', customer_name: 'คนอื่น ข' })], []), []);  // ไม่มี HN ใช้ชื่อแทน
  });

  // (คุณออม 25/12) ค่าคอมเท่ากันแต่ยอดคิดคอมไม่ตรง = ไม่ตรง · มัดจำไม่มียอดคิดคอมใน ERP ไม่เอามาเทียบ
  await check('ยอดคิดคอมต้องตรงด้วย', () => {
    const go = (base, cm, row) => {
      const c = C.explodeCs([{ src: 'sale', id: 'a', date: '2026-12-11', branch: 'พิษณุโลก', hn: 'HN1', customer_name: 'ก', staff_user_id: 'U1', fee_kind: 'ค่าคอม', amount: 75, program: 'Filler', base }]);
      const e = C.explodeErp([{ id: 'S1', service_date: '2026-12-11', branch: 'พิษณุโลก', customer_hn: 'HN1', customer_name: 'ก', base_amount: row, staff_commissions: [{ emp_code: '9', name: 'x', program: 'Filler', commission_amount: 75, ...cm }] }], [{ id: 'U1', name: 'x', erp_emp_code: '9' }]);
      return { it: C.compare(c, e)[0], e: e[0] };
    };
    assert.equal(go(5000, { source: 'receipt', commission_base: 5000 }, 5000).it.status, 'match');
    assert.equal(go(5000.4, { source: 'receipt', commission_base: 5000 }, 5000).it.status, 'match');
    const x = go(5000, { source: 'receipt', commission_base: 7500 }, 7500).it;
    assert.equal(x.status, 'mismatch'); assert.equal(x.baseDiff, 2500);
    const d = go(5000, { source: 'deposit' }, 21112);
    assert.equal(d.it.status, 'match'); assert.equal(d.e.base, null); assert.equal(d.e.paid, null);
    assert.equal(go(5000, { source: 'receipt' }, 7999).it.status, 'match');               // ERP ไม่ได้เก็บยอดคิดคอม
    assert.equal(go(5000, { source: 'crm_receipt', rate: 0.015 }, 7999).it.status, 'match');
  });

  for (const r of results) console.log(r.status, r.name, r.detail ? '\n   ' + r.detail : '');
  const f = results.filter(r => r.status === 'FAIL').length;
  console.log(`\n${results.length - f} PASS / ${f} FAIL`);
  process.exitCode = f ? 1 : 0;
})();
