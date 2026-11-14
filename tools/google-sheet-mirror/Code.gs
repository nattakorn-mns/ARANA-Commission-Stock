/**
 * ARANA Commission & Stock → กูเกิ้ลชีต แท็บใหม่ของระบบ C&S (คุณออม 14/11 รอบ 2)
 * วางโค้ดนี้ใน Apps Script ของชีต "ข้อมูลอัพเซลล์ (การตอบกลับ)" แล้ว Deploy เป็น Web app
 *   Execute as: Me · Who has access: Anyone
 * ระบบ C&S ส่งแถวมาให้ (ผ่าน Edge Function sheet-mirror) → สคริปต์นี้เขียนลง 2 แท็บใหม่ (สร้างให้เองถ้ายังไม่มี)
 *   "จากระบบ C&S"          ค่าคอม/ค่ามือ/มัดจำ ทุกรายการ (คอลัมน์เดียวกับตารางคัดกรองของผู้ตรวจ)
 *   "ยืนยันยอดรายวัน C&S"   ยอดที่พนักงานกดยืนยันรายวัน
 *
 * กติกา
 *  - ต้องมีรหัสลับ (Script Properties: CS_SECRET) ตรงกันทุกครั้ง ไม่ตรง = ไม่เขียนอะไรเลย
 *  - ไม่แตะแท็บเดิมเลย (การตอบแบบฟอร์ม / ตอบฟอร์ม CRM / Data / แท็บสาขา) — เขียนเฉพาะ 2 แท็บข้างบน
 *  - 1 รายการ = 1 แถว จับคู่ด้วยคอลัมน์ "เลขอ้างอิง C&S" — ส่งซ้ำ/แก้ไข/อนุมัติ/ยกเลิก = เขียนทับแถวเดิม (ไม่เพิ่มแถวซ้ำ)
 *  - หัวคอลัมน์ย้ายลำดับได้ / เพิ่มคอลัมน์ของตัวเองทางขวาได้ (สคริปต์หาคอลัมน์จากชื่อหัว และไม่แตะคอลัมน์ที่ไม่รู้จัก)
 *    แต่อย่าพิมพ์แก้ในคอลัมน์ของระบบ — รอบส่งถัดไป (อย่างช้าคืนนี้ 00:05) จะเขียนทับด้วยข้อมูลในระบบ
 *  - ล็อกสคริปต์ระหว่างเขียน กันสองคำขอเขียนพร้อมกัน
 */

// ---- ค่าตั้งต้น (เปลี่ยนได้ใน Script Properties โดยไม่ต้องแก้โค้ด: CS_SHEET_ID / CS_TAB_MAIN / CS_TAB_DAILY) ----
var CS_DEFAULTS = {
  CS_SHEET_ID: '151gIII5qADkg6c-3GroAoe0hIz2X05KXz44n8iQUxcM',   // ข้อมูลอัพเซลล์ (การตอบกลับ)
  CS_TAB_MAIN: 'จากระบบ C&S',
  CS_TAB_DAILY: 'ยืนยันยอดรายวัน C&S'
};
var CS_KEY_COL = 'เลขอ้างอิง C&S';
var CS_AT_COL = 'อัปเดตล่าสุด';
// ต้องตรงกับ supabase/functions/sheet-mirror/mapping.js (COLS / DAILY_COLS) — มีเทสต์ตรวจ
var CS_COLS = ['วันที่', 'สาขา', 'พนักงาน', 'ชื่อลูกค้า', 'จองมาโปร', 'จองราคา', 'ค่ามือ', 'ประเภท', 'การชำระ', 'รายการ',
  'ราคาเต็ม', 'ยอดที่ชำระ', 'ยอดที่ได้', '% ค่าคอม', 'ยอดเงินที่ได้', 'ช่องทาง', 'หมายเหตุ', 'สถานะ', CS_KEY_COL, CS_AT_COL];
var CS_DAILY_COLS = ['วันที่', 'สาขา', 'พนักงาน', 'ค่ามือ', 'อัพเซลส์', 'ขายเพิ่ม', 'ขายสินค้า', 'รวม', 'สถานะ', 'ส่งครั้งที่', CS_KEY_COL, CS_AT_COL];

function csProp(props, k) { return (props && props.getProperty(k)) || CS_DEFAULTS[k]; }

// ปลายทางของแถว → แท็บ + คอลัมน์มาตรฐาน
function csTarget(target, props) {
  if (target === 'cs') return { tab: csProp(props, 'CS_TAB_MAIN'), cols: CS_COLS };
  if (target === 'cs_daily') return { tab: csProp(props, 'CS_TAB_DAILY'), cols: CS_DAILY_COLS };
  return null;
}

// หัวคอลัมน์ที่มีอยู่ + คอลัมน์มาตรฐานที่ยังขาด (ต่อท้ายขวา) → { header, index:{ชื่อ:ลำดับ 0..}, added }
function csPlanHeader(existing, cols) {
  var header = (existing || []).map(function (h) { return String(h == null ? '' : h).trim(); });
  while (header.length && header[header.length - 1] === '') header.pop();
  var added = 0;
  cols.forEach(function (c) { if (header.indexOf(c) < 0) { header.push(c); added++; } });
  var index = {};
  header.forEach(function (h, i) { if (h && !(h in index)) index[h] = i; });
  return { header: header, index: index, added: added };
}

// แปลงค่าจาก C&S เป็นค่าในเซลล์ (วันที่ YYYY-MM-DD → วันที่จริง · เวลา ISO → วันเวลา)
function csToCell(v, tz) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  var s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return (typeof Utilities !== 'undefined') ? Utilities.parseDate(s, tz, 'yyyy-MM-dd') : s;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) { var d = new Date(s); if (!isNaN(d.getTime())) return d; }
  return s;
}

// เขียนแถวลงตารางในหน่วยความจำ: data = แถวข้อมูล (ไม่รวมหัว) · rows = [{key, values, partial}]
// คืน { results, changedFrom, changedTo, appended } — ลำดับแถวจริงในชีต = ลำดับใน data + 2
function csMergeRows(data, plan, rows, tz) {
  var width = plan.header.length, keyIdx = plan.index[CS_KEY_COL];
  var byKey = {};
  for (var i = 0; i < data.length; i++) {
    while (data[i].length < width) data[i].push('');
    var k = String(data[i][keyIdx] || '');
    if (k && !(k in byKey)) byKey[k] = i;
  }
  var results = [], changedFrom = -1, changedTo = -1, appended = [];
  rows.forEach(function (r) {
    var key = String(r.key || '');
    if (!key) { results.push({ key: key, ok: false, error: 'ไม่มีรหัสแถว' }); return; }
    var vals = r.values || {};
    var at = byKey[key];
    var row;
    if (at === undefined) {
      if (r.partial) { results.push({ key: key, ok: true, info: 'ไม่มีแถวนี้ในชีต ไม่ต้องเขียน' }); return; }
      row = []; for (var c = 0; c < width; c++) row.push('');
      data.push(row); at = data.length - 1; byKey[key] = at; appended.push(at);
    } else {
      row = data[at];
      if (changedFrom < 0 || at < changedFrom) changedFrom = at;
      if (at > changedTo) changedTo = at;
    }
    Object.keys(vals).forEach(function (name) {
      if (!(name in plan.index)) return;
      row[plan.index[name]] = csToCell(vals[name], tz);
    });
    row[keyIdx] = key;
    results.push({ key: key, ok: true, row: at + 2, updated: appended.indexOf(at) < 0 });
  });
  return { results: results, changedFrom: changedFrom, changedTo: changedTo, appended: appended };
}

function csOpenBook(props) {
  var id = csProp(props, 'CS_SHEET_ID');
  try { return SpreadsheetApp.openById(id); } catch (e) { return SpreadsheetApp.getActiveSpreadsheet(); }
}

// เขียนทุกแถวของแท็บเดียว: อ่านทั้งแท็บครั้งเดียว · แก้แถวเดิมเขียนกลับเป็นก้อนเดียว · แถวใหม่ต่อท้ายก้อนเดียว
function csWriteTab(ss, t, rows) {
  var tz = ss.getSpreadsheetTimeZone();
  var sh = ss.getSheetByName(t.tab);
  if (!sh) { sh = ss.insertSheet(t.tab); sh.setFrozenRows(1); }
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var existing = sh.getLastRow() >= 1 ? sh.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  var plan = csPlanHeader(existing, t.cols);
  if (plan.added || !existing.length) {
    sh.getRange(1, 1, 1, plan.header.length).setValues([plan.header]).setFontWeight('bold');
  }
  var width = plan.header.length;
  var lastRow = sh.getLastRow();
  var data = lastRow >= 2 ? sh.getRange(2, 1, lastRow - 1, width).getValues() : [];
  var m = csMergeRows(data, plan, rows, tz);
  if (m.changedFrom >= 0) {
    sh.getRange(m.changedFrom + 2, 1, m.changedTo - m.changedFrom + 1, width).setValues(data.slice(m.changedFrom, m.changedTo + 1));
  }
  if (m.appended.length) {
    var first = m.appended[0];
    sh.getRange(first + 2, 1, m.appended.length, width).setValues(data.slice(first, first + m.appended.length));
  }
  return m.results;
}

function csJson(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function csSecretOk(given) {
  var want = PropertiesService.getScriptProperties().getProperty('CS_SECRET') || '';
  if (want.length < 16 || typeof given !== 'string' || given.length !== want.length) return false;
  var diff = 0;
  for (var i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

function doGet() { return ContentService.createTextOutput('ARANA C&S sheet mirror (แท็บใหม่): ok'); }

function doPost(e) {
  var body;
  try { body = JSON.parse(e && e.postData && e.postData.contents || '{}'); } catch (err) { return csJson({ ok: false, error: 'BAD_JSON' }); }
  if (!csSecretOk(body.secret)) return csJson({ ok: false, error: 'BAD_SECRET' });
  var rows = Array.isArray(body.rows) ? body.rows.slice(0, 300) : [];
  var props = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return csJson({ ok: false, error: 'BUSY' });
  var results = [];
  try {
    var ss = csOpenBook(props);
    var groups = {};
    rows.forEach(function (r) {
      r = r || {};
      var key = String(r.key || '');
      if (r.target === 'test') {   // ปุ่มทดสอบในหน้าตั้งค่า: บอกว่าเปิดชีตได้ + มีแท็บแล้วหรือยัง (ไม่เขียนอะไร)
        var info = ['cs', 'cs_daily'].map(function (x) {
          var t = csTarget(x, props);
          return t.tab + (ss.getSheetByName(t.tab) ? ': มีแล้ว' : ': ยังไม่มี (จะสร้างให้ตอนส่งครั้งแรก)');
        }).join(' · ');
        results.push({ key: key, ok: true, info: 'เปิดชีต "' + ss.getName() + '" ได้ · ' + info });
        return;
      }
      if (!csTarget(r.target, props)) { results.push({ key: key, ok: false, error: 'ไม่รู้จักปลายทาง ' + r.target }); return; }
      (groups[r.target] = groups[r.target] || []).push(r);
    });
    Object.keys(groups).forEach(function (target) {
      try { results = results.concat(csWriteTab(ss, csTarget(target, props), groups[target])); }
      catch (err) {
        var msg = String(err && err.message || err).slice(0, 300);
        groups[target].forEach(function (r) { results.push({ key: String(r.key || ''), ok: false, error: msg }); });
      }
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return csJson({ ok: true, results: results });
}

// ตั้งรหัสลับครั้งแรก: เลือกฟังก์ชันนี้ แล้วกด Run ครั้งเดียว → ดูรหัสใน "Execution log" แล้วคัดลอกไปใส่ Supabase
function setupCreateSecret() {
  var props = PropertiesService.getScriptProperties();
  var s = props.getProperty('CS_SECRET');
  if (!s) {
    s = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('CS_SECRET', s);
  }
  Logger.log('CS_SECRET = ' + s);
}
