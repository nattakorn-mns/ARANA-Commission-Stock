// แก้ใบ OPD เดิม: ของเดิมต้องขึ้นครบ ไม่ทับช่องทางเดิม ไม่เบิ้ล (26/12)
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const els = new Map(), el = id => { if (!els.has(id)) els.set(id, { id, value: '', innerHTML: '', textContent: '', style: {}, disabled: false, closest: () => null, focus() {}, append() {}, after() {}, remove() {}, insertBefore() {}, insertAdjacentHTML(_, h) { this.extra = h; this.value = ''; }, classList: { add() {}, remove() {}, toggle() {} } }); return els.get(id); };
const sent = [], ctx = vm.createContext({ console, Date, Map, Set, Math, window: {}, lucide: { createIcons() {} }, navigate() {}, closeModalDirect() {}, openModal() {},
  document: { getElementById: el, querySelector: () => el('q'), querySelectorAll: () => [], addEventListener() {}, createElement: () => el('c'), head: { appendChild() {} } },
  Toast: { show: (...x) => sent.push(['toast', x[0]]) }, currentUser: { id: 'me' }, currentBranch: 'แม่สอด', formatCurrency: String, formatDate: x => x, todayISO: () => '2026-12-26', setTimeout() {}, clearTimeout() {}, roundCommission: (b, p) => Math.round(b * p) / 100 });
const run = s => vm.runInContext(s, ctx);
run(fs.readFileSync(path.join(__dirname, '../js/modules/opd.js'), 'utf8'));
ctx.DB = { stockErrorText: e => e.message, submitBillEditSupabase: async (id, p, r) => { sent.push(['edit', id, p, r]); }, getBillDetailSupabase: async () => ({
  bill: { id: 'B', hn: 'HN1', customer_name: 'ลูกค้า ก', bill_date: '2026-12-26', created_by: 'me' }, images: [{}],
  services: [{ program_code: 'P1', program_name: 'Facial', price: 1500, commission: 100, created_by: 'me' }, { program_code: 'P9', program_name: 'ของเพื่อน', price: 1, commission: 9, created_by: 'other' }],
  sales: [{ sale_type: 'UPSELL', old_program_name: 'โปรเก่า', old_price: 1000, new_program_name: 'โปรใหม่', new_price: 3000, pay_type: 'จ่ายเต็ม', amount_paid: 2000, commission_base: 2000, commission_pct: 1, commission_amt: 20, created_by: 'me' }],
  supplies: [{ product_code: 'S1', product_name: 'มาสก์', qty: 1, unit: 'แผ่น', program_code: 'P1', created_by: 'me' }] }) };
(async () => {
  run('opdProgramsCache=[{code:"P1",name:"Facial",price:1500},{code:"P2",name:"โปรเก่า",price:1000},{code:"P3",name:"โปรใหม่",price:3000}];opdProductsCache=[{code:"S1",name:"มาสก์",unit:"แผ่น"}]');
  await run("opdEditBill('B')"); run('opdState=window._editingOpdState;opdApplyEditMode()');
  assert.match(el('services-list').innerHTML, /Facial/); assert.equal(el('services-count').textContent, 1);
  assert.match(el('sales-list').innerHTML, /โปรใหม่/); assert.equal(el('sales-count').textContent, 1);
  assert.equal(run('opdState.sales[0].newProgram'), 'P3'); assert.equal(run('opdState.sales[0].oldProgram'), 'P2');
  el('opd-hn').value = 'HN1'; el('opd-customer').value = 'ลูกค้า ก'; el('opd-date').value = '2026-12-26';
  run('opdState.editMode.snapshot=opdEditSnapshot("HN1","ลูกค้า ก","2026-12-26")');
  await run('opdSubmit()'); assert.match(sent.at(-1)[1], /ยังไม่ได้แก้ไข/);
  run('opdState.services[0].commission=150'); await run('opdSubmit()'); el('opd-edit-reason').value = 'ใส่ค่ามือผิด'; await run('opdSendEdit()');
  const p = sent.find(x => x[0] === 'edit')[2];
  assert.equal(p.services.length, 1); assert.equal(p.services[0].commission, 150); assert.equal(p.sales.length, 1); assert.equal(p.sales[0].new_program_code, 'P3'); assert.equal(p.sales[0].old_program, 'โปรเก่า');
  assert.equal(p.customer_source, ''); assert.equal(p.edit_commission, true); assert.equal(p.edit_supplies, false);
  console.log('PASS แก้ใบเดิม');
})().catch(e => { console.log('FAIL ' + e.message); process.exit(1); });
