// ออม 26/12: ทุกรายการขายต้องบอกโปรที่จองมา + Beauty Consult ตรวจมัดจำออนไลน์ก่อนส่ง
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const repo = path.resolve(process.argv[2] || '.');
let pass = 0, fail = 0;
function env(pos, check) {
  const els = new Map(), calls = [], notices = [], notes = [], asked = [];
  const el = id => { if (!els.has(id)) els.set(id, { value: '', innerHTML: '', textContent: '', style: {}, disabled: false, focus() {}, append() {}, after() {}, classList: { add() {}, remove() {}, toggle() {} } }); return els.get(id); };
  const win = { confirm: m => { asked.push('c:' + m); return win.yes; }, prompt: m => { asked.push('p:' + m); return win.why; }, yes: false, why: null };
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, Date, Map, Set, Math, window: win, lucide: { createIcons() {} },
    document: { getElementById: el, querySelector: () => el('q'), querySelectorAll: () => [], addEventListener() {}, createElement: () => el('c'), head: { appendChild() {} } },
    Toast: { show: (...x) => notices.push(x) }, currentUser: { id: 'me', position: pos }, currentBranch: 'แม่สอด', formatCurrency: n => String(n), formatDate: x => x,
    todayISO: () => '2026-12-26', setTimeout() {}, clearTimeout() {}, roundCommission: (b, p) => Math.round(b * p) / 100 });
  const run = s => vm.runInContext(s, ctx);
  run(fs.readFileSync(path.join(repo, 'js/modules/opd.js'), 'utf8'));
  ctx.DB = { stockErrorText: e => e.message, createOpdBillSupabase: async p => { calls.push(p); return 'BILL1'; },
    onlineDepositCheckSupabase: async () => { if (check === 'boom') throw new Error('x'); return check; }, depositCheckNoteSupabase: async (...a) => notes.push(a) };
  run('opdReset=()=>{};opdProgramsCache=[{code:"P3",name:"โปร 3999",price:3999}]');
  el('opd-hn').value = 'HN1'; el('opd-customer').value = 'ก'; el('opd-date').value = '2026-12-26';
  return { ctx, run, el, calls, notices, notes, asked, win };
}
async function t(name, fn) { try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n  ' + e.message); } }
const sale = "opdAddSale('crosssell');opdSaleNewProgram(opdState.sales[0].id,'P3');opdState.photos=[{data:'x',name:'a.jpg'}];(s=>{if(!Number(s.amountPaid)){s.amountPaid=3999;opdCalcSale(s);}})(opdState.sales[0]);";
const none = { deposits: [], bookings: [] }, dep = { deposits: [{ program: 'pico', amount: 1000, remaining: 1812 }], bookings: [] };
(async () => {
  await t('การ์ดขายเพิ่มมีช่องโปรแกรมที่ลูกค้าจองมา ไม่มีตัวเลือกอัพต่อจากเพื่อน', async () => {
    const e = env('ทรีทเม้นท์', none); e.run(sale);
    const h = e.run('opdBuildSaleCard(opdState.sales[0])'); assert.ok(h.includes('โปรแกรมที่ลูกค้าจองมา')); assert.ok(h.includes('ราคาโปรที่จองมา'));
  });
  await t('ไม่เลือกโปรที่จองมา → ไม่บันทึก · เลือก Walk-in → บันทึก ฐานค่าคอมไม่ลด', async () => {
    const e = env('ทรีทเม้นท์', none); e.el('opd-source').value = 'Walk in'; e.run(sale);
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 0);
    e.run("opdUpsellOldSelect(opdState.sales[0].id,'walkin')"); await e.run('opdSubmit()'); assert.equal(e.calls.length, 1, JSON.stringify(e.notices));
  });
  await t('ขายเพิ่มเลือกโปรที่จองมา: ส่งชื่อ+ราคาที่จอง ฐานค่าคอมเท่ายอดจ่ายเต็ม', async () => {
    const e = env('ทรีทเม้นท์', none); e.el('opd-source').value = 'ปิดจากแอดมิน'; e.run(sale + "opdUpsellOldSelect(opdState.sales[0].id,'P3')");
    await e.run('opdSubmit()'); const s = e.calls[0].sales[0];
    assert.equal(s.old_program, 'โปร 3999'); assert.equal(s.old_price, 3999); assert.equal(s.commission_base, 3999);
  });
  for (const src of ['แนะนำไว้ (หน้าร้าน)', 'จ่ายเพิ่ม - แนะนำไว้ (หน้าร้าน)']) await t(src + ': Walk-in ไม่ได้ · เลือกโปร/พิมพ์เองได้', async () => {
    const e = env('ทรีทเม้นท์', none); e.el('opd-source').value = src; e.run(sale);
    assert.ok(!e.run('opdBuildSaleCard(opdState.sales[0])').includes('Walk-in (ไม่มี'));
    e.run("opdUpsellOldSelect(opdState.sales[0].id,'walkin')"); await e.run('opdSubmit()'); assert.equal(e.calls.length, 0); assert.match(e.notices.at(-1)[0], /แนะนำไว้/);
    e.win.yes = true; e.run("opdUpsellOldSelect(opdState.sales[0].id,'P3')"); await e.run('opdSubmit()'); assert.equal(e.calls.length, 1, JSON.stringify(e.notices));
  });
  await t('เปลี่ยนช่องทางเป็นแนะนำไว้หลังเลือก Walk-in: ล้างช่องให้เลือกใหม่', async () => {
    const e = env('ทรีทเม้นท์', none); e.el('opd-source').value = 'Walk in'; e.run(sale + "opdUpsellOldSelect(opdState.sales[0].id,'walkin')");
    e.el('opd-source').value = 'แนะนำไว้ (หน้าร้าน)'; e.run('opdSourceChanged()'); assert.equal(e.run('opdState.sales[0].oldProgram'), '');
  });
  await t('ไม่ใช่ Beauty Consult → ไม่ถามเรื่องมัดจำ', async () => {
    const e = env('ทรีทเม้นท์', dep); e.el('opd-source').value = 'Walk in'; e.run(sale + "opdUpsellOldSelect(opdState.sales[0].id,'walkin')");
    await e.run('opdSubmit()'); assert.equal(e.asked.length, 0); assert.equal(e.calls.length, 1);
  });
  await t('BC เลือกจ่ายเพิ่ม (ปิดทางแชท) แต่ไม่พบมัดจำ: ไม่ใส่เหตุผล = ไม่บันทึก · ใส่ = บันทึก + เก็บเหตุผล', async () => {
    const e = env('Beauty Consult', none); e.el('opd-source').value = 'จ่ายเพิ่ม (ปิดทางแชท)'; e.run(sale + "opdUpsellOldSelect(opdState.sales[0].id,'walkin')");
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 0);
    e.win.why = 'ลูกค้าโอนเข้าบัญชีร้าน'; await e.run('opdSubmit()'); assert.equal(e.calls.length, 1);
    assert.deepEqual(e.notes[0], ['BILL1', 'no_deposit', 'ลูกค้าโอนเข้าบัญชีร้าน']);
  });
  await t('BC มีมัดจำออนไลน์แต่ส่งช่องทางอื่น: ตอบใช่ = เปลี่ยนช่องทาง ยังไม่บันทึก · ตอบไม่ใช่ + เหตุผล = บันทึก', async () => {
    const e = env('Beauty Consult', dep); e.el('opd-source').value = 'แนะนำไว้ (หน้าร้าน)'; e.run(sale + "opdUpsellOldSelect(opdState.sales[0].id,'P3')");
    e.win.yes = true; await e.run('opdSubmit()'); assert.equal(e.calls.length, 0); assert.ok(e.el('opd-source').innerHTML.includes('จ่ายเพิ่ม (ปิดทางแชท)'));
    e.win.yes = false; e.win.why = 'ซื้อของอีกอย่าง'; e.el('opd-source').value = 'แนะนำไว้ (หน้าร้าน)'; await e.run('opdSubmit()');
    assert.equal(e.calls.length, 1); assert.equal(e.notes[0][1], 'other_channel');
  });
  await t('BC มีมัดจำ + เลือกจ่ายเพิ่ม (ปิดทางแชท) → ผ่าน ไม่ถาม · ระบบตรวจล่ม → ยังบันทึกได้', async () => {
    const e = env('Beauty Consult', dep); e.el('opd-source').value = 'จ่ายเพิ่ม (ปิดทางแชท)'; e.run(sale + "opdUpsellOldSelect(opdState.sales[0].id,'walkin')");
    await e.run('opdSubmit()'); assert.equal(e.asked.length, 0); assert.equal(e.calls.length, 1); assert.equal(e.notes.length, 0);
    const f = env('Beauty Consult', 'boom'); f.el('opd-source').value = 'Walk in'; f.run(sale + "opdUpsellOldSelect(opdState.sales[0].id,'walkin')");
    await f.run('opdSubmit()'); assert.equal(f.calls.length, 1);
  });
  console.log(`\n${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0);
})();
