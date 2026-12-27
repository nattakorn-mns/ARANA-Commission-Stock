// ออม 27/12: ลูกค้ามีมัดจำ/จองไว้ แล้วมาจ่ายเพิ่ม — ระบบหาใบมัดจำ/นัดจาก ERP ให้กดเลือกบนการ์ดรายการขาย
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const repo = path.resolve(process.argv[2] || '.');
let pass = 0, fail = 0;
const ADMIN = { id: 'D1', kind: 'deposit', group: 'admin', channel: 'online', program: 'Hutox 100U ราคา ของแถม 5 รายการ -Oxygen masks', amount: 1000, full_price: 2699, received: '2026-12-25', closer: 'วนิดา', appt: '2026-12-26', used: true };
const CRM = { id: 'D2', kind: 'deposit', group: 'crm', channel: 'online', program: 'Filler 1cc', amount: 1000, full_price: 2700, received: '2026-12-15', closer: 'ยอดขวัญ', appt: null, used: false };
const STORE = { id: 'D3', kind: 'deposit', group: 'store', channel: 'store', program: 'nabota 100 ยู', amount: 1000, full_price: 6611, received: '2026-12-26', closer: null, appt: null, used: false };
const CHAT = { id: 'D4', kind: 'deposit', group: 'store', channel: 'online', program: 'บุฟเฟ่ต์ 2 จุด', amount: 1000, full_price: 9999, received: '2026-11-17', closer: 'พันธิภา', appt: null, used: false };
const CONSULT = { id: 'A1', kind: 'consult', group: 'admin', channel: 'online', program: 'ปรึกษาฟิลเลอร์ใต้ตา', amount: 1000, full_price: null, received: '2026-12-26', closer: 'วนิดา', appt: '2026-12-26', used: false };
const NODEP = { id: 'A2', kind: 'nodep', group: 'admin', channel: 'online', program: 'Botox Hutox 100 ยูนิต', amount: 1000, full_price: null, received: '2026-12-25', closer: 'กนกพร', appt: '2026-12-26', used: false };
function env(pos, rows, bc) {
  const els = new Map(), calls = [], notices = [], notes = [], picks = [], asked = [], looked = [];
  const el = id => { if (!els.has(id)) els.set(id, { value: '', innerHTML: '', textContent: '', style: {}, disabled: false, focus() {}, append() {}, after() {}, classList: { add() {}, remove() {}, toggle() {} } }); return els.get(id); };
  const win = { confirm: m => { asked.push('c:' + m); return win.yes; }, prompt: m => { asked.push('p:' + m); return win.why; }, yes: false, why: null };
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, Date, Map, Set, Math, window: win, lucide: { createIcons() {} },
    document: { getElementById: el, querySelector: () => el('q'), querySelectorAll: () => [], addEventListener() {}, createElement: () => el('c'), head: { appendChild() {} } },
    Toast: { show: (...x) => notices.push(x) }, currentUser: { id: 'me', position: pos }, currentBranch: 'พิษณุโลก', formatCurrency: n => Number(n).toLocaleString('en-US'), formatDate: x => x,
    todayISO: () => '2026-12-26', setTimeout() {}, clearTimeout() {}, roundCommission: (b, p) => Math.round(b * p) / 100 });
  const run = s => vm.runInContext(s, ctx);
  run(fs.readFileSync(path.join(repo, 'js/modules/opd.js'), 'utf8'));
  ctx.DB = { stockErrorText: e => e.message, createOpdBillSupabase: async p => { calls.push(p); return 'BILL1'; },
    onlineDepositCheckSupabase: async () => bc || { deposits: [], bookings: [] }, depositCheckNoteSupabase: async (...a) => notes.push(a),
    depositPickSupabase: async (...a) => { looked.push(a); if (rows === 'boom') throw new Error('x'); return { rows }; },
    pickMismatchNoteSupabase: async (...a) => picks.push(a) };
  run('opdReset=()=>{};opdProgramsCache=[{code:"P3",name:"โปร 3999",price:3999}]');
  el('opd-hn').value = 'HN2866'; el('opd-customer').value = 'ก ข'; el('opd-date').value = '2026-12-26';
  return { ctx, run, el, calls, notices, notes, picks, asked, looked, win };
}
async function t(name, fn) { try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n  ' + e.message); } }
const add = type => `opdAddSale('${type}');opdSaleNewProgram(opdState.sales[opdState.sales.length-1].id,'P3');opdState.photos=[{data:'x',name:'a.jpg'}];(s=>{if(!Number(s.amountPaid)){s.amountPaid=3999;opdCalcSale(s);}})(opdState.sales[opdState.sales.length-1]);`;
const card = e => e.run('opdBuildSaleCard(opdState.sales[0])');
(async () => {
  await t('ช่องทางใหม่ "จ่ายเพิ่ม - แนะนำไว้ (หน้าร้าน)" อยู่ในรายการ และของเดิมยังอยู่ครบ', async () => {
    const e = env('ทรีทเม้นท์', []); const h = e.run("opdSourceOptions('')");
    ['Walk in', 'ปิดจากแอดมิน', 'แนะนำไว้ (หน้าร้าน)', 'จ่ายเพิ่ม - แนะนำไว้ (หน้าร้าน)', 'จ่ายเพิ่ม (ปิดทางแชท)', 'โทรเข้าเบอร์บริษัท', 'โทร CRM', 'ลูกค้าเดิมมาใช้คอร์ส'].forEach(v => assert.ok(h.includes('value="' + v + '"'), v));
  });
  await t('รายการให้เลือก: ขึ้นเมื่อช่องทางบอกว่ามีมัดจำ/จองไว้ + มี HN และชื่อ · ข้อความแต่ละแบบถูกต้อง', async () => {
    const e = env('ทรีทเม้นท์', [ADMIN, CRM, STORE, CHAT, CONSULT, NODEP]); e.el('opd-source').value = 'ปิดจากแอดมิน'; e.run(add('crosssell'));
    await e.run('opdPickRefresh()'); const h = card(e);
    assert.deepEqual(e.looked[0], ['HN2866', 'ก ข', '2026-12-26', 'พิษณุโลก']);
    assert.ok(h.includes('แตะเพื่อเลือก'));
    assert.ok(h.includes('มัดจำ - Hutox 100U · มัดจำไว้ 1,000 · รับ 25/12 · แอดมิน วนิดา · นัด 26/12'), 'admin row');
    assert.ok(h.includes('มัดจำ - Filler 1cc · มัดจำไว้ 1,000 · รับ 15/12 · CRM ยอดขวัญ'), 'crm row');
    assert.ok(h.includes('มัดจำ - nabota 100 ยู · มัดจำไว้ 1,000 · รับ 26/12 · หน้าร้านแนะนำไว้'), 'store row');
    assert.ok(h.includes('หน้าร้านทางแชท พันธิภา'), 'chat row');
    assert.ok(h.includes('จองปรึกษา (ยังไม่เลือกโปร) · มัดจำตามกติกา 1,000'), 'consult row');
    assert.ok(h.includes('นัดแอดมิน (ไม่สะดวกโอนจอง) - Botox Hutox 100 ยูนิต · มัดจำตามกติกา 1,000'), 'no-deposit row');
    assert.ok(!h.includes('ไม่พบใบมัดจำ'));
  });
  await t('ช่องทางอื่น (Walk in / แนะนำไว้) ไม่ขึ้นรายการ · การ์ดขายสินค้าไม่ขึ้น · ไม่มีชื่อลูกค้า ไม่ค้น', async () => {
    const e = env('ทรีทเม้นท์', [ADMIN]); e.el('opd-source').value = 'Walk in'; e.run(add('crosssell'));
    await e.run('opdPickRefresh()'); assert.equal(e.looked.length, 0); assert.ok(!card(e).includes('แตะเพื่อเลือก'));
    e.el('opd-source').value = 'แนะนำไว้ (หน้าร้าน)'; await e.run('opdPickRefresh()'); assert.equal(e.looked.length, 0);
    e.el('opd-source').value = 'โทร CRM'; e.el('opd-customer').value = ''; await e.run('opdPickRefresh()'); assert.equal(e.looked.length, 0);
    const p = env('ทรีทเม้นท์', [ADMIN]); p.el('opd-source').value = 'ปิดจากแอดมิน'; p.run("opdAddSale('product')"); await p.run('opdPickRefresh()');
    assert.equal(p.looked.length, 1); assert.ok(!card(p).includes('แตะเพื่อเลือก'));
  });
  await t('ขายเพิ่ม: กดเลือกใบมัดจำ → เติมชื่อ "มัดจำ - โปร" + ช่อง "มัดจำไว้" = ยอดมัดจำ · ฐานค่าคอมยังเท่ายอดที่ชำระ', async () => {
    const e = env('ทรีทเม้นท์', [ADMIN]); e.el('opd-source').value = 'ปิดจากแอดมิน'; e.run(add('crosssell'));
    await e.run('opdPickRefresh()'); assert.ok(card(e).includes('ราคาโปรที่จองมา (฿)'));
    e.run("opdPickRow(opdState.sales[0].id,0)"); const h = card(e);
    assert.ok(h.includes('มัดจำไว้ (฿)')); assert.ok(!h.includes('ราคาโปรที่จองมา (฿)')); assert.ok(h.includes('opd-pick-row on'));
    assert.ok(h.includes('value="มัดจำ - Hutox 100U"'), 'แก้ชื่อต่อด้วยมือได้');
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 1, JSON.stringify(e.notices)); assert.equal(e.asked.length, 0);
    const s = e.calls[0].sales[0];
    assert.equal(s.old_program, 'มัดจำ - Hutox 100U'); assert.equal(s.old_price, 1000); assert.equal(s.commission_base, 3999); assert.equal(e.picks.length, 0);
  });
  await t('กดใบเดิมซ้ำ = เอาออก · เลือกจากรายการโปรแกรมปกติ = เลิกใช้ใบที่เลือก', async () => {
    const e = env('ทรีทเม้นท์', [ADMIN]); e.el('opd-source').value = 'ปิดจากแอดมิน'; e.run(add('crosssell')); await e.run('opdPickRefresh()');
    e.run("opdPickRow(opdState.sales[0].id,0);opdPickRow(opdState.sales[0].id,0)");
    assert.equal(e.run('opdState.sales[0].oldProgram'), ''); assert.equal(e.run('opdState.sales[0].oldPrice'), 0); assert.ok(!card(e).includes('มัดจำไว้ (฿)'));
    e.run("opdPickRow(opdState.sales[0].id,0);opdUpsellOldSelect(opdState.sales[0].id,'P3')");
    assert.equal(e.run('opdState.sales[0].oldPrice'), 3999); assert.equal(e.run('!!opdSalePick(opdState.sales[0])'), false);
  });
  await t('อัพเซลส์: เลือกใบแล้วเติมแค่ชื่อ ราคาโปรเดิมพนักงานใส่เอง (อยู่ในสูตรค่าคอม ไม่เติมจาก ERP) · ที่ใส่ไว้แล้วไม่ถูกทับ', async () => {
    const e = env('ทรีทเม้นท์', [ADMIN, NODEP]); e.el('opd-source').value = 'ปิดจากแอดมิน'; e.run(add('upsell')); await e.run('opdPickRefresh()');
    e.run("opdPickRow(opdState.sales[0].id,0)"); const h = card(e);
    assert.ok(h.includes('ราคาโปรแกรมเดิม (฿)')); assert.ok(!h.includes('มัดจำไว้ (฿)'));
    assert.equal(e.run('opdState.sales[0].oldPrice'), 0); assert.equal(e.run('opdState.sales[0].oldProgram'), 'มัดจำ - Hutox 100U');
    e.run("opdState.sales[0].oldPrice=2699;opdCalcSale(opdState.sales[0])"); assert.equal(e.run('opdState.sales[0].commissionBase'), 1300);
    e.run("opdPickRow(opdState.sales[0].id,1)"); assert.equal(e.run('opdState.sales[0].oldPrice'), 2699, 'เปลี่ยนใบ ไม่ทับราคาที่พนักงานใส่');
    assert.equal(e.run("opdDefaultPayType('upsell')"), 'จ่ายเต็ม');
  });
  await t('ยอดที่ชำระวันนี้ยัง 0 กับรูปแบบที่ไม่ใช่จ่ายเต็ม: ถามก่อน · ยกเลิก = ไม่บันทึก · ตกลง = บันทึก', async () => {
    const e = env('ทรีทเม้นท์', [STORE]); e.el('opd-source').value = 'จ่ายเพิ่ม - แนะนำไว้ (หน้าร้าน)';
    e.run("opdAddSale('crosssell');opdSaleNewProgram(opdState.sales[0].id,'P3');opdState.photos=[{data:'x',name:'a.jpg'}];"); await e.run('opdPickRefresh()');
    e.run("opdPickRow(opdState.sales[0].id,0)"); assert.equal(e.run('opdState.sales[0].payType'), 'จ่ายเพิ่มจากมัดจำ'); assert.equal(Number(e.run('opdState.sales[0].amountPaid')) || 0, 0);
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 0); assert.ok(e.asked.some(x => x.includes('ยอดที่ชำระวันนี้')));
    e.win.yes = true; await e.run('opdSubmit()'); assert.equal(e.calls.length, 1);
  });
  await t('เปลี่ยนลูกค้าหลังเลือกใบ: ใบของลูกค้าคนก่อนถูกเอาออก ไม่ติดไปกับบิล', async () => {
    const e = env('ทรีทเม้นท์', [ADMIN]); e.el('opd-source').value = 'ปิดจากแอดมิน'; e.run(add('crosssell')); await e.run('opdPickRefresh()');
    e.run("opdPickRow(opdState.sales[0].id,0)"); assert.equal(e.run('opdState.sales[0].oldPrice'), 1000);
    e.el('opd-hn').value = 'HN9'; await e.run('opdPickRefresh()');
    assert.equal(e.run('opdState.sales[0].oldProgram'), ''); assert.equal(e.run('opdState.sales[0].oldPrice'), 0); assert.equal(e.run('opdState.sales[0].pick'), null);
  });
  await t('จองปรึกษา: เก็บข้อความ "จองปรึกษา (ยังไม่เลือกโปร)" + มัดจำตามกติกา', async () => {
    const e = env('ทรีทเม้นท์', [CONSULT]); e.el('opd-source').value = 'ปิดจากแอดมิน'; e.run(add('crosssell')); await e.run('opdPickRefresh()');
    e.run("opdPickRow(opdState.sales[0].id,0)"); await e.run('opdSubmit()');
    assert.equal(e.calls.length, 1); assert.equal(e.calls[0].sales[0].old_program, 'จองปรึกษา (ยังไม่เลือกโปร)'); assert.equal(e.calls[0].sales[0].old_price, 1000); assert.equal(e.asked.length, 0);
  });
  await t('พิมพ์ชื่อเอง (ไม่อยู่ในรายการ) ยังบันทึกได้ · เลือกใบแล้วพิมพ์ทับ = ใช้ที่พิมพ์ ไม่เตือนเรื่องช่องทาง', async () => {
    const e = env('ทรีทเม้นท์', [CRM]); e.el('opd-source').value = 'ปิดจากแอดมิน'; e.run(add('crosssell')); await e.run('opdPickRefresh()');
    e.run("opdState.sales[0].oldProgramManual=true;opdSaleTextInput(opdState.sales[0].id,'oldProgram','โปรพิเศษที่ไม่มีในระบบ');opdSaleNumInput(opdState.sales[0].id,'oldPrice','500')");
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 1, JSON.stringify(e.notices)); assert.equal(e.calls[0].sales[0].old_program, 'โปรพิเศษที่ไม่มีในระบบ');
    const f = env('ทรีทเม้นท์', [CRM]); f.el('opd-source').value = 'ปิดจากแอดมิน'; f.run(add('crosssell')); await f.run('opdPickRefresh()');
    f.run("opdPickRow(opdState.sales[0].id,0);opdSaleTextInput(opdState.sales[0].id,'oldProgram','มัดจำ - Filler 2cc (แก้เอง)')");
    await f.run('opdSubmit()'); assert.equal(f.asked.length, 0); assert.equal(f.calls.length, 1); assert.equal(f.calls[0].sales[0].old_program, 'มัดจำ - Filler 2cc (แก้เอง)'); assert.equal(f.picks.length, 0);
  });
  await t('ช่องทางไม่ตรงกับใบที่เลือก: เตือน · ยกเลิก = ไม่บันทึก · ตกลง = บันทึก + เก็บให้ผู้ตรวจ', async () => {
    const e = env('ทรีทเม้นท์', [ADMIN]); e.el('opd-source').value = 'โทร CRM'; e.run(add('crosssell')); await e.run('opdPickRefresh()');
    e.run("opdPickRow(opdState.sales[0].id,0)");
    await e.run('opdSubmit()'); assert.equal(e.calls.length, 0); assert.equal(e.asked.length, 1);
    assert.ok(e.asked[0].includes('"โทร CRM"') && e.asked[0].includes('"ปิดจากแอดมิน"') && e.asked[0].includes('มัดจำ - Hutox 100U'), e.asked[0]);
    e.win.yes = true; await e.run('opdSubmit()'); assert.equal(e.calls.length, 1);
    assert.equal(e.picks.length, 1); assert.equal(e.picks[0][0], 'BILL1'); assert.ok(e.picks[0][1].includes('โทร CRM') && e.picks[0][1].includes('ปิดจากแอดมิน'));
  });
  await t('คู่ช่องทางที่ถูกต้องทุกแบบ ไม่เตือน · จองปรึกษาใช้ได้กับ "ปิดจากแอดมิน" เท่านั้น', async () => {
    const ok = [[ADMIN, 'ปิดจากแอดมิน'], [CRM, 'โทร CRM'], [STORE, 'จ่ายเพิ่ม - แนะนำไว้ (หน้าร้าน)'], [CHAT, 'จ่ายเพิ่ม (ปิดทางแชท)'], [CONSULT, 'ปิดจากแอดมิน'], [NODEP, 'ปิดจากแอดมิน'], [CHAT, 'จ่ายเพิ่ม (ปิดทางแชท) · LINE']];
    for (const [row, src] of ok) {
      const e = env('ทรีทเม้นท์', [row]); e.el('opd-source').value = src; e.run(add('crosssell')); await e.run('opdPickRefresh()'); e.run("opdPickRow(opdState.sales[0].id,0)");
      await e.run('opdSubmit()'); assert.equal(e.asked.length, 0, src + ' ' + row.id); assert.equal(e.calls.length, 1, src);
    }
    const bad = [[STORE, 'จ่ายเพิ่ม (ปิดทางแชท)'], [CHAT, 'จ่ายเพิ่ม - แนะนำไว้ (หน้าร้าน)'], [CONSULT, 'โทร CRM'], [CRM, 'ปิดจากแอดมิน']];
    for (const [row, src] of bad) {
      const e = env('ทรีทเม้นท์', [row]); e.el('opd-source').value = src; e.run(add('crosssell')); await e.run('opdPickRefresh()'); e.run("opdPickRow(opdState.sales[0].id,0)");
      await e.run('opdSubmit()'); assert.equal(e.asked.length, 1, src + ' ' + row.id); assert.equal(e.calls.length, 0, src);
    }
  });
  await t('ไม่พบใบมัดจำ/นัด: ขึ้นบรรทัดเดียว แล้วใช้งานตามเดิม · ระบบค้นล่ม: ไม่ขึ้นอะไร ยังบันทึกได้', async () => {
    const e = env('ทรีทเม้นท์', []); e.el('opd-source').value = 'โทร CRM'; e.run(add('crosssell')); await e.run('opdPickRefresh()');
    const h = card(e); assert.ok(h.includes('ไม่พบใบมัดจำ/นัดของลูกค้าคนนี้ใน ERP — พิมพ์เองได้')); assert.ok(!h.includes('แตะเพื่อเลือก'));
    e.run("opdUpsellOldSelect(opdState.sales[0].id,'P3')"); await e.run('opdSubmit()'); assert.equal(e.calls.length, 1); assert.equal(e.asked.length, 0);
    const f = env('ทรีทเม้นท์', 'boom'); f.el('opd-source').value = 'โทร CRM'; f.run(add('crosssell')); await f.run('opdPickRefresh()');
    const g = card(f); assert.ok(!g.includes('ไม่พบใบมัดจำ')); assert.ok(!g.includes('แตะเพื่อเลือก'));
    f.run("opdUpsellOldSelect(opdState.sales[0].id,'P3')"); await f.run('opdSubmit()'); assert.equal(f.calls.length, 1);
  });
  await t('รูปแบบการชำระตั้งต้นตามช่องทาง: ช่องทาง "จ่ายเพิ่ม…" = จ่ายเพิ่มจากมัดจำ (รายการแรก) · เปลี่ยนเองได้ · ช่องทางอื่นเหมือนเดิม', async () => {
    const e = env('ทรีทเม้นท์', []); e.el('opd-source').value = 'จ่ายเพิ่ม - แนะนำไว้ (หน้าร้าน)'; e.run("opdAddSale('crosssell');opdAddSale('crosssell')");
    assert.equal(e.run('opdState.sales[0].payType'), 'จ่ายเพิ่มจากมัดจำ'); assert.equal(e.run('opdState.sales[1].payType'), 'จ่ายเต็ม');
    e.run("opdSalePayType(opdState.sales[0].id,'จ่ายเต็ม')"); e.run('opdSourceChanged()'); assert.equal(e.run('opdState.sales[0].payType'), 'จ่ายเต็ม', 'ที่พนักงานเลือกเองไม่ถูกทับ');
    const a = env('ทรีทเม้นท์', []); a.el('opd-source').value = 'ปิดจากแอดมิน'; a.run("opdAddSale('crosssell')"); assert.equal(a.run('opdState.sales[0].payType'), 'จ่ายเต็ม');
    a.el('opd-source').value = 'จ่ายเพิ่ม (ปิดทางแชท)'; a.run('opdSourceChanged()'); assert.equal(a.run('opdState.sales[0].payType'), 'จ่ายเพิ่มจากมัดจำ', 'ยังไม่ได้กรอกอะไร เปลี่ยนตามช่องทาง');
    const b = env('Beauty Consult', []); b.el('opd-source').value = 'จ่ายเพิ่ม (ปิดทางแชท)'; b.run("opdAddSale('crosssell')");
    assert.equal(b.run('opdState.sales[0].payType'), 'จ่ายเพิ่ม (ปิดทางแชท)', 'Beauty Consult ใช้รูปแบบปิดทางแชทของตัวเอง');
    const p = env('ทรีทเม้นท์', []); p.el('opd-source').value = 'จ่ายเพิ่ม - แนะนำไว้ (หน้าร้าน)'; p.run("opdAddSale('product')"); assert.equal(p.run('opdState.sales[0].payType'), 'จ่ายเต็ม');
  });
  await t('Beauty Consult ที่ตอบคำถามมัดจำออนไลน์ไปแล้ว ไม่ถูกถามเรื่องช่องทางซ้ำอีก', async () => {
    const e = env('Beauty Consult', [CHAT], { deposits: [{ program: 'บุฟเฟ่ต์', amount: 1000, remaining: 8999 }], bookings: [] });
    e.el('opd-source').value = 'จ่ายเพิ่ม - แนะนำไว้ (หน้าร้าน)'; e.run(add('crosssell')); await e.run('opdPickRefresh()'); e.run("opdPickRow(opdState.sales[0].id,0)");
    e.win.yes = false; e.win.why = 'ซื้ออีกอย่าง'; await e.run('opdSubmit()');
    assert.equal(e.calls.length, 1, JSON.stringify(e.notices)); assert.equal(e.asked.length, 2, 'ถามเฉพาะชุดคำถามมัดจำออนไลน์เดิม (ยืนยัน + เหตุผล)');
    assert.equal(e.notes[0][1], 'other_channel'); assert.equal(e.picks.length, 0);
  });
  console.log(`\n${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0);
})();
