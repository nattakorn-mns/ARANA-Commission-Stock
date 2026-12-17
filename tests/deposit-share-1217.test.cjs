// ปุ่มแชร์ยอดมัดจำ/นัดหมายเข้า LINE (คุณออม 17/12) — รันใน Node VM ไม่แตะฐานข้อมูลจริง ไม่ส่งข้อความจริง
// Run: node tests/deposit-share-1217.test.cjs .
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const repo = path.resolve(process.argv[2] || '.');
function env(fields, { shareBreaks, saveFails } = {}) {
  const saved = [], toasts = [], modals = [], els = new Map();
  const el = id => { if (!els.has(id)) els.set(id, { id, value: '', textContent: '', innerHTML: '', checked: false, disabled: false, style: {}, classList: { add() {}, remove() {}, toggle() {} }, focus() {}, closest: () => null }); return els.get(id); };
  Object.entries(fields).forEach(([k, v]) => { el(k).value = v; });
  const save = kind => async p => { if (saveFails) throw new Error('x'); saved.push({ kind, p }); };
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, document: { getElementById: el, querySelector: () => null, querySelectorAll: () => [] }, lucide: { createIcons() {} },
    Toast: { show: (...a) => toasts.push(a) }, DB: { createDepositSupabase: save('deposit'), createChatAppointmentSupabase: save('appt') }, Photos: { isMarker: () => false },
    openModal: h => { if (shareBreaks) throw new Error('modal'); modals.push(h); }, closeModalDirect() {}, getPage: () => ({}), todayISO: () => '2026-12-17', appSettings: {}, currentBranch: 'พิษณุโลก',
    currentUser: { id: 'u', role: 'OnlineSales', name: 'ทดสอบ ระบบ', nickname: 'ท' }, setTimeout, navigator: {}, window: {} });
  const run = s => vm.runInContext(s, ctx);
  ['js/notify-templates.js', 'js/modules/stock-share.js', 'js/modules/deposits.js'].forEach(f => run(fs.readFileSync(path.join(repo, f), 'utf8')));
  run("depositProgramsCache=[{code:'P1',name:'Botox 100U'}]; depositEvidence=[{id:1,name:'a',data:'b'}]; renderDeposits=function(){ document.getElementById('dep-customer').value=''; };");
  return { run, el, saved, toasts, modals };
}
const F = { 'dep-date': '2026-12-17', 'dep-branch': 'แม่สอด', 'dep-customer': 'ลูกค้า ตัวอย่าง', 'dep-phone': '0812345678', 'dep-channel': 'LINE', 'dep-program': 'P1', 'dep-package-price': '2812',
  'dep-amount': '1000', 'dep-payment-method': 'กสิกร 111-2-33333-4 (บริษัท)', 'dep-commission-pct': '3', 'dep-commission-amount': '30.00', 'dep-appointment-date': '2026-12-20', 'dep-note': '' };
(async () => {
  let n = 0; const ok = m => { n++; console.log('PASS', m); };
  let e = env(F); await e.run('depSubmit()');
  const t = e.el('stock-share-preview').textContent;
  assert.equal(t, 'สรุปมัดจำทางแชท\nวันที่ 17/12/2569 สาขาแม่สอด\nลูกค้า: ลูกค้า ตัวอย่าง\nโปรแกรม: Botox 100U\nราคาเต็ม: 2,812 บาท\nยอดมัดจำ: 1,000 บาท\nช่องทาง: LINE\nวันนัด: 20/12/2569\nค่าคอม: 30 บาท (3%)\nผู้ปิดยอด: ทดสอบ (ท)');
  assert.equal(e.saved.length, 1); assert.ok(!/0812345678|111-2-33333-4/.test(t)); ok('มัดจำ: บันทึกแล้วขึ้นข้อความแชร์ ไม่มีเบอร์โทร/เลขบัญชี');
  e = env(F); e.run("depKind='appt'"); await e.run('depSubmit()');
  const a = e.el('stock-share-preview').textContent;
  assert.match(a, /^สรุปนัดหมายไม่วางมัดจำ/); assert.ok(!/ยอดมัดจำ|ค่าคอม/.test(a)); assert.equal(e.saved[0].kind, 'appt'); ok('นัดหมายไม่วางมัดจำ: ไม่มีบรรทัดยอดมัดจำ/ค่าคอม');
  e = env(F, { saveFails: true }); await e.run('depSubmit()'); assert.equal(e.modals.length, 0); ok('บันทึกไม่สำเร็จ = ไม่ขึ้นปุ่มแชร์');
  e = env(F, { shareBreaks: true }); await e.run('depSubmit()'); assert.equal(e.saved.length, 1); assert.ok(!e.toasts.some(x => /ไม่สำเร็จ/.test(x[0]))); ok('กล่องแชร์มีปัญหา = การบันทึกยังสำเร็จ ไม่ขึ้นว่าบันทึกไม่สำเร็จ');
  console.log(n + ' PASS / 0 FAIL');
})().catch(e => { console.error('FAIL', e); process.exit(1); });
