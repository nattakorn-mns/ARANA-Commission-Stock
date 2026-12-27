// (คุณออม 27/12) ลืมส่งภายในวัน: หน้าเทียบกับ ERP ไม่มีปุ่มขอแก้
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../js/modules/erp-compare-page.js'), 'utf8');
const run = (scope, it) => {
  const c = vm.createContext({ console, todayISO: () => '2026-12-28', cmpMoney: String, document: {}, window: {} });
  vm.runInContext(src + `;cmpState.data={scope:${JSON.stringify(scope)},me:{id:'u1'},reports:[]};globalThis.out=cmpActions(${JSON.stringify(it)},0,null)`, c);
  return c.out;
};
const erpOnly = (date) => ({ status: 'erp_only', staff_user_id: 'u1', fee_kind: 'ค่าคอม', date, cs: [], erp: [{}], key: 'k' });
test('เลยวัน: ล็อก ไม่มีปุ่ม', () => { const h = run('own', erpOnly('2026-12-27')); assert.match(h, /ลืมส่งภายในวัน ส่งย้อนหลังไม่ได้/); assert.doesNotMatch(h, /<button/); });
test('วันนี้ยังส่งเพิ่มได้', () => assert.match(run('own', erpOnly('2026-12-28')), /cmpSendMore/));
test('ก่อนเริ่มกติกาใช้ปุ่มเดิม', () => assert.match(run('own', erpOnly('2026-12-26')), /cmpOpenReport/));
test('ผู้ตรวจยังแจ้งแทนได้', () => assert.match(run('all', erpOnly('2026-12-27')), /cmpOpenReport/));
test('ส่งแล้วแต่ ERP ยังไม่ลง ขอแก้ได้ตามเดิม', () => assert.match(run('own', { ...erpOnly('2026-12-27'), status: 'cs_only', cs: [{ id: 'cs:service:1' }], erp: [] }), /แจ้งหน้าร้านให้ลง/));
