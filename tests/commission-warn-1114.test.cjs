// ตรวจ "ยอดที่ได้ไม่ตรงสูตร" + ขอแก้ไขมัดจำ ฝั่งหน้าเว็บ (คุณออม 14/11 รอบ 2, SQL ไฟล์ 36) — รันใน Node VM ไม่แตะฐานข้อมูลจริง
//   ข้อความเตือนใต้ช่องยอดที่ได้ (หน้าส่งค่าคอม) · บังคับเหตุผล · ป้ายแดงในตารางผู้ตรวจ / ผลงานของฉัน · เมนูขอแก้ไขมัดจำ · ส่วนคำขอแก้ไขมัดจำของผู้ตรวจ
// Run: node tests/commission-warn-1114.test.cjs .
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const repo = path.resolve(process.argv[2] || '.');
const results = [];
function env(files = [], extra = {}) {
  const elements = new Map(), calls = [], notices = [], navs = [];
  const el = id => {
    if (!elements.has(id)) elements.set(id, { id, value: '', innerHTML: '', textContent: '', style: {}, dataset: {}, checked: false, disabled: false, hidden: false,
      classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, querySelector: () => null, focus() {} });
    return elements.get(id);
  };
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, Date, Map, Set, Math, JSON, Promise, Intl, Number, String, Array, Object, RegExp,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => JSON.stringify({ token: 'test-only' }), removeItem() {} },
    sb: { rpc: async (name, args) => { calls.push({ name, args }); return { data: extra.rpcData ? extra.rpcData(name, args) : { affected: 1 }, error: null }; } },
    document: { getElementById: el, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, createElement: () => el('created'), head: { appendChild() {} }, body: { appendChild() {} } },
    window: { addEventListener() {} }, lucide: { createIcons() {} }, Toast: { show: (...x) => notices.push(x) },
    currentUser: { id: 'u1', role: 'CommissionAudit', name: 'ผู้ตรวจ', nickname: 'ตอ' }, currentBranch: 'พิษณุโลก',
    formatCurrency: n => String(n), formatDate: x => x, statusBadge: x => `[${x}]`, navigate: p => navs.push(p),
    todayISO: () => '2026-11-14', openModal() {}, closeModalDirect() {}, setTimeout() {}, clearTimeout() {}, ...extra });
  const run = s => vm.runInContext(s, ctx);
  for (const file of ['js/db.js', ...files]) run(fs.readFileSync(path.join(repo, file), 'utf8'));
  return { ctx, run, el, calls, notices, navs };
}
async function check(name, fn) { try { await fn(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.stack || e.message }); } }

(async () => {
  await check('สูตรระบบ: อัพเซลส์ = ชำระ − ราคาจอง (ไม่ติดลบ) · จ่ายส่วนที่เหลือจากมัดจำ/ขายเพิ่ม/ขายสินค้า = ยอดชำระ · รับทั้งชื่อแบบหน้าจอและแบบฐานข้อมูล', () => {
    const { run } = env();
    const sb = s => run(`CommissionCheck.systemBase(${JSON.stringify(s)})`);
    assert.equal(sb({ type: 'upsell', payType: 'จ่ายเต็ม', amountPaid: 15000, oldPrice: 3999 }), 11001);
    assert.equal(sb({ sale_type: 'UPSELL', pay_type: 'จ่ายเต็ม', amount_paid: 15000, old_price: 3999 }), 11001);
    assert.equal(sb({ type: 'upsell', payType: 'จ่ายเต็ม', amountPaid: 1000, oldPrice: 3999 }), 0);
    assert.equal(sb({ type: 'upsell', payType: 'จ่ายเพิ่มจากมัดจำ', amountPaid: 5000, oldPrice: 3999 }), 5000);
    assert.equal(sb({ type: 'crosssell', payType: 'แบ่งชำระ', amountPaid: 10000, oldPrice: 1 }), 10000);
    assert.equal(sb({ type: 'product', amountPaid: 2500.556 }), 2500.56);
  });
  await check('ข้อความเตือนใต้ช่อง: ตรงคำที่คุณออมกำหนด · ตรงสูตร/ยังไม่ใส่ยอด = ไม่เตือน · ต่างไม่ถึงครึ่งสตางค์ = ไม่เตือน', () => {
    const { run } = env();
    const ft = s => run(`CommissionCheck.fieldText(${JSON.stringify(s)})`);
    assert.equal(ft({ type: 'upsell', payType: 'จ่ายเต็ม', amountPaid: 15000, oldPrice: 3999, commissionBase: 12000 }),
      'ยอดที่ได้ไม่ตรงกับที่ระบบคำนวณ (ระบบคิดได้ ฿11,001.00) — ใส่เหตุผลในหมายเหตุถึง HR');
    assert.equal(ft({ type: 'upsell', payType: 'จ่ายเต็ม', amountPaid: 15000, oldPrice: 3999, commissionBase: 11001 }), '');
    assert.equal(ft({ type: 'crosssell', amountPaid: 100, commissionBase: 100.004 }), '');
    assert.equal(ft({ type: 'crosssell', amountPaid: 100, commissionBase: '' }), '');
    assert.equal(ft({ type: 'crosssell', amountPaid: 100, commissionBase: null }), '');
    assert.equal(run(`CommissionCheck.auditText(${JSON.stringify({ sale_type: 'crosssell', amount_paid: 10000, commission_base: 9000 })})`), 'ไม่ตรงสูตร: ระบบคิด ฿10,000.00');
  });
  await check('หน้าส่งค่าคอม: ไม่ตรงสูตร + ไม่มีเหตุผล = ห้ามบันทึก · ใส่เหตุผลแล้ว = ผ่าน · ข้อความเตือนขึ้นใต้ช่อง', () => {
    const src = fs.readFileSync(path.join(repo, 'js/modules/opd.js'), 'utf8');
    // ดึงเฉพาะ 3 ฟังก์ชันที่ทดสอบ (ไฟล์ทั้งไฟล์ต้องใช้หน้าจอจริง)
    const pick = name => { const i = src.indexOf('function ' + name + '('); assert.ok(i >= 0, name); let d = 0, j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) return src.slice(i, k + 1); } };
    const e = env();
    e.run(['opdBaseWarnText', 'opdPaintBaseWarn', 'opdSalesMissingReason'].map(pick).join('\n'));
    const bad = { id: 'S1', type: 'upsell', payType: 'จ่ายเต็ม', amountPaid: 15000, oldPrice: 3999, commissionBase: 15000, commissionNote: '' };
    const ok = { id: 'S2', type: 'crosssell', payType: 'จ่ายเต็ม', amountPaid: 500, oldPrice: 0, commissionBase: 500, commissionNote: '' };
    e.ctx.rows = [bad, ok];
    assert.deepEqual(JSON.parse(e.run('JSON.stringify(opdSalesMissingReason(rows).map(s => s.id))')), ['S1']);
    bad.commissionNote = '  ';
    assert.equal(e.run('opdSalesMissingReason(rows).length'), 1, 'ช่องว่างล้วนไม่นับเป็นเหตุผล');
    bad.commissionNote = 'ลูกค้าจองราคาโปรเก่า HR อนุมัติแล้ว';
    assert.equal(e.run('opdSalesMissingReason(rows).length'), 0);
    e.run('opdPaintBaseWarn(rows[0]); opdPaintBaseWarn(rows[1]);');
    assert.equal(e.el('sale-basewarn-S1').textContent, 'ยอดที่ได้ไม่ตรงกับที่ระบบคำนวณ (ระบบคิดได้ ฿11,001.00) — ใส่เหตุผลในหมายเหตุถึง HR');
    assert.equal(e.el('sale-basewarn-S1').style.display, '');
    assert.equal(e.el('sale-basewarn-S2').style.display, 'none');
    assert.match(src, /opdSalesMissingReason\(saleRows\)/, 'opdSubmit ต้องเรียกตรวจก่อนบันทึก');
  });
  await check('ตารางคัดกรองผู้ตรวจ: ป้ายแดง "ไม่ตรงสูตร: ระบบคิด ฿X" ในช่องยอดที่ได้ · ยอดเงินยังเป็นยอดที่ยืนยัน', () => {
    const e = env(['js/modules/audit.js']);
    e.ctx.bills = [{ id: 'B1', bill_date: '2026-11-13', branch_name: 'พิษณุโลก', customer_name: 'ก', status: 'รอตรวจสอบ', services: [], sales: [
      { sale_type: 'upsell', old_program_name: 'Botox 50u', old_price: 3999, new_program_name: 'Botox 100u', new_price: 15000, pay_type: 'จ่ายเต็ม', amount_paid: 15000, commission_base: 15000, commission_pct: 3, commission_amt: 450 },
      { sale_type: 'crosssell', new_program_name: 'Filler', new_price: 5000, pay_type: 'จ่ายเต็ม', amount_paid: 5000, commission_base: 5000, commission_pct: 2, commission_amt: 100 }] }];
    const rows = JSON.parse(e.run('JSON.stringify(audCommissionRows(bills))'));
    assert.deepEqual(rows.map(r => r.baseWarn), ['ไม่ตรงสูตร: ระบบคิด ฿11,001.00', '']);
    assert.deepEqual(rows.map(r => r.base), [15000, 5000]);
    const html = e.run('audOPDRow(audCommissionRows(bills)[0], 0)');
    assert.match(html, /aud-cm-mismatch[^>]*>ไม่ตรงสูตร: ระบบคิด ฿11,001\.00</);
  });
  await check('ผลงานของฉัน: แถวขายมีป้ายไม่ตรงสูตร · มัดจำรออนุมัติแก้ไขขึ้นป้าย · เมนูขอแก้ไขเปิดฟอร์มมัดจำ', () => {
    const e = env(['js/modules/summary-layout.js'], { rowMenu: items => 'MENU:' + items.map(i => i[1] + '=' + i[2]).join('|'), mineAskCancel() {} });
    e.run(`historyRemote = { sales: [{ billId: 'B1', type: 'upsell', payType: 'จ่ายเต็ม', amountPaid: 15000, oldPrice: 3999, commissionBase: 15000, commissionAmt: 450, newProgram: 'Botox' }], services: [] };
      histGetBills = () => [{ id: 'B1', date: '2026-11-14', branch: 'พิษณุโลก', customerName: 'ก', status: 'รอตรวจสอบ' }];
      summaryDeposits = [
        { id: 'D1', deposit_date: '2026-11-14', branch_name: 'พิษณุโลก', customer_name: 'ข', deposit_amount: 500, commission_amt: 15, payment_status: 'รอตรวจสอบ', commission_status: 'รอตรวจสอบ' },
        { id: 'D2', deposit_date: '2026-11-14', branch_name: 'พิษณุโลก', customer_name: 'ค', deposit_amount: 500, payment_status: 'ยืนยันแล้ว', commission_status: 'รอตรวจสอบ', edit_status: 'รออนุมัติ' },
        { id: 'D3', deposit_date: '2026-11-14', branch_name: 'พิษณุโลก', customer_name: 'ง', deposit_amount: 500, payment_status: 'เชื่อม OPD แล้ว', linked_bill_id: 'B9' },
        { id: 'D4', deposit_date: '2026-11-14', branch_name: 'พิษณุโลก', customer_name: 'จ', deposit_amount: 500, payment_status: 'ยืนยันแล้ว', commission_status: 'อนุมัติแล้ว' }];`);
    const rows = e.run('sumRows()');
    const sale = rows.find(r => r.source === 'อัพเซลส์');
    assert.equal(sale.warn, 'ไม่ตรงสูตร: ระบบคิด ฿11,001.00');
    assert.equal(sale.base, 15000);
    const dep = id => rows.find(r => r.id === id);
    assert.equal(dep('D2').status, 'รออนุมัติแก้ไข');
    assert.equal(e.run(`sumDepositMenu(sumRows().find(r => r.id === 'D1'))`), "MENU:ขอแก้ไข=depEditOpen('D1')|ยกเลิก=mineAskCancel('deposit','D1')");
    assert.match(e.run(`sumDepositMenu(sumRows().find(r => r.id === 'D2'))`), /รอผู้ตรวจอนุมัติการแก้ไข/);
    assert.equal(e.run(`sumDepositMenu(sumRows().find(r => r.id === 'D3'))`), '', 'เชื่อมบิลแล้ว แก้เองไม่ได้');
    assert.equal(e.run(`sumDepositMenu(sumRows().find(r => r.id === 'D4'))`), "MENU:ขอแก้ไข=depEditOpen('D4')", 'ยืนยันเงินแล้วก็ขอแก้ได้ แต่ยกเลิกเองไม่ได้');
    assert.match(e.run(`sumCard(sumRows().find(r => r.source === 'อัพเซลส์'), '')`), /sum-cm-mismatch[^>]*>ไม่ตรงสูตร: ระบบคิด ฿11,001\.00/);
  });
  await check('ฟอร์มขอแก้ไขมัดจำ: ส่งข้อมูลใหม่ + เหตุผล ไป submit_deposit_edit · ไม่มีเหตุผล = ไม่ส่ง · กลับหน้าผลงานของฉัน', async () => {
    const e = env(['js/modules/deposits.js'], { rpcData: (name) => name === 'get_my_deposit'
      ? { id: 'D1', deposit_no: 'DEP-1', branch_name: 'พิษณุโลก', program_name: 'Botox', payment_status: 'รอตรวจสอบ' } : { request_id: 'R1' } });
    await e.run(`depEditOpen('D1', '[เทียบกับ ERP] ยอดผิด')`);
    assert.deepEqual(e.navs, ['deposit']);
    assert.equal(e.run('depEditState.reason'), '[เทียบกับ ERP] ยอดผิด');
    const set = (id, v) => { e.el(id).value = v; };
    set('dep-date', '2026-11-13'); set('dep-branch', 'แม่สอด'); set('dep-customer', ' ลูกค้า ก '); set('dep-channel', 'LINE'); set('dep-amount', '800');
    set('dep-package-price', '3000'); set('dep-payment-method', 'กสิกร 1'); set('dep-note', '');
    e.el('dep-program').value = 'P1'; e.el('dep-program').selectedIndex = 0; e.el('dep-program').options = [{ text: ' Botox 100u ' }];
    e.el('dep-edit-reason').value = '';
    await e.run('depDoSubmitEdit()');
    assert.ok(!e.calls.some(c => c.name === 'submit_deposit_edit'), 'ไม่มีเหตุผล ต้องไม่ส่ง');
    e.el('dep-edit-reason').value = 'ใส่ยอดผิด';
    await e.run('depDoSubmitEdit()');
    const c = e.calls.find(x => x.name === 'submit_deposit_edit');
    assert.ok(c, 'ต้องเรียก submit_deposit_edit');
    assert.equal(c.args.p_deposit_id, 'D1'); assert.equal(c.args.p_reason, 'ใส่ยอดผิด');
    assert.deepEqual(JSON.parse(JSON.stringify(c.args.p_payload)), { deposit_date: '2026-11-13', branch_name: 'แม่สอด', customer_name: 'ลูกค้า ก', customer_phone: '', hn: '', channel: 'LINE',
      program_name: 'Botox 100u', package_price: 3000, deposit_amount: 800, payment_method: 'กสิกร 1', appointment_date: null, is_surgery: false, note: '', images: [] });
    assert.deepEqual(e.navs, ['deposit', 'history']);
    assert.equal(e.run('depEditState'), null);
  });
  await check('เปิดฟอร์มขอแก้ไข: มัดจำที่เชื่อมบิลแล้ว/ยกเลิกแล้ว = ไม่เปิด บอกเหตุผล', async () => {
    for (const d of [{ id: 'D9', linked_bill_id: 'B1' }, { id: 'D9', commission_status: 'ยกเลิก' }, { id: 'D9', payment_status: 'คืนเงินแล้ว' }]) {
      const e = env(['js/modules/deposits.js'], { rpcData: () => d });
      await e.run(`depEditOpen('D9')`);
      assert.deepEqual(e.navs, []);
      assert.equal(e.run('depEditState'), null);
      assert.ok(e.notices.length);
    }
  });
  await check('ผู้ตรวจ: ส่วนคำขอแก้ไขมัดจำ แสดงช่องที่เปลี่ยน · ไม่อนุมัติต้องมีเหตุผล · เรียก decide_deposit_edit', async () => {
    const e = env(['js/modules/audit.js']);
    e.ctx.r = { old_payload: { deposit_amount: 500, branch_name: 'พิษณุโลก', note: null, is_surgery: false, commission_amt: 15 },
                new_payload: { deposit_amount: 800, branch_name: 'พิษณุโลก', note: '', is_surgery: true, commission_amt: 24 } };
    assert.deepEqual(JSON.parse(e.run('JSON.stringify(audDepEditChanges(r).map(c => [c.label, c.from, c.to]))')),
      [['ศัลยกรรม', 'ไม่ใช่', 'ใช่'], ['ยอดมัดจำ', '฿500', '฿800'], ['ค่าคอม', '฿15', '฿24']]);
    e.run(`audDoDeclineDepEdit('R1')`);
    assert.ok(!e.calls.some(c => c.name === 'decide_deposit_edit'), 'ไม่มีเหตุผล ต้องไม่ส่ง');
    e.el('aud-dep-decline-note').value = 'ยอดเดิมถูกแล้ว';
    e.run(`audDoDeclineDepEdit('R1')`);
    await new Promise(r => setImmediate(r));
    const c = e.calls.find(x => x.name === 'decide_deposit_edit');
    assert.deepEqual([c.args.p_request_id, c.args.p_approve, c.args.p_note], ['R1', false, 'ยอดเดิมถูกแล้ว']);
  });
  await check('หน้าเทียบกับ ERP: "ฉันส่งผิดเอง" ของมัดจำตัวเอง → เปิดฟอร์มขอแก้ไขมัดจำ (ของคนอื่น/บิล = ไม่เปิด)', () => {
    const e = env(['js/modules/erp-compare-page.js']);
    e.run(`cmpState.data = { me: { id: 'u1' } };`);
    assert.equal(e.run(`cmpOwnDepositId({ staff_user_id: 'u1', cs: [{ deposit_id: 'D1' }] })`), 'D1');
    assert.equal(e.run(`cmpOwnDepositId({ staff_user_id: 'u2', cs: [{ deposit_id: 'D1' }] })`), null);
    assert.equal(e.run(`cmpOwnDepositId({ staff_user_id: 'u1', cs: [{ bill_id: 'B1' }] })`), null);
    const src = fs.readFileSync(path.join(repo, 'js/modules/erp-compare-page.js'), 'utf8');
    assert.match(src, /depEditOpen\(depId, '\[เทียบกับ ERP\] ' \+ note\)/);
  });
  await check('เมนู "รายงานผลงานพนักงาน" ย้ายมาเมนูหลัก (ไม่อยู่ใน Audit Zone) · ชื่อหน้าเดิม', () => {
    const src = fs.readFileSync(path.join(repo, 'js/app.js'), 'utf8');
    assert.match(src, /routes: \['home', 'opd', 'deposit', 'history', 'erp_compare', 'reports', 'gallery'\]/);
    assert.match(src, /label: 'Audit Zone', back: true, routes: \['audit_dashboard', 'audit', 'handfee_daily', 'balance'\]/);
  });

  for (const r of results) console.log(r.status, r.name, r.detail ? '\n   ' + r.detail : '');
  const f = results.filter(r => r.status === 'FAIL').length;
  console.log(`\n${results.length - f} PASS / ${f} FAIL`);
  process.exitCode = f ? 1 : 0;
})();
