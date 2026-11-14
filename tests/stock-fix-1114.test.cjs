// ตรวจตรรกะล้วนของรอบ "ขอแก้ไขใบสต๊อกหลังอนุมัติ" + "ร่างอัตโนมัติโหลดน้อยลง" (คุณออม 14/11, SQL ไฟล์ 35) — รันใน Node VM ไม่แตะฐานข้อมูลจริง
// Run: node tests/stock-fix-1114.test.cjs .
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const repo = path.resolve(process.argv[2] || '.');
const results = [];
function env(files = [], extra = {}) {
  const elements = new Map(), calls = [], notices = [], timers = [];
  const el = id => {
    if (!elements.has(id)) elements.set(id, { value: '', innerHTML: '', textContent: '', style: {}, dataset: {}, checked: false, disabled: false, hidden: false,
      classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });
    return elements.get(id);
  };
  const listeners = {};
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} }, Date, Map, Set, Math, JSON, Promise, Intl,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => JSON.stringify({ token: 'test-only' }), removeItem() {} },
    sb: { rpc: async (name, args) => { calls.push({ name, args }); return { data: name === 'save_staff_draft' ? { id: 'D1' } : [], error: null }; } },
    document: { getElementById: el, querySelector: () => null, querySelectorAll: () => [], hidden: false,
      addEventListener: (t, f) => { (listeners[t] ||= []).push(f); }, removeEventListener() {}, createElement: () => el('created'), head: { appendChild() {} }, body: { appendChild() {} } },
    window: { addEventListener: (t, f) => { (listeners['w:' + t] ||= []).push(f); } }, lucide: { createIcons() {} }, Toast: { show: (...x) => notices.push(x) },
    currentUser: { id: 'test-user', role: 'Frontdesk', name: 'ทดสอบ', nickname: 'เอ' }, currentBranch: 'แม่สอด',
    formatCurrency: n => String(n), formatDate: x => x, statusBadge: x => x, navigate() {}, confirmDialog() {}, buildSS: () => '', parseQty: Number,
    todayISO: () => '2026-11-14', openModal() {}, closeModalDirect() {},
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout() {}, setInterval() {}, ...extra });
  const run = s => vm.runInContext(s, ctx);
  for (const file of ['js/db.js', ...files]) run(fs.readFileSync(path.join(repo, file), 'utf8'));
  return { ctx, run, el, calls, notices, timers, listeners };
}
async function check(name, fn) { try { await fn(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.message }); } }

const oldOut = { branch: 'พิษณุโลก', log_date: '2026-11-12', requester_name: 'เอ', lines: [{ product_code: 'P1', product_name: 'ยา A', unit: 'ชิ้น', qty: 5 }] };

(async () => {
  await check('diff: รวมตามรหัส · เดิม/ใหม่/ส่วนต่าง · สินค้าที่เลือกผิดขึ้นทั้ง 2 ฝั่ง', () => {
    const e = env(['js/stock-fix.js']);
    const d = e.run(`StockFix.diff([{product_code:'P1',product_name:'ยา A',unit:'ชิ้น',qty:3},{product_code:'P1',qty:2},{product_code:'P2',product_name:'วัสดุ B',unit:'ซีซี',qty:1}],
                                   [{product_code:'P1',qty:4},{product_code:'P3',product_name:'ของ C',qty:2}])`);
    const by = Object.fromEntries(d.map(x => [x.code, x]));
    assert.deepEqual([by.P1.old, by.P1.new, by.P1.delta], [5, 4, -1]);
    assert.deepEqual([by.P2.old, by.P2.new, by.P2.delta], [1, 0, -1]);
    assert.deepEqual([by.P3.old, by.P3.new, by.P3.delta], [0, 2, 2]);
    assert.equal(by.P1.name, 'ยา A'); assert.equal(by.P1.unit, 'ชิ้น');
    assert.equal(e.run(`StockFix.diff([{product_code:'P1',qty:0.1},{product_code:'P1',qty:0.2}], [{product_code:'P1',qty:0.3}])[0].delta`), 0, 'ทศนิยมไม่เพี้ยน');
  });

  await check('preview: ยังไม่ส่ง ERP / ส่งแล้ว / คีย์มือ / ยกเลิกทั้งใบ', () => {
    const e = env(['js/stock-fix.js']);
    const c = (stage, action = 'edit', pl = { p_lines: [{ product_code: 'P1', qty: 3 }] }) => JSON.stringify({ kind: 'out', action, stage, old: oldOut, payload: pl });
    assert.equal(e.run(`StockFix.preview(${c('S2')})`), 'คืนเบิกใช้เดิม ยา A 5 ชิ้น → ตัดใหม่ ยา A 3 ชิ้น · ERP: ยกเลิกใบเดิมแล้วส่งใบใหม่ อัตโนมัติ');
    assert.match(e.run(`StockFix.preview(${c('S1')})`), /ใบเดิมยังไม่ได้ส่ง · ใบใหม่รอส่งตามปกติ$/);
    assert.match(e.run(`StockFix.preview(${c('S2M')})`), /คีย์มือ — ต้องยกเลิกใน ERP ด้วยมือ แล้วค่อยส่งใบใหม่$/);
    assert.equal(e.run(`StockFix.preview(${c('S1', 'cancel', {})})`), 'คืนเบิกใช้เดิม ยา A 5 ชิ้น · ไม่มีใบใหม่ · ERP: ใบเดิมยังไม่ได้ส่ง ไม่ต้องทำอะไร');
    assert.equal(e.run(`StockFix.preview(${c('BLOCK:ใบนี้ปลายทางนับแล้ว')})`), 'ยังอนุมัติไม่ได้: ใบนี้ปลายทางนับแล้ว');
  });

  await check('preview: วันที่/สาขา/คนเบิกที่เปลี่ยน · META ไม่แตะสต๊อก', () => {
    const e = env(['js/stock-fix.js']);
    const c = { kind: 'out', action: 'edit', stage: 'META', old: oldOut, payload: { p_lines: [{ product_code: 'P1', qty: 5 }], p_log_date: '2026-11-12' },
      requester_old: 'u1', requester_old_name: 'เอ', requester_new: 'u2', requester_new_name: 'ดี', requester_reason: 'ดีเบิกจริง' };
    assert.equal(e.run(`StockFix.preview(${JSON.stringify(c)})`), 'จำนวนเท่าเดิม — ไม่แตะสต๊อก · คนเบิก เอ → ดี เพราะ ดีเบิกจริง · ERP: ไม่ต้องทำอะไร');
    const c2 = { ...c, stage: 'S1', requester_new: null, requester_new_name: null, payload: { p_lines: [{ product_code: 'P1', qty: 5 }], p_log_date: '2026-11-10', p_branch_name: 'แม่สอด' } };
    assert.match(e.run(`StockFix.preview(${JSON.stringify(c2)})`), /วันที่ 12\/11\/2026 → 10\/11\/2026 · สาขา พิษณุโลก → แม่สอด/);
  });

  await check('preview: ใบโอนที่ปลายทางรับแล้ว → ใบโอนกลับ / เปลี่ยนปลายทาง = โอนกลับทั้งหมด + โอนใหม่', () => {
    const e = env(['js/stock-fix.js']);
    const old = { branch: 'พิษณุโลก', to_branch: 'แม่สอด', log_date: '2026-11-12', erp_sent: true,
      lines: [{ product_code: 'P1', product_name: 'ยา A', unit: 'ชิ้น', qty: 5, qty_received: 5 }] };
    const c = { kind: 'transfer', action: 'edit', stage: 'S3T', old, payload: { p_lines: [{ product_code: 'P1', qty: 3 }] } };
    assert.equal(e.run(`StockFix.preview(${JSON.stringify(c)})`),
      'ปลายทางรับของแล้ว ใบเดิมไม่ถูกแก้ · ทำใบโอนกลับ แม่สอด→พิษณุโลก ยา A 2 ชิ้น (รับครบในตัว) · ERP: ส่งใบโอนกลับ/โอนเพิ่มให้อัตโนมัติ');
    const c2 = { ...c, payload: { p_lines: [{ product_code: 'P1', qty: 5 }], p_to_branch_name: 'กำแพงเพชร' } };
    const t2 = e.run(`StockFix.preview(${JSON.stringify(c2)})`);
    assert.match(t2, /ทำใบโอนกลับ แม่สอด→พิษณุโลก ยา A 5 ชิ้น/); assert.match(t2, /ทำใบโอนเพิ่ม พิษณุโลก→กำแพงเพชร ยา A 5 ชิ้น/);
  });

  await check('preview: แก้จำนวนรับโอน · ส่ง ERP แล้วต้องปรับยอดด้วยมือ', () => {
    const e = env(['js/stock-fix.js']);
    const c = { kind: 'receive', action: 'edit', stage: 'S3R', old: { branch: 'แม่สอด', erp_sent: true, lines: [{ product_code: 'P1', product_name: 'ยา A', unit: 'ชิ้น', qty: 5 }] },
      payload: { p_lines: [{ product_code: 'P1', qty: 4 }] } };
    assert.equal(e.run(`StockFix.preview(${JSON.stringify(c)})`),
      'แก้จำนวนรับโอน ยา A 5 → 4 (สต๊อกสาขาแม่สอด ลดตามส่วนต่าง) · ERP: ส่งใบรับโอนไปแล้ว — ต้องปรับยอดใน ERP ด้วยมือ (ระบบบอกว่าต้องคีย์อะไร)');
  });

  await check('ใบของฉัน: เมนู ขอแก้ไข/ขอยกเลิก เฉพาะใบที่อนุมัติแล้ว · มีคำขอค้าง = ยกเลิกคำขอ · รับโอนยกเลิกไม่ได้', () => {
    const e = env(['js/stock-fix.js']);
    const labels = r => JSON.parse(e.run(`JSON.stringify(StockFix.mineMenu(${JSON.stringify(r)}).map(x => x[1]))`));
    assert.deepEqual(labels({ request_id: 'a', kind: 'out', correctable: true }), ['ขอแก้ไข', 'ขอยกเลิกใบนี้']);
    assert.deepEqual(labels({ request_id: 'a', kind: 'receive', correctable: true }), ['ขอแก้ไข']);
    assert.deepEqual(labels({ request_id: 'a', kind: 'out', correctable: false }), []);
    assert.deepEqual(labels({ request_id: 'a', kind: 'out', correctable: true, correction: { id: 'c1', status: 'รออนุมัติแก้ไข' } }), ['ยกเลิกคำขอแก้ไข']);
    assert.match(e.run(`StockFix.mineBadge({ correction_note: 'แก้ไขแทน เพราะ ลา' })`), /แก้ไขแทน เพราะ ลา/);
  });

  await check('รูป: อัปโหลดแล้วส่งแค่ที่อยู่รูป · ลิงก์แชร์รวมรูปที่อัปโหลดตอนส่ง · ดูเต็มจอใช้ที่อยู่รูปได้', () => {
    const e = env(['js/photos.js', 'js/stock-camera.js'], { MutationObserver: undefined });
    assert.equal(e.run(`StockCam.value({ data: 'data:image/jpeg;base64,A', ref: 'storage:out/1.jpg' })`), 'storage:out/1.jpg');
    assert.equal(e.run(`StockCam.value({ data: 'data:image/jpeg;base64,A' })`), 'data:image/jpeg;base64,A');
    assert.equal(e.run(`StockCam.src({ ref: 'storage:out/1.jpg' })`), 'storage:out/1.jpg');
    e.run(`Photos.lastStored = ['storage:out/2.jpg']`);
    assert.deepEqual(JSON.parse(e.run(`JSON.stringify(StockCam.sentMarkers(['storage:out/1.jpg', 'data:image/jpeg;base64,B']))`)), ['storage:out/1.jpg', 'storage:out/2.jpg']);
    assert.match(e.run(`StockCam.thumbsHtml([{ id: 'p1', ref: 'storage:out/1.jpg', old: true }], '', 'k')`), /src="storage:out\/1.jpg"[\s\S]*เดิม/);
    assert.doesNotMatch(e.run(`StockCam.thumbsHtml([{ id: 'p1', ref: 'storage:out/1.jpg' }], '', 'k')`), /photo-thumb-del/, 'ดูอย่างเดียว ไม่มีปุ่มลบ');
  });

  await check('ร่าง: รูปที่อัปโหลดแล้วไม่เก็บตัวรูป · ได้ที่อยู่รูปแล้วนับว่าเปลี่ยน · ร่างเก่าที่มีตัวรูปยังเปิดได้', async () => {
    const e = env(['js/photos.js', 'js/stock-camera.js', 'js/modules/inventory.js', 'js/drafts.js'], { MutationObserver: undefined });
    const packed = await e.run(`Drafts.packPhotos([{ id: 'c1', data: 'data:image/jpeg;base64,AAA', ref: 'storage:out/1.jpg', cam: true, _uploading: {} }])`);
    assert.equal(packed[0].data, undefined); assert.equal(packed[0].ref, 'storage:out/1.jpg'); assert.equal('_uploading' in packed[0], false);
    const a = e.run(`Drafts.sig({ photos: [{ id: 'c1', data: 'x' }] })`), b = e.run(`Drafts.sig({ photos: [{ id: 'c1', data: 'x', ref: 'storage:out/1.jpg' }] })`);
    assert.notEqual(a, b);
    const thumbs = await e.run(`Drafts.thumbs([{ id: 'c1', ref: 'storage:out/1.jpg' }])`);
    assert.deepEqual(JSON.parse(JSON.stringify(thumbs)), ['storage:out/1.jpg']);
    assert.match(e.run(`Drafts.thumbsHtml({ id: 'D1', thumbs: ['storage:out/1.jpg', 'data:image/jpeg;base64,Z'] })`), /data-photo="storage:out\/1.jpg"[\s\S]*src="data:image\/jpeg;base64,Z"/);
    // ร่างเก่า (ตัวรูปอยู่ในร่าง) เปิดกลับมา → รูปแสดงได้
    e.run(`Drafts.addCard = () => {}; Drafts.addButton = () => {}; invTab='out'; invDraftRestore({ rows: [{ id: 'r1', productCode: 'P1', qty: 1 }], photos: [{ id: 'old1', data: 'data:image/jpeg;base64,OLD' }], fields: {} })`);
    assert.equal(e.run('invPhotos[0].data'), 'data:image/jpeg;base64,OLD');
  });

  await check('ร่างอัตโนมัติ: รอ 20 วินาที · ออกจากหน้า/สลับแอป = บันทึกทันที · บันทึกแล้วไม่โหลดรายการร่างซ้ำ', async () => {
    const e = env(['js/photos.js', 'js/stock-camera.js', 'js/modules/inventory.js', 'js/drafts.js'], { MutationObserver: undefined });
    e.run(`invTab='out'; invRows=[{id:'r1',productCode:'P1',productName:'ยา A',qty:1}]; invPhotos=[];`);
    e.run('invAutoSave()');
    assert.equal(e.timers.at(-1).ms, 20000);
    assert.equal(e.calls.filter(c => c.name === 'save_staff_draft').length, 0, 'ยังไม่ครบเวลา ยังไม่ส่ง');
    e.ctx.document.hidden = true;
    (e.listeners.visibilitychange || []).forEach(f => f());
    for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
    assert.equal(e.calls.filter(c => c.name === 'save_staff_draft').length, 1, 'สลับแอป = บันทึกทันที');
    assert.equal(e.calls.filter(c => c.name === 'list_my_drafts').length, 0, 'ไม่โหลดรายการร่างซ้ำหลังบันทึกอัตโนมัติ');
    assert.equal(e.run('Drafts.list.length'), 1);
    e.run('Drafts.flushAuto()');
    assert.equal(e.calls.filter(c => c.name === 'save_staff_draft').length, 1, 'ไม่มีอะไรค้าง ไม่ส่งซ้ำ');
    assert.ok(!e.timers.some(t => t.ms === 10 * 60e3 && /refresh/.test(String(t.f))), 'ไม่มีตัวจับเวลาถามเซิร์ฟเวอร์ทุก 10 นาที');
  });

  await check('ฟอร์มขอแก้ไข: ต้องมีรูปใหม่ · ส่งเป็นคำขอ (ไม่บันทึกใบใหม่) พร้อมสาขา/วันที่/รายการ', async () => {
    let asked = null;
    const e = env(['js/photos.js', 'js/stock-camera.js', 'js/modules/inventory.js', 'js/drafts.js', 'js/stock-fix.js'], { MutationObserver: undefined });
    e.run(`StockFix.askReason = o => { globalThis.__asked = o; };`);
    e.run(`invTab='out'; Drafts.current = { id: null, kind: 'stock_out', correction: { requestId: 'R1', kind: 'out', branch: 'พิษณุโลก', logDate: '2026-11-12', oldImages: ['storage:out/a.jpg'] } };
           invFix = invFixCurrent(); invRows=[{id:'r1',productCode:'P1',productName:'ยา A',qty:3,note:''}];
           invPhotos=[{ id: 'o1', data: 'storage:out/a.jpg', old: true }];`);
    e.el('inv-date').value = '2026-11-12';
    await e.run('invSubmit()');
    assert.equal(e.run('globalThis.__asked'), undefined, 'ไม่มีรูปใหม่ ต้องไม่ส่ง');
    assert.match(String(e.notices.at(-1)[0]), /ถ่ายรูปใหม่/);
    e.run(`invPhotos.push({ id: 'c1', data: 'data:image/jpeg;base64,N', cam: true })`);
    await e.run('invSubmit()');
    asked = e.run('globalThis.__asked');
    assert.equal(asked.requestId, 'R1'); assert.equal(asked.branch, 'พิษณุโลก'); assert.equal(asked.date, '2026-11-12');
    assert.deepEqual(JSON.parse(JSON.stringify(asked.lines)), [{ product_code: 'P1', qty: 3, note: 'เบิกใช้', lot_no: null, expire_date: null }]);
    assert.equal(e.calls.filter(c => c.name === 'arana_app_rpc').length, 0, 'ไม่บันทึกใบใหม่');
  });

  const fail = results.filter(r => r.status === 'FAIL');
  results.forEach(r => console.log(`${r.status} ${r.name}${r.detail ? ' — ' + r.detail : ''}`));
  console.log(`\n${results.length - fail.length} PASS / ${fail.length} FAIL`);
  if (fail.length) process.exitCode = 1;
})();
