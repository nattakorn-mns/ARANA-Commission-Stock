// ตรวจตรรกะล้วนของรอบ "ฟอร์มคลัง รูป แจ้งเตือนไลน์" (คุณออม 14/11, SQL ไฟล์ 31) — รันใน Node VM ไม่แตะฐานข้อมูลจริง
// Run: node tests/stock-forms-1114.test.cjs .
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
    currentUser: { id: 'test-user', role: 'Frontdesk', name: 'ณัฎฐากร ทดสอบ', nickname: 'ออม' }, currentBranch: 'แม่สอด',
    formatCurrency: n => String(n), formatDate: x => x, statusBadge: x => x,
    todayISO: () => '2026-11-14', openModal() {}, closeModalDirect() {},
    setTimeout() {}, clearTimeout() {}, ...extra });
  const run = s => vm.runInContext(s, ctx);
  for (const file of ['js/db.js', ...files]) run(fs.readFileSync(path.join(repo, file), 'utf8'));
  return { ctx, run, el, calls, notices };
}
async function check(name, fn) { try { await fn(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.message }); } }

(async () => {
  await check('ข้อความบนรูป: วันที่ พ.ศ. + เวลาไทย · ชื่อเล่น / สาขา · ประเภทใบ', () => {
    const e = env(['js/stock-camera.js']);
    // 2026-11-14 07:05 UTC = 14:05 เวลาไทย
    const lines = e.run("StockCam.stampLines({ at: new Date('2026-11-14T07:05:00Z'), user: { name: 'ณัฎฐากร ทดสอบ', nickname: 'ออม' }, branch: 'แม่สอด', kind: 'transfer' })");
    assert.deepEqual([...lines], ['14/11/2569 14:05 · ออม', 'แม่สอด · โอนออก']);
    // หลังเที่ยงคืนไทย ยังเป็นวันใหม่ตามเวลาไทย
    assert.equal(e.run("StockCam.thaiStamp(new Date('2026-11-14T17:30:00Z'))"), '15/11/2569 00:30');
    // ไม่มีชื่อเล่น → ชื่อจริงคำแรก
    assert.equal(e.run("StockCam.staffLabel({ name: 'ภาคภูมิ ใจดี', nickname: '' })"), 'ภาคภูมิ');
    assert.equal(e.run("StockCam.stampLines({ at: new Date('2026-11-14T07:05:00Z'), user: null, branch: '', kind: 'receive' })[1]"), '- · รับโอน');
  });

  await check('ลายนิ้วมือรูป (dHash) + ระยะห่าง + หารูปซ้ำในใบ', () => {
    const e = env(['js/stock-camera.js']);
    // แต่ละแถวค่าลดลงซ้ายไปขวา → ทุกบิตเป็น 1
    e.ctx.down = Array.from({ length: 72 }, (_, i) => 100 - (i % 9));
    e.ctx.up = Array.from({ length: 72 }, (_, i) => i % 9);
    assert.equal(e.run('StockCam.dHashFromGray(down)'), 'ffffffffffffffff');
    assert.equal(e.run('StockCam.dHashFromGray(up)'), '0000000000000000');
    assert.equal(e.run('StockCam.dHashFromGray([1,2,3])'), null);
    assert.equal(e.run("StockCam.hamming('ffffffffffffffff', '0000000000000000')"), 64);
    assert.equal(e.run("StockCam.hamming('a1b2c3d4e5f60718', 'a1b2c3d4e5f60718')"), 0);
    assert.equal(e.run("StockCam.hamming('a1b2c3d4e5f60718', 'a1b2c3d4e5f60719')"), 1);
    assert.equal(e.run("StockCam.hamming('xyz', 'a1b2c3d4e5f60718')"), 64);
    e.ctx.list = [{ id: 'p1', hash: '0f0f0f0f0f0f0f0f' }, { id: 'p2', hash: 'a1b2c3d4e5f60718' }];
    assert.equal(e.run("StockCam.findDup('a1b2c3d4e5f6071f', list)"), 1, 'ต่าง 3 บิต ต้องนับว่าซ้ำ');
    assert.equal(e.run("StockCam.findDup('a1b2c3d4e5f6f8e7', list)"), -1, 'ต่างมาก ไม่ซ้ำ');
    assert.equal(e.run("StockCam.findDup('a1b2c3d4e5f60718', list, 'p2')"), -1, 'ไม่เทียบกับตัวเอง');
    assert.equal(e.run("StockCam.findDup('0000000000000000', [{ id: 'x', hash: '0000000000000000' }])"), -1, 'รูปมืดทั้งรูปไม่นับ');
  });

  await check('ย้อนหลัง N วัน: วันที่ในใบ เทียบวันที่กดบันทึก (เวลาไทย)', () => {
    const e = env(['js/stock-camera.js']);
    assert.equal(e.run("StockCam.backdateDays('2026-11-12', '2026-11-14T03:00:00Z')"), 2);
    assert.equal(e.run("StockCam.backdateDays('2026-11-14', '2026-11-14T03:00:00Z')"), 0);
    // 23:30 UTC วันที่ 13 = 06:30 วันที่ 14 เวลาไทย
    assert.equal(e.run("StockCam.backdateDays('2026-11-13', '2026-11-13T23:30:00Z')"), 1);
    assert.equal(e.run("StockCam.backdateDays('', '2026-11-14T03:00:00Z')"), 0);
    assert.equal(e.run("StockCam.backdateDays('2026-11-15', '2026-11-14T03:00:00Z')"), 0);
  });

  await check('ข้อความสั้นแจ้งสต๊อก: ตรงรูปแบบที่คุณออมให้ ไม่แสดงหัวข้อที่ว่าง', () => {
    const e = env(['js/notify-templates.js']);
    const text = e.run(`stockShortNoticeText({ date: '2026-11-14', branches: [{ branch: 'แม่สอด',
      out: [{ name: stockNoticeName('ณัฎฐากร ทดสอบ', 'ออม'), count: 5 }, { name: stockNoticeName('ภาคภูมิ ใจดี', 'เจน'), count: 2 }],
      transfer: [{ name: 'ณัฎฐากร(ออม)', count: 2, to: 'พิษณุโลก' }], in: [], receive: [] }], links: ['L1', 'L2'] })`);
    assert.equal(text, '14/11/2026\nสาขาแม่สอด\n\nเบิกของใช้ทั่วไป\nณัฎฐากร(ออม) 5 รายการ\nภาคภูมิ(เจน) 2 รายการ\n\nโอนข้ามสาขา\nณัฎฐากร(ออม) 2 รายการ → พิษณุโลก\n\nลิ้งรูป\nL1\nL2');
    const inRoom = e.run(`stockShortNoticeText({ date: '2026-11-14', branches: [{ branch: 'พิษณุโลก', in: [{ name: 'สมใจ(ใจ)', count: 3 }], receive: [{ name: 'สมใจ(ใจ)', count: 1, from: 'แม่สอด' }] }] })`);
    assert.equal(inRoom, '14/11/2026\nสาขาพิษณุโลก\n\nรับเข้า\nสมใจ(ใจ) 3 รายการ\n\nรับโอน\nสมใจ(ใจ) 1 รายการ จากแม่สอด');
    assert.equal(e.run("stockShortNoticeText({ date: '2026-11-14', branches: [{ branch: 'แม่สอด', out: [] }] })"), '', 'ไม่มีใบ = ไม่ส่ง');
    assert.equal(e.run("stockNoticeName('สมชาย', '')"), 'สมชาย');
    assert.equal(e.run("stockNoticeName('', 'บี')"), 'บี');
  });

  await check('ส่งใบเบิก: ไม่ถาม "ใช้ในส่วนไหน" (ส่งค่าว่าง) + ส่งลายนิ้วมือรูปไปด้วย', async () => {
    const e = env(['js/stock-camera.js', 'js/modules/inventory.js']);
    e.ctx.sb.rpc = async (name, args) => { e.calls.push({ name, args }); return { data: name === 'list_my_stock_requests' ? [] : { request_id: 'X' }, error: null }; };
    e.el('inv-date').value = '2026-11-13';
    e.run("invRows=[{productCode:'P1',qty:1}]; invPhotos=[{id:'a',data:'test-image',hash:'a1b2c3d4e5f60718'},{id:'b',data:'test-image-2'}]; invReset=()=>{};");
    await e.run('invSubmit(true)');
    const save = e.calls.find(c => c.args && c.args.p_action === 'save_stock_request');
    assert.ok(save, 'ไม่ได้บันทึก');
    assert.equal(save.args.p_payload.p_source, null);
    assert.equal(save.args.p_payload.p_log_date, '2026-11-13');
    assert.deepEqual([...save.args.p_payload.p_photo_hashes], ['a1b2c3d4e5f60718', null]);
  });

  await check('รับโอน: ส่งวันที่รับจริง + ลายนิ้วมือ · ฐานข้อมูลยังไม่รันไฟล์ 31 → ส่งแบบเดิมได้', async () => {
    const e = env();
    await e.run("DB.receiveTransferSupabase('T1', [{ product_code: 'P1', qty: 1 }], ['storage:x'], 'ok', { receiveDate: '2026-11-13', photoHashes: ['a1b2c3d4e5f60718'] })");
    assert.equal(e.calls.length, 1);
    assert.equal(e.calls[0].args.p_receive_date, '2026-11-13');
    assert.deepEqual([...e.calls[0].args.p_photo_hashes], ['a1b2c3d4e5f60718']);
    const old = env();
    old.ctx.sb.rpc = async (name, args) => { old.calls.push({ name, args }); return args.p_receive_date ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } } : { data: true, error: null }; };
    await old.run("DB.receiveTransferSupabase('T1', [], ['x'], '', { receiveDate: '2026-11-13' })");
    assert.equal(old.calls.length, 2);
    assert.equal(old.calls[1].args.p_receive_date, undefined);
  });

  await check('บันทึกร่างอัตโนมัติ: ฟอร์มว่างไม่สร้างร่าง · มีแต่รูปก็เป็นร่างได้ · ไม่เด้งข้อความ', async () => {
    const e = env(['js/modules/inventory.js', 'js/drafts.js'], { navigate() {}, confirmDialog() {}, setInterval() {}, Photos: undefined });
    e.ctx.sb.rpc = async (name, args) => { e.calls.push({ name, args }); return { data: name === 'save_staff_draft' ? { id: 'D1' } : [], error: null }; };
    e.run("invTab='out'; invRows=[{id:'r1',productCode:'',qty:1}]; invPhotos=[];");
    await e.run('invSaveDraft(true)');
    assert.equal(e.calls.filter(c => c.name === 'save_staff_draft').length, 0, 'ฟอร์มว่างไม่ควรบันทึกร่าง');
    e.run("invPhotos=[{id:'cam_1',data:'data:image/jpeg;base64,AAA',hash:'a1b2c3d4e5f60718',cam:true}];");
    await e.run('invSaveDraft(true)');
    const saves = e.calls.filter(c => c.name === 'save_staff_draft');
    assert.equal(saves.length, 1);
    assert.match(saves[0].args.p_title, /มีแต่รูป/);
    assert.equal(saves[0].args.p_payload.photos[0].data, 'data:image/jpeg;base64,AAA', 'รูปจากกล้องไม่ต้องย่อซ้ำ');
    assert.equal(e.notices.length, 0, 'ร่างอัตโนมัติไม่ควรเด้งข้อความ');
    await e.run('invSaveDraft(true)');
    assert.equal(e.calls.filter(c => c.name === 'save_staff_draft').length, 1, 'ไม่มีอะไรเปลี่ยน ไม่ต้องบันทึกซ้ำ');
  });

  const fail = results.filter(r => r.status === 'FAIL');
  results.forEach(r => console.log(`${r.status} ${r.name}${r.detail ? ' — ' + r.detail : ''}`));
  console.log(`\n${results.length - fail.length} PASS / ${fail.length} FAIL`);
  if (fail.length) process.exitCode = 1;
})();
