/**
 * ARANA Commission & Stock → กูเกิ้ลชีตเดิม (คุณออม 14/11)
 * วางโค้ดนี้ใน Apps Script ของชีต "ข้อมูลอัพเซลล์ (การตอบกลับ)" แล้ว Deploy เป็น Web app
 *   Execute as: Me · Who has access: Anyone
 * ระบบ C&S ส่งแถวมาให้ (ผ่าน Edge Function sheet-mirror) → สคริปต์นี้ต่อท้ายแถวในแท็บเดิม
 *
 * กติกาความปลอดภัยของข้อมูลเดิม
 *  - ต้องมีรหัสลับ (Script Properties: CS_SECRET) ตรงกันทุกครั้ง ไม่ตรง = ไม่เขียนอะไรเลย
 *  - เขียนเฉพาะแท็บที่ตั้งไว้ด้านล่าง ไม่แตะแท็บสาขา (ARANA พิษณุโลก ฯลฯ ซึ่งดึงข้อมูลจากแท็บฟอร์มด้วยสูตร)
 *  - ไม่แก้/ไม่ลบแถวเดิม — ต่อท้ายแถวใหม่เท่านั้น
 *  - คอลัมน์ที่เป็นสูตร: ไม่เขียนทับ (สูตรที่ลากลงมาทุกแถว → คัดลอกสูตรลงแถวใหม่ให้ · ARRAYFORMULA → ปล่อยว่างให้สูตรเติมเอง)
 *  - กันซ้ำ: จำรหัสแถวของ C&S ไว้ในแท็บ "_cs_keys" (ซ่อน) — ส่งซ้ำกี่ครั้งก็เขียนครั้งเดียว
 *  - ล็อกสคริปต์ระหว่างเขียน กันสองคำขอเขียนแถวเดียวกัน
 */

// ---- ค่าตั้งต้น (เปลี่ยนได้ใน Script Properties โดยไม่ต้องแก้โค้ด) ----
var CS_DEFAULTS = {
  UPSELL_SHEET_ID: '151gIII5qADkg6c-3GroAoe0hIz2X05KXz44n8iQUxcM',   // ข้อมูลอัพเซลล์ (การตอบกลับ)
  UPSELL_TAB: 'การตอบแบบฟอร์ม',
  CRM_TAB: 'ตอบฟอร์ม CRM',
  DAILY_SHEET_ID: '1NMUhbSa8pAkdkX6_nE-SdUEwMgfrOjjOIsgtDQLyR28',    // รายงานอัพเซลล์ประจำวัน (การตอบกลับ)
  DAILY_TAB: 'Data'
};
var CS_KEYS_TAB = '_cs_keys';

// หัวคอลัมน์ที่เขียนต่างกันในแต่ละแท็บ → ชื่อกลางที่ระบบ C&S ส่งมา
var CS_ALIASES = {
  'ร้าน/สาขา': 'สาขา', 'เมลพนักงาน': 'ที่อยู่อีเมล', 'อีเมล': 'ที่อยู่อีเมล',
  '%ค่าคอม': 'เปอร์เซ็นต์ค่าคอม', '%จ่าย': 'เปอร์เซ็นต์ค่าคอม',
  'แบ่งจ่าย': 'แบ่งจ่าย/มัดจำ', 'แบ่งจ่ายราคา': 'ยอดแบ่งจ่าย/มัดจำ', 'ยอดแบ่งจ่าย': 'ยอดแบ่งจ่าย/มัดจำ',
  'จองมาโปรราคา': 'จองราคา', 'อัพเซล': 'อัพเซลล์', 'ยอดที่ได้': 'ยอดรวมที่ได้'
};

function csNormHeader(s) {
  var t = String(s == null ? '' : s).replace(/[^฀-๿a-zA-Z0-9%\/.]/g, '');
  return CS_ALIASES[t] || t;
}

// หาแถวหัวตาราง: แถวใน 6 แถวแรกที่มีหัวคอลัมน์ตรงกับที่ C&S รู้จักมากที่สุด (แท็บฟอร์มมีหัว 3 ชั้น)
function csPickHeaderRow(topRows, knownKeys) {
  var best = 0, bestHits = 0;
  for (var r = 0; r < topRows.length; r++) {
    var hits = 0, seen = {};
    for (var c = 0; c < topRows[r].length; c++) {
      var k = csNormHeader(topRows[r][c]);
      if (k && knownKeys[k] && !seen[k]) { hits++; seen[k] = true; }
    }
    if (hits > bestHits) { bestHits = hits; best = r; }
  }
  return { index: best, hits: bestHits };
}

// หัวคอลัมน์ → ชื่อที่ใช้หา (ชื่อซ้ำในแท็บเดียว ชุดที่สองเป็น "ชื่อ#2")
function csColumnKeys(headerRow) {
  var count = {}, out = [];
  for (var c = 0; c < headerRow.length; c++) {
    var k = csNormHeader(headerRow[c]);
    if (!k) { out.push(''); continue; }
    count[k] = (count[k] || 0) + 1;
    out.push(count[k] === 1 ? k : k + '#' + count[k]);
  }
  return out;
}

function csTabFor(target, props) {
  var p = function (k) { return props.getProperty(k) || CS_DEFAULTS[k]; };
  if (target === 'upsell') return { id: p('UPSELL_SHEET_ID'), tab: p('UPSELL_TAB') };
  if (target === 'crm') return { id: p('UPSELL_SHEET_ID'), tab: p('CRM_TAB') };
  if (target === 'daily') return { id: p('DAILY_SHEET_ID'), tab: p('DAILY_TAB') };
  return null;
}

var CS_KNOWN = {};
['ปี', 'เดือน', 'ประทับเวลา', 'ที่อยู่อีเมล', 'วันที่', 'สาขา', 'ชื่อพนักงาน', 'ชื่อลูกค้า', 'จองมาโปร', 'จองราคา', 'อัพเพิ่ม', 'อัพเพิ่มราคา',
 'ขายเพิ่ม', 'ขายเพิ่มราคา', 'แบ่งจ่าย/มัดจำ', 'ยอดแบ่งจ่าย/มัดจำ', 'ขายสินค้า', 'สินค้าราคา', 'ยอดรวมที่ได้', 'หมายเหตุ', 'เปอร์เซ็นต์ค่าคอม',
 'ช่องทาง', 'จองจาก', 'ประเภท', 'จองโปร', 'โปรราคาเต็ม', 'ยอดที่ชำระ', 'ค่าคอมที่ได้', 'ค่ามือ', 'อัพเซลล์'].forEach(function (k) { CS_KNOWN[k] = true; });

// ข้อมูลโครงสร้างแท็บ (อ่านครั้งเดียวต่อคำขอ)
function csLayout(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var top = sheet.getRange(1, 1, Math.min(6, Math.max(sheet.getLastRow(), 1)), lastCol).getValues();
  var h = csPickHeaderRow(top, CS_KNOWN);
  var headerRow = h.index + 1;
  var keys = csColumnKeys(top[h.index]);
  // แถวสุดท้ายที่มีข้อมูลจริง: ดูจากช่องที่คนกรอก (วันที่ / ชื่อพนักงาน) ไม่ใช้ getLastRow เพราะ ARRAYFORMULA ยืดไปถึงล่างสุด
  var anchors = [];
  for (var c = 0; c < keys.length; c++) if (keys[c] === 'วันที่' || keys[c] === 'ชื่อพนักงาน' || keys[c] === 'ประทับเวลา') anchors.push(c + 1);
  var lastData = headerRow;
  var lastRow = sheet.getLastRow();
  if (lastRow > headerRow) {
    for (var a = 0; a < anchors.length; a++) {
      var vals = sheet.getRange(headerRow + 1, anchors[a], lastRow - headerRow, 1).getDisplayValues();
      for (var i = vals.length - 1; i >= 0; i--) { if (String(vals[i][0]).trim() !== '') { lastData = Math.max(lastData, headerRow + 1 + i); break; } }
    }
  }
  // คอลัมน์ที่เป็นสูตร
  var arrayCols = {}, fillCols = {};
  var headF = sheet.getRange(1, 1, Math.min(headerRow + 1, sheet.getMaxRows()), lastCol).getFormulas();
  for (var r = 0; r < headF.length; r++) for (var c2 = 0; c2 < lastCol; c2++) if (/ARRAYFORMULA|QUERY|FILTER/i.test(headF[r][c2])) arrayCols[c2 + 1] = true;
  if (lastData - headerRow >= 2) {
    var f = sheet.getRange(lastData - 1, 1, 2, lastCol).getFormulasR1C1();
    for (var c3 = 0; c3 < lastCol; c3++) if (f[0][c3] && f[1][c3] && !arrayCols[c3 + 1]) fillCols[c3 + 1] = f[1][c3];
  }
  return { sheet: sheet, headerRow: headerRow, hits: h.hits, keys: keys, lastCol: lastCol, next: lastData + 1, arrayCols: arrayCols, fillCols: fillCols };
}

function csToCell(v, tz) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  var s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Utilities.parseDate(s, tz, 'yyyy-MM-dd');
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) { var d = new Date(s); if (!isNaN(d.getTime())) return d; }
  return s;
}

function csWriteRow(lay, values, tz) {
  var sheet = lay.sheet, row = lay.next;
  if (row > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 50);
  var cur = sheet.getRange(row, 1, 1, lay.lastCol).getValues()[0];
  var wrote = 0;
  for (var c = 1; c <= lay.lastCol; c++) {
    if (lay.arrayCols[c]) continue;                                  // สูตรทั้งคอลัมน์ เติมเอง
    if (String(cur[c - 1]) !== '') continue;                        // ช่องมีค่าอยู่แล้ว (สูตรเติม) ไม่ทับ
    if (lay.fillCols[c]) { sheet.getRange(row, c).setFormulaR1C1(lay.fillCols[c]); continue; }  // สูตรลากลง → ใส่สูตรเดียวกัน
    var k = lay.keys[c - 1];
    if (!k || !Object.prototype.hasOwnProperty.call(values, k)) continue;
    var v = csToCell(values[k], tz);
    if (v === '') continue;
    sheet.getRange(row, c).setValue(v);
    wrote++;
  }
  lay.next = row + 1;
  return { row: row, wrote: wrote };
}

function csKeysSheet(ss) {
  var sh = ss.getSheetByName(CS_KEYS_TAB);
  if (!sh) {
    sh = ss.insertSheet(CS_KEYS_TAB);
    sh.getRange(1, 1, 1, 4).setValues([['รหัสแถว C&S (ห้ามแก้)', 'แท็บ', 'แถว', 'เขียนเมื่อ']]);
    sh.hideSheet();
  }
  return sh;
}

function csFindKey(keysSheet, key) {
  var hit = keysSheet.getRange('A:A').createTextFinder(key).matchEntireCell(true).findNext();
  return hit ? keysSheet.getRange(hit.getRow(), 3).getValue() : null;
}

function csJson(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function csSecretOk(given) {
  var want = PropertiesService.getScriptProperties().getProperty('CS_SECRET') || '';
  if (want.length < 16 || typeof given !== 'string' || given.length !== want.length) return false;
  var diff = 0;
  for (var i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

function doGet() { return ContentService.createTextOutput('ARANA C&S sheet mirror: ok'); }

function doPost(e) {
  var body;
  try { body = JSON.parse(e && e.postData && e.postData.contents || '{}'); } catch (err) { return csJson({ ok: false, error: 'BAD_JSON' }); }
  if (!csSecretOk(body.secret)) return csJson({ ok: false, error: 'BAD_SECRET' });
  var rows = Array.isArray(body.rows) ? body.rows.slice(0, 200) : [];
  var props = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return csJson({ ok: false, error: 'BUSY' });
  var results = [];
  try {
    var books = {}, layouts = {}, keySheets = {};
    var book = function (id) { return books[id] || (books[id] = SpreadsheetApp.openById(id)); };
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i] || {};
      var key = String(r.key || '');
      try {
        if (!key) throw new Error('ไม่มีรหัสแถว');
        if (r.target === 'test') {   // ปุ่มทดสอบในหน้าตั้งค่า: บอกว่าเจอแท็บ/หัวคอลัมน์ไหม ไม่เขียนอะไร
          var info = ['upsell', 'crm', 'daily'].map(function (t) {
            var tt = csTabFor(t, props), sh = book(tt.id).getSheetByName(tt.tab);
            if (!sh) return tt.tab + ': ไม่พบแท็บ';
            var l = csLayout(sh);
            return tt.tab + ': หัวแถว ' + l.headerRow + ' ตรง ' + l.hits + ' ช่อง แถวถัดไป ' + l.next;
          }).join(' · ');
          results.push({ key: key, ok: true, info: info });
          continue;
        }
        var t = csTabFor(r.target, props);
        if (!t) throw new Error('ไม่รู้จักปลายทาง ' + r.target);
        var ss = book(t.id);
        var ks = keySheets[t.id] || (keySheets[t.id] = csKeysSheet(ss));
        var prev = csFindKey(ks, key);
        if (prev) { results.push({ key: key, ok: true, dup: true, row: prev }); continue; }
        var lk = t.id + '|' + t.tab;
        if (!layouts[lk]) {
          var sheet = ss.getSheetByName(t.tab);
          if (!sheet) throw new Error('ไม่พบแท็บ ' + t.tab);
          layouts[lk] = csLayout(sheet);
          if (layouts[lk].hits < 4) throw new Error('หาหัวคอลัมน์ในแท็บ ' + t.tab + ' ไม่เจอ');
        }
        var w = csWriteRow(layouts[lk], r.values || {}, ss.getSpreadsheetTimeZone());
        ks.appendRow([key, t.tab, w.row, new Date()]);
        SpreadsheetApp.flush();
        results.push({ key: key, ok: true, row: w.row });
      } catch (err) {
        results.push({ key: key, ok: false, error: String(err && err.message || err).slice(0, 300) });
      }
    }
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
