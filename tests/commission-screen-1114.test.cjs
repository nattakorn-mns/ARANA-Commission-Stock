// ตรวจตรรกะล้วนของรอบ "ตารางคัดกรองค่าคอมของผู้ตรวจ + CRM" (คุณออม 14/11, SQL ไฟล์ 32) — รันใน Node VM ไม่แตะฐานข้อมูลจริง
// Run: node tests/commission-screen-1114.test.cjs .
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const repo = path.resolve(process.argv[2] || '.');
const results = [];
function env(files = [], extra = {}) {
  const elements = new Map(), calls = [], notices = [];
  const el = id => {
    if (!elements.has(id)) elements.set(id, { value: '', innerHTML: '', textContent: '', style: {}, dataset: {}, checked: false, disabled: false, hidden: false,
      classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, querySelector: () => null });
    return elements.get(id);
  };
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, Date, Map, Set, Math, JSON, Promise, Intl,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => JSON.stringify({ token: 'test-only' }), removeItem() {} },
    sb: { rpc: async (name, args) => { calls.push({ name, args }); return { data: true, error: null }; } },
    document: { getElementById: el, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, createElement: () => el('created'), head: { appendChild() {} }, body: { appendChild() {} } },
    window: { addEventListener() {} }, lucide: { createIcons() {} }, Toast: { show: (...x) => notices.push(x) },
    currentUser: { id: 'test-user', role: 'CommissionAudit', name: 'ผู้ตรวจ ทดสอบ', nickname: 'ตอ' }, currentBranch: 'พิษณุโลก',
    formatCurrency: n => String(n), formatDate: x => x, statusBadge: x => `[${x}]`,
    todayISO: () => '2026-11-14', openModal() {}, closeModalDirect() {},
    setTimeout() {}, clearTimeout() {}, ...extra });
  const run = s => vm.runInContext(s, ctx);
  for (const file of ['js/db.js', ...files]) run(fs.readFileSync(path.join(repo, file), 'utf8'));
  return { ctx, run, el, calls, notices };
}
async function check(name, fn) { try { await fn(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.message }); } }

// บิลตัวอย่างตามแบบร่างรอบ 7: บิลแรก ค่ามือ + 3 รายการขาย (คนละพนักงานได้) · บิลที่สองมีแต่ค่ามือ
const BILLS = [
  { id: 'B1', hn: 'HN0755', customer_name: 'คุณขวัญใจ มีสุข', bill_date: '2026-11-13', branch_name: 'พิษณุโลก', created_by_label: 'ฝน', status: 'รอตรวจสอบ',
    customer_source: 'Walk-in หน้าร้าน', image_count: 2,
    services: [{ program_name: 'Meso หน้าใส', price: 1499, commission: 50, created_by_label: 'ฝน' }, { program_name: 'Botox', price: 3999, commission: 30, created_by_label: 'ฝน' }],
    sales: [
      { sale_type: 'upsell', old_program_name: 'Botox 50u', old_price: 3999, new_program_name: 'Botox 100u', new_price: 15000, pay_type: 'จ่ายเต็ม',
        amount_paid: 15000, commission_base: 11001, commission_pct: 3, commission_amt: 330.03, created_by_label: 'ฝน' },
      { sale_type: 'crosssell', old_program_name: 'ไม่ควรแสดง', old_price: 1, new_program_name: 'Filler 1 cc', new_price: 20000, pay_type: 'แบ่งชำระ', installment_no: '2',
        amount_paid: 10000, commission_base: 9000, commission_base_manual: true, commission_pct: 1.5, commission_amt: 135, commission_note: 'ลูกค้าแบ่งจ่าย', created_by_label: 'มายด์' },
      { sale_type: 'PRODUCT', new_program_name: 'ครีมกันแดด', new_price: 2500, pay_type: 'จ่ายเพิ่มจากมัดจำ', amount_paid: 2500, commission_base: 2500, commission_pct: 2, commission_amt: 50 }
    ] },
  { id: 'B2', hn: 'HN0001', customer_name: 'คุณงามตา วงศ์ทอง', bill_date: '2026-11-12', branch_name: 'แม่สอด', created_by_label: 'ออย', status: 'รอตรวจสอบ',
    image_count: 0, services: [{ program_name: 'Pico Laser', price: 2999, commission: 120, created_by_label: 'ออย (แทน)' }], sales: [] }
];

(async () => {
  await check('แตกบิลเป็นแถว: 1 แถวต่อรายการขาย · ชื่อลูกค้าซ้ำ · ค่ามือเฉพาะแถวแรก · บิลค่ามืออย่างเดียว = 1 แถว', () => {
    const e = env(['js/modules/audit.js']);
    e.ctx.bills = BILLS;
    const rows = JSON.parse(e.run('JSON.stringify(audCommissionRows(bills))'));
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.map(r => r.billId), ['B1', 'B1', 'B1', 'B2']);
    assert.deepEqual(rows.map(r => r.customer), ['คุณขวัญใจ มีสุข', 'คุณขวัญใจ มีสุข', 'คุณขวัญใจ มีสุข', 'คุณงามตา วงศ์ทอง']);
    assert.deepEqual(rows.map(r => r.first), [true, false, false, true]);
    assert.deepEqual(rows.map(r => r.fee), [80, null, null, 120], 'ค่ามือรวมทั้งบิล แสดงแถวแรกเท่านั้น');
    assert.equal(rows[0].feeNote, 'Meso หน้าใส, Botox');
    assert.deepEqual(rows.map(r => r.staff), ['ฝน', 'มายด์', 'ฝน', 'ออย (แทน)'], 'พนักงาน = คนที่ส่งรายการนั้น');
    assert.deepEqual(rows.map(r => r.typeLabel), ['อัพเซลส์', 'ขายเพิ่ม', 'ขายสินค้า', '']);
    assert.deepEqual([rows[0].booked, rows[0].bookedPrice, rows[1].booked, rows[1].bookedPrice], ['Botox 50u', 3999, '', null], 'จองมาโปร เฉพาะอัพเซลส์');
    assert.deepEqual([rows[0].fullPrice, rows[0].paid, rows[0].base, rows[0].pct, rows[0].amount], [15000, 15000, 11001, 3, 330.03], 'ยอดที่ได้ = ฐานที่ฟอร์มคิด (หักราคาจองแล้ว)');
    assert.deepEqual([rows[1].baseManual, rows[1].note, rows[0].baseManual], [true, 'ลูกค้าแบ่งจ่าย', false]);
    assert.deepEqual([rows[0].channel, rows[3].channel, rows[0].imageCount, rows[3].imageCount], ['Walk-in หน้าร้าน', '', 2, 0]);
    assert.deepEqual([rows[3].item, rows[3].pay, rows[3].amount], ['', '', null], 'แถวค่ามืออย่างเดียว ช่องขายว่าง');
  });

  await check('การชำระ: ตรงตามที่พนักงานเลือก · แบ่งชำระบอกงวด · จ่ายเพิ่มจากมัดจำ = "จ่ายส่วนที่เหลือ"', () => {
    const e = env(['js/modules/audit.js']);
    const p = x => e.run(`audPayLabel(${JSON.stringify(x)})`);
    assert.equal(p({ pay_type: 'จ่ายเต็ม' }), 'จ่ายเต็ม');
    assert.equal(p({ pay_type: 'มัดจำ' }), 'มัดจำ');
    assert.equal(p({ pay_type: 'แบ่งชำระ', installment_no: '3' }), 'แบ่งชำระ งวดที่ 3');
    assert.equal(p({ pay_type: 'แบ่งชำระ', installment_no: null }), 'แบ่งชำระ');
    assert.equal(p({ pay_type: 'จ่ายเพิ่มจากมัดจำ' }), 'จ่ายส่วนที่เหลือ');
    assert.equal(p({ pay_type: '' }), '-');
    e.ctx.bills = [{ id: 'X', services: [], sales: [{ sale_type: 'upsell', old_program_name: 'walkin', old_price: 0, pay_type: 'แบ่งชำระ', installment_no: '1' }] }];
    const r = e.run('audCommissionRows(bills)[0]');
    assert.deepEqual([r.booked, r.pay], ['Walk-in', 'แบ่งชำระ งวดที่ 1']);
  });

  await check('ตาราง: ไม่มีช่อง HN · คอลัมน์ครบตามลำดับ · ปุ่มตรวจสอบ 1 ปุ่มต่อบิล · รูปตาทุกแถว · ค้นหา HN ได้ทั้งบิล', () => {
    const e = env(['js/modules/audit.js']);
    assert.deepEqual([...e.run('AUD_CM_COLS')], ['วันที่', 'สาขา', 'พนักงาน', 'ชื่อลูกค้า', 'จองมาโปร', 'จองราคา', 'ค่ามือ', 'ประเภท', 'การชำระ', 'รายการ',
      'ราคาเต็ม', 'ยอดที่ชำระ', 'ยอดที่ได้', '% ค่าคอม', 'ยอดเงินที่ได้', 'ช่องทาง', 'หมายเหตุ', 'สถานะ', 'รูป/OPD', 'จัดการ']);
    e.ctx.bills = BILLS;
    const html = e.run('audCommissionBody(bills)');
    assert.ok(!/HN0755|HN0001/.test(html), 'ห้ามแสดง HN');
    assert.equal((html.match(/<tr /g) || []).length, 4);
    assert.equal((html.match(/> ตรวจสอบ<\/button>/g) || []).length, 2, 'ปุ่มตรวจสอบเฉพาะแถวแรกของบิล');
    assert.equal((html.match(/class="rds-eye"/g) || []).length, 4);
    assert.equal((html.match(/data-label="/g) || []).length, 4 * 20, 'มือถือ: ทุกช่องมีชื่อคอลัมน์ (การ์ด)');
    assert.ok(html.includes('id="aud-row-B1"') && html.includes('id="aud-status-B1"'), 'ปุ่มอนุมัติ/ตีกลับเดิมยังหาแถวของบิลเจอ');
    assert.match(html, /✏ แก้มือ/);
    assert.deepEqual([...e.run("audFilterCommissionBills(bills, 'hn0755')")].map(b => b.id), ['B1']);
    assert.deepEqual([...e.run("audFilterCommissionBills(bills, 'มายด์')")].map(b => b.id), ['B1'], 'ค้นชื่อพนักงานในรายการได้');
    assert.equal(e.run("audFilterCommissionBills(bills, '').length"), 2);
    assert.match(e.run('audCommissionBody([], true)'), /ไม่พบ/);
  });

  await check('Excel: คอลัมน์เดียวกับตาราง (ไม่มีรูป/จัดการ) + แก้ยอดที่ได้เอง + จำนวนรูป · ตัวเลขเป็นตัวเลข', () => {
    const e = env(['js/modules/audit.js']);
    e.ctx.bills = BILLS;
    const head = [...e.run('audCommissionExcelHead()')];
    const rows = e.run('audCommissionRows(bills).map(audCommissionExcelRow)');
    assert.equal(head.length, 20);
    rows.forEach(r => assert.equal(r.length, head.length));
    assert.ok(!head.includes('HN') && !head.includes('จัดการ'));
    const at = name => head.indexOf(name);
    assert.equal(rows[0][at('ยอดที่ได้')], 11001);
    assert.equal(rows[1][at('แก้ยอดที่ได้เอง')], 'ใช่');
    assert.equal(rows[1][at('การชำระ')], 'แบ่งชำระ งวดที่ 2');
    assert.equal(rows[0][at('ค่ามือ')], 80); assert.equal(rows[1][at('ค่ามือ')], '');
    assert.equal(rows[0][at('จำนวนรูป OPD')], 2);
    assert.equal(rows[0][at('วันที่')], '2026-11-13');
  });

  await check('ยังไม่รัน SQL ไฟล์ 32: ใช้รายการรอตรวจเดิม + รายละเอียดทีละบิล (ไม่ส่งรูปมาที่ตาราง ส่งแค่จำนวน)', async () => {
    const e = env();
    e.ctx.sb.rpc = async (name, args) => {
      e.calls.push({ name, args });
      if (name === 'list_pending_commission_lines') return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
      if (args.p_action === 'get_pending_bills') return { data: [{ id: 'B9', hn: 'H', customer_name: 'ลูกค้า', bill_date: '2026-11-14', branch_name: 'แม่สอด', created_by_name: 'เอ', status: 'รอตรวจสอบ' }], error: null };
      if (args.p_action === 'get_bill_detail') return { data: { bill: {}, images: [{ file_url: 'storage:x' }], services: [], sales: [{ sale_type: 'UPSELL', created_by_name: 'บี' }] }, error: null };
      return { data: null, error: null };
    };
    const r = await e.run('DB.getPendingCommissionLinesSupabase()');
    assert.equal(r.full, false);
    assert.equal(r.bills.length, 1);
    assert.deepEqual([r.bills[0].image_count, r.bills[0].sales[0].sale_type, r.bills[0].sales[0].created_by_label, r.bills[0].branch_name], [1, 'upsell', 'บี', 'แม่สอด']);
    const ok = env();
    ok.ctx.sb.rpc = async (name, args) => { ok.calls.push({ name, args }); return { data: [{ id: 'B1' }], error: null }; };
    const r2 = await ok.run('DB.getPendingCommissionLinesSupabase()');
    assert.equal(r2.full, true); assert.equal(ok.calls.length, 1); assert.equal(ok.calls[0].name, 'list_pending_commission_lines');
    const bad = env();
    bad.ctx.sb.rpc = async () => ({ data: null, error: { code: '42501', message: 'FORBIDDEN_ROLE' } });
    await assert.rejects(bad.run('DB.getPendingCommissionLinesSupabase()'), err => /FORBIDDEN/.test(err.message), 'ข้อผิดพลาดอื่นต้องแจ้ง ไม่ใช่ถอยไปแบบเดิม');
  });

  await check('CRM: ตำแหน่ง CRM + แอดมินออนไลน์ = CRM · % จากตั้งค่า (ค่าเดียว ค่าเริ่มต้น 1.5) · มัดจำ 2,000 ได้ 30 ไม่ใช้มัดจำตามกติกา', () => {
    const e = env(['js/modules/settings.js']);
    assert.equal(e.run("isCrmCloser({ role: 'OnlineSales', position: ' crm ' })"), true);
    assert.equal(e.run("isCrmCloser({ role: 'OnlineSales', position: 'แอดมิน' })"), false);
    assert.equal(e.run("isCrmCloser({ role: 'Frontdesk', position: 'CRM' })"), false);
    assert.equal(e.run('crmCommissionPct()'), 1.5);
    const r = e.run("chatDepositCommission({ role: 'OnlineSales', channel: 'โทรศัพท์', price: 20000, amount: 2000, crm: true })");
    assert.deepEqual([r.pct, r.base, r.amt, r.closer, r.tier], [1.5, 2000, 30, 'CRM', null]);
    const admin = e.run("chatDepositCommission({ role: 'OnlineSales', channel: 'LINE', price: 800, amount: 1000 })");
    assert.deepEqual([admin.closer, admin.base, admin.pct], ['แอดมิน', 499, 3], 'แอดมินออนไลน์คิดแบบเดิม');
    e.run('appSettings.commission_pcts.crm = [2]');
    assert.equal(e.run('crmCommissionPct()'), 2);
    e.run('appSettings.commission_pcts.crm = []');
    assert.equal(e.run('crmCommissionPct()'), 1.5);
  });

  await check('ตั้งค่า → % ค่าคอม: มีกลุ่ม CRM · ใส่ได้ค่าเดียว (เพิ่มใหม่ = แทนค่าเดิม) · บันทึกไปกับ commission_pcts เดิม', async () => {
    const e = env(['js/modules/settings.js']);
    e.ctx.sb.rpc = async (name, args) => { e.calls.push({ name, args }); return { data: name === 'get_app_settings' ? { commission_pcts: { frontdesk: [1], admin: [1], product_pcts: [5], product_pct: 5 } } : true, error: null }; };
    await e.run('loadAppSettings()');
    assert.deepEqual([...e.run('appSettings.commission_pcts.crm')], [1.5], 'ยังไม่เคยตั้ง → 1.5');
    e.run('setDraft = JSON.parse(JSON.stringify(appSettings))');
    const html = e.run('setPctHtml()');
    assert.match(html, /CRM \(ปิดคอร์สทางโทรศัพท์\)/);
    assert.ok(html.indexOf('แอดมินออนไลน์') < html.indexOf('CRM (') && html.indexOf('CRM (') < html.indexOf('ขายสินค้า'), 'อยู่ระหว่างแอดมินออนไลน์กับขายสินค้า ตามแบบร่าง');
    e.el('set-pct-new-crm').value = '1.75';
    e.run("setPctAdd('crm')");
    assert.deepEqual([...e.run('setDraft.commission_pcts.crm')], [1.75]);
    e.run("setPctRemove_crm(0)");
    await e.run("setSave('commission_pcts')");
    assert.ok(!e.calls.some(c => c.name === 'admin_save_app_setting'), 'ลบจนว่างแล้วบันทึกไม่ได้');
    e.run('setDraft.commission_pcts.crm = [1.5]');
    await e.run("setSave('commission_pcts')");
    const save = e.calls.find(c => c.name === 'admin_save_app_setting');
    assert.ok(save); assert.equal(save.args.p_key, 'commission_pcts'); assert.deepEqual([...save.args.p_value.crm], [1.5]);
  });

  await check('สิทธิ์: แอดมินออนไลน์/CRM เปิด "ผลงานของฉัน" ได้ · สิทธิ์เมนูอื่นไม่เปลี่ยน', () => {
    const src = fs.readFileSync(path.join(repo, 'js/app.js'), 'utf8');
    const roles = name => {
      const m = src.match(new RegExp(`\\n\\s*'?${name}'?: \\{[^\\n]*roles: \\[([^\\]]*)\\]`));
      return m ? m[1].split(',').map(x => x.trim().replace(/'/g, '')) : null;
    };
    assert.deepEqual(roles('history'), ['Frontdesk', 'Audit', 'OnlineSales', 'Admin']);
    assert.deepEqual(roles('deposit'), ['']);   // (คุณออม 19/12) ซ่อนเมนูมัดจำทางแชท — ย้ายไปทำที่ ERP
    assert.deepEqual(roles('audit'), ['Audit', 'CommissionAudit', 'StockAudit', 'Admin']);
    assert.deepEqual(roles('settings'), ['Admin', 'Audit', 'CommissionAudit']);
    assert.deepEqual(roles('inventory-out'), ['Frontdesk', 'Audit', 'Admin']);
  });

  const fail = results.filter(r => r.status === 'FAIL');
  results.forEach(r => console.log(`${r.status} ${r.name}${r.detail ? ' — ' + r.detail : ''}`));
  console.log(`\n${results.length - fail.length} PASS / ${fail.length} FAIL`);
  if (fail.length) process.exitCode = 1;
})();
