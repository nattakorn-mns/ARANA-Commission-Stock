// ฟอร์ม OPD: พ่วงเคส อัพต่อกัน / ย้อนหลังต้องมีสาเหตุ / ไม่มีของเบิก / รูปของตัวเอง (คุณออม 22/12) — ไม่แตะฐานข้อมูลจริง
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const repo = path.resolve(process.argv[2] || '.');
let pass = 0, fail = 0;
function env() {
  const els = new Map(), calls = [], notices = [];
  const el = id => { if (!els.has(id)) els.set(id, { value: '', innerHTML: '', textContent: '', style: {}, disabled: false, focus() {}, append() {}, after() {}, classList: { add() {}, remove() {}, toggle() {} } }); return els.get(id); };
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, Date, Map, Set, Math, window: {}, lucide: { createIcons() {} },
    document: { getElementById: el, querySelector: () => el('q'), querySelectorAll: () => [], addEventListener() {}, createElement: () => el('c'), head: { appendChild() {} } },
    Toast: { show: (...x) => notices.push(x) }, currentUser: { id: 'me' }, currentBranch: 'แม่สอด', formatCurrency: n => String(n), formatDate: x => x,
    todayISO: () => '2026-12-22', setTimeout() {}, clearTimeout() {}, roundCommission: (b, p) => Math.round(b * p) / 100 });
  const run = s => vm.runInContext(s, ctx);
  run(fs.readFileSync(path.join(repo, 'js/modules/opd.js'), 'utf8'));
  ctx.calls = calls;
  ctx.DB = { stockErrorText: e => e.message, getBillDetailSupabase: async () => ctx.detail, createOpdBillSupabase: async p => calls.push(p), appendOpdBillSupabase: async (id, p) => calls.push(p) };
  run('opdReset=()=>{};opdProgramsCache=[{code:"P3",name:"โปร 3999",price:3999},{code:"P5",name:"โปร 5999",price:5999}]');
  ctx.detail = { bill: { id: 'B', hn: 'HN1', customer_name: 'ลูกค้า ก', bill_date: '2026-12-22', branch_name: 'แม่สอด' }, services: [], supplies: [],
    sales: [{ id: 'S1', sale_type: 'UPSELL', old_program_name: 'โปร 1999', old_price: 1999, new_program_name: 'โปร 3999', new_program_code: 'P3', new_price: 3999, amount_paid: 3999, created_at: '1', created_by_name: 'ใจ' }] };
  return { ctx, run, el, calls, notices };
}
const second = { id: 'S2', sale_type: 'UPSELL', old_program_name: 'โปร 3999', old_program_code: 'P3', old_price: 3999, new_program_name: 'โปร 5999', new_program_code: 'P5', new_price: 5999, amount_paid: 5999, created_at: '2', created_by_name: 'ฟ้า' };
async function t(name, fn) { try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n  ' + e.message); } }
async function shared(e) { e.run('opdState.isShared=true'); await e.run("opdSelectSharedBill('B')"); }
const photo = "opdState.photos=[{data:'x',name:'OPD_ฟ้า.jpg'}]";
(async () => {
  await t('อัพต่อ 3,999 เป็น 5,999: ตั้งให้เอง ฐานค่าคอม 2,000 และส่งชื่อ+รหัสโปรแกรมเดิม', async () => {
    const e = env(); await shared(e);
    e.run("opdAddSale('upsell');opdSaleNewProgram(opdState.sales[0].id,'P5');" + photo);
    assert.equal(e.run('opdState.sales[0].commissionBase'), 2000);
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 1, JSON.stringify(e.notices));
    const s = e.calls[0].sales[0]; assert.equal(s.old_program, 'โปร 3999'); assert.equal(s.old_program_code, 'P3'); assert.equal(s.old_price, 3999); assert.equal(s.new_price, 5999);
  });
  await t('ขั้นที่มีคนอัพต่อแล้ว เลือกซ้ำไม่ได้ เหลือแค่ยอดล่าสุด', async () => {
    const e = env(); e.ctx.detail.sales.push(second); await shared(e);
    assert.deepEqual([...e.run('opdChainOpen().map(x=>x.price)')], [5999]);
  });
  await t('ระหว่างกรอกมีคนอัพตัดหน้า → ไม่บันทึก', async () => {
    const e = env(); await shared(e);
    e.run("opdAddSale('upsell');opdSaleNewProgram(opdState.sales[0].id,'P5');" + photo);
    e.ctx.detail.sales.push(second); await e.run('opdSubmit()'); assert.equal(e.calls.length, 0);
    assert.equal(e.run('opdState.sales[0].oldPrice'), 0);
  });
  await t('2 แถวอัพต่อจากยอดเดียวกัน → ไม่บันทึก', async () => {
    const e = env(); await shared(e);
    e.run("opdAddSale('upsell');opdSaleNewProgram(opdState.sales[0].id,'P5');opdState.sales.push({...opdState.sales[0],id:'x2'});" + photo);
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 0);
  });
  await t('ยกเลิกเคสที่พ่วง → ราคาเดิมไม่ค้าง', async () => {
    const e = env(); await shared(e); e.run("opdAddSale('upsell');opdCancelSharedBill()");
    assert.equal(e.run('opdState.sales[0].oldProgram'), ''); assert.equal(e.run('opdState.sales[0].oldPrice'), 0);
  });
  await t('พ่วงแล้วไม่ถ่ายรูปของตัวเอง → ไม่บันทึก', async () => {
    const e = env(); await shared(e); e.run("opdAddSale('upsell');opdSaleNewProgram(opdState.sales[0].id,'P5')");
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 0);
  });
  const fee = "opdState.services=[{id:'a',programCode:'P3',programName:'โปร 3999',price:3999,commission:50}];" + photo + ';';
  const own = (e, d) => { e.el('opd-hn').value = 'HN1'; e.el('opd-customer').value = 'ก'; e.el('opd-source').value = 'Walk in'; e.el('opd-date').value = d; };
  await t('มีค่ามือแต่ไม่ใส่ของเบิก (แถวว่างไม่นับ) → ไม่บันทึก · ติ๊กไม่มีของเบิก → บันทึกได้', async () => {
    const e = env(); own(e, '2026-12-22'); e.run(fee + "opdState.supplies=[{id:'s',programCode:'P3',productCode:'',qty:1}]");
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 0);
    e.run("opdSetNoSupply('P3',true)"); await e.run('opdSubmit()');
    assert.equal(e.calls.length, 1); assert.deepEqual([...e.calls[0].no_supply_programs], ['P3']); assert.equal(e.calls[0].supplies.length, 0);
  });
  await t('ย้อนหลังไม่มีสาเหตุ → ไม่บันทึก · มีสาเหตุ → ส่งสาเหตุไปด้วย', async () => {
    const e = env(); own(e, '2026-12-20'); e.run(fee + "opdSetNoSupply('P3',true)");
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 0);
    e.el('opd-late-reason').value = 'ลืมบันทึก'; await e.run('opdSubmit()'); assert.equal(e.calls[0].late_reason, 'ลืมบันทึก');
  });
  await t('พ่วงเคสของเมื่อวาน ก็ต้องใส่สาเหตุ', async () => {
    const e = env(); e.ctx.detail.bill.bill_date = '2026-12-21'; await shared(e); e.run("opdAddSale('upsell');opdSaleNewProgram(opdState.sales[0].id,'P5');" + photo);
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 0);
  });
  await t('ข้อความของเคสพ่วงไม่มีค่าคอมของเพื่อน และกันโค้ดแปลกปลอม', async () => {
    const e = env(); e.ctx.detail.sales[0].commission_amt = 777; e.ctx.detail.bill.customer_name = '<img src=x>'; await shared(e);
    const h = e.el('shared-info-text').innerHTML; assert.ok(!h.includes('777')); assert.ok(!h.includes('<img')); assert.ok(h.includes('3999'));
  });
  console.log(`\n${pass} PASS / ${fail} FAIL`); process.exitCode = fail ? 1 : 0;
})();
// รูป OPD: พนักงานเห็นแค่จำนวน ผู้ตรวจเห็นรูป · คลังรูปภาพของพนักงานไม่มี OPD (คุณออม 22/12)
{
  const kinds = (role, link) => {
    const el = { innerHTML: '' }, notes = [];
    const ctx = vm.createContext({ currentUser: { id: 'me', role }, currentBranch: 'แม่สอด', location: { search: '', pathname: '/' }, history: { replaceState() {} }, URLSearchParams,
      window: { _galleryLink: link || null }, document: { getElementById: () => null, querySelectorAll: () => [] }, Toast: { show: x => notes.push(x) }, lucide: { createIcons() {} } });
    vm.runInContext(fs.readFileSync(path.join(repo, 'js/modules/gallery.js'), 'utf8'), ctx);
    ctx.box = el; vm.runInContext('renderGallery(box)', ctx);
    return { opd: el.innerHTML.includes('value="opd"'), now: vm.runInContext('galFilter.kind', ctx), notes: notes.length };
  };
  assert.deepEqual(kinds('Frontdesk'), { opd: false, now: 'out', notes: 0 });
  assert.deepEqual(kinds('Frontdesk', { kind: 'opd' }), { opd: false, now: 'out', notes: 1 }); // เปิดจากลิงก์รูป OPD
  assert.deepEqual(kinds('Audit'), { opd: true, now: 'opd', notes: 0 });
  const open = role => {
    let html = '';
    const ctx = vm.createContext({ currentUser: { id: 'me', role }, window: {}, document: { getElementById: () => null, querySelectorAll: () => [], addEventListener() {} },
      openModal: h => { html = h; }, formatDate: x => x, formatCurrency: x => x, statusBadge: x => x, typeBadge: x => x, getUserName: x => x, lucide: { createIcons() {} }, setTimeout() {} });
    vm.runInContext(fs.readFileSync(path.join(repo, 'js/modules/history.js'), 'utf8'), ctx);
    vm.runInContext("histOpenBillModal({customerName:'ก'},[],[],[],[{data:'storage:opd/secret.jpg'}])", ctx);
    return html;
  };
  assert.ok(!open('Frontdesk').includes('secret.jpg') && open('Frontdesk').includes('ส่งรูปแล้ว 1 รูป'), 'พนักงานยังเห็นรูป OPD');
  assert.ok(open('Audit').includes('secret.jpg'), 'ผู้ตรวจต้องยังเห็นรูป');
  console.log('PASS รูป OPD ซ่อนจากพนักงาน ผู้ตรวจยังเห็น');
}
