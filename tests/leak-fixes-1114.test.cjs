// ตรวจตรรกะฝั่งหน้าเว็บของรอบ "แก้รูรั่วสต๊อก" (คุณออม 14/11, SQL ไฟล์ 30) — รันใน Node VM ไม่แตะฐานข้อมูลจริง
// Run: node tests/leak-fixes-1114.test.cjs .
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const repo = path.resolve(process.argv[2] || '.');
const results = [];
function env(files = [], extra = {}) {
  const elements = new Map(), calls = [], notices = [], modals = [];
  const el = id => {
    if (!elements.has(id)) elements.set(id, { value: '', innerHTML: '', textContent: '', style: {}, checked: false, disabled: false, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {} });
    return elements.get(id);
  };
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, Date, Map, Set, Math, JSON, Promise,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => JSON.stringify({ token: 'test-only' }), removeItem() {} },
    sb: { rpc: async (name, args) => { calls.push({ name, args }); return { data: true, error: null }; } },
    document: { getElementById: el, querySelector: () => el('query'), querySelectorAll: () => [], addEventListener() {}, createElement: () => el('created'), head: { appendChild() {} } },
    window: { addEventListener() {} }, lucide: { createIcons() {} }, Toast: { show: (...x) => notices.push(x) },
    currentUser: { id: 'test-user', role: 'Admin' }, currentBranch: 'พิษณุโลก',
    formatCurrency: n => String(n), formatDate: x => x, typeBadge: x => x, statusBadge: x => x,
    todayISO: () => '2026-11-14', getWeekStart: () => '2026-11-10', openModal: html => modals.push(html), closeModalDirect() {},
    setTimeout() {}, clearTimeout() {}, ...extra });
  const run = s => vm.runInContext(s, ctx);
  for (const file of ['js/db.js', ...files]) run(fs.readFileSync(path.join(repo, file), 'utf8'));
  return { ctx, run, el, calls, notices, modals };
}
async function check(name, fn) { try { await fn(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.message }); } }

const slip = (o = {}) => ({ request_id: 'R1', kind: 'out', log_date: '2026-11-14', branch: 'พิษณุโลก', at: '2026-11-14T03:05:00Z', status: 'รอตรวจสอบ',
  cancelled: false, lines: [{ product_code: 'P1', qty: 1 }, { product_code: 'P2', qty: 2 }], others: [], ...o });

(async () => {
  await check('ข้อ 9: เจอใบซ้ำเมื่อ ประเภท+สาขา+วันที่+ชุดสินค้า ตรงกัน (ลำดับไม่สำคัญ)', () => {
    const e = env(['js/modules/inventory.js']);
    e.ctx.rows = [slip()];
    const hit = e.run("invFindSameSlip(rows, { kind: 'out', date: '2026-11-14', branch: 'พิษณุโลก', codes: ['P2', 'P1', 'P1'] })");
    assert.equal(hit && hit.request_id, 'R1');
  });
  await check('ข้อ 9: ไม่นับใบที่ยกเลิก / ตีกลับ / ใบที่กำลังแก้ / ต่างวัน / ต่างชุดสินค้า', () => {
    const e = env(['js/modules/inventory.js']);
    e.ctx.rows = [slip({ cancelled: true }), slip({ request_id: 'R2', status: 'ตีกลับ' }), slip({ request_id: 'R3' }), slip({ request_id: 'R4', log_date: '2026-11-13' }),
      slip({ request_id: 'R5', lines: [{ product_code: 'P1', qty: 1 }] })];
    assert.equal(e.run("invFindSameSlip(rows, { kind: 'out', date: '2026-11-14', branch: 'พิษณุโลก', codes: ['P1','P2'], excludeIds: ['R3'] })"), null);
    assert.equal(e.run("invFindSameSlip(true, { kind: 'out', date: '2026-11-14', branch: 'พิษณุโลก', codes: ['P1'] })"), null);
  });
  await check('ข้อ 9: มีใบซ้ำ → ถามก่อน ยังไม่บันทึก · กดยืนยัน (invSubmit(true)) → บันทึก', async () => {
    let asked = null;
    const e = env(['js/modules/inventory.js'], { confirmDialog: (msg, cb) => { asked = { msg, cb }; } });
    e.ctx.sb.rpc = async (name, args) => { e.calls.push({ name, args }); return { data: name === 'list_my_stock_requests' ? [slip()] : { request_id: 'X' }, error: null }; };
    e.el('inv-date').value = '2026-11-14'; e.el('inv-source').value = 'ทั่วไป';
    e.run("invRows=[{productCode:'P1',qty:1},{productCode:'P2',qty:2}]; invPhotos=[{data:'test-image'}]; invReset=()=>{};");
    await e.run('invSubmit()');
    assert.ok(asked && asked.msg.includes('มีใบเบิกใช้วันเดียวกัน สินค้าเดียวกัน บันทึกเมื่อ'), 'ไม่ได้ถาม');
    assert.equal(e.calls.filter(c => c.args && c.args.p_action === 'save_stock_request').length, 0, 'บันทึกไปก่อนถาม');
    await e.run('invSubmit(true)');
    assert.equal(e.calls.filter(c => c.args && c.args.p_action === 'save_stock_request').length, 1);
  });
  await check('ข้อ 3: แก้ใบเดิม = เรียก replace_my_stock_request ครั้งเดียว ไม่ยกเลิกแยก', async () => {
    const e = env();
    await e.run("DB.saveStockRequestSupabase({ requestId: 'NEW', branch: 'พิษณุโลก', moveType: 'OUT', date: '2026-11-14', lines: [], images: ['x'], replaceRequest: 'OLD' })");
    assert.deepEqual(e.calls.map(c => c.name), ['replace_my_stock_request']);
    assert.equal(e.calls[0].args.p_old_request_id, 'OLD');
    assert.equal(e.calls[0].args.p_payload.p_request_id, 'NEW');
    assert.equal(e.calls[0].args.p_session_token, 'test-only');
  });
  await check('ข้อ 7: ข้อความยอดติดลบ', () => {
    const e = env();
    assert.equal(e.run('DB.negativeStockText({ affected: 1, negative: [] })'), '');
    assert.equal(e.run("DB.negativeStockText({ negative: [{ product_name: 'ยา A', branch: 'แม่สอด', qty_on_hand: -2.5, unit: 'ซีซี' }] })"), 'ยอดคงเหลือติดลบ: ยา A (แม่สอด) -2.5 ซีซี');
  });
  await check('ข้อ 1: ถอยใบที่ส่ง ERP แล้ว ส่งเหตุผลไปกับคำสั่ง revert', async () => {
    let body = null;
    const e = env([], { SUPABASE_URL: 'https://x', SUPABASE_ANON_KEY: 'k', fetch: async (u, o) => { body = JSON.parse(o.body); return { json: async () => ({ ok: false, error: 'ERP: ใบนี้ปิดงวดแล้ว', stage: 'erp' }) }; } });
    await assert.rejects(e.run("DB.erpPushSupabase('R1', 'revert', 'อนุมัติผิด')"), err => err.stage === 'erp' && /ปิดงวด/.test(err.message));
    assert.equal(body.op, 'revert'); assert.equal(body.note, 'อนุมัติผิด');
  });
  await check('ข้อ 5: ผลเช็คสต๊อกของ Frontdesk ไม่บอก ตรง/ไม่ตรง', () => {
    const e = env(['js/modules/stockcard.js']);
    e.run("currentUser.role='Frontdesk'; wcRenderResult([{ code:'P1', name:'ยา A', unit:'', counted:3, system:null, isMatch:false }])");
    const html = e.el('wc-result-wrap').innerHTML;
    assert.ok(!html.includes('ไม่ตรง') && !html.includes('ตรงทั้งหมด'), html);
    assert.ok(html.includes('ผู้ตรวจ'));
  });

  for (const r of results) console.log(`${r.status} ${r.name}${r.detail ? '\n  ' + r.detail : ''}`);
  const failed = results.filter(r => r.status === 'FAIL').length;
  console.log(`\n${results.length - failed} PASS / ${failed} FAIL`);
  process.exitCode = failed ? 1 : 0;
})();
