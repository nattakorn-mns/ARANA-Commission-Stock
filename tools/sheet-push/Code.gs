/**
 * ARANA ตรวจค่ามือ/ค่าคอม — ตัวส่งแถวใหม่จากชีตเข้าระบบทันที (แทนงานดึงตามเวลา)
 * ใช้ไฟล์เดียวกันทั้ง 2 ชีต: ฟอร์ม upsell (แท็บ การตอบแบบฟอร์ม) และชีตค่ามือ (แท็บ Data2)
 * วิธีติดตั้ง: ดูไฟล์ "วิธีติดตั้ง.md" — รันฟังก์ชัน pushSetup ครั้งเดียวต่อชีต (ภายในเวลาที่ Claude เปิดให้ลงทะเบียน)
 * ไม่ส่งข้อความเข้ากลุ่มใด ไม่แก้ไขข้อมูลในชีต อ่านอย่างเดียว
 */
var PUSH_API = 'https://xlhlyususzomwtlotbaf.supabase.co/rest/v1/rpc/';
var PUSH_PUB = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhsaGx5dXN1c3pvbXd0bG90YmFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk4ODEzNjEsImV4cCI6MjEwNTQ1NzM2MX0.-mHr0VIcBTX5vUVSdpS3PiGhYRc_oGng3Qx7zCoMJQI'; // กุญแจสาธารณะตัวเดียวกับที่หน้าเว็บใช้ (ไม่ใช่ความลับ)
var PUSH_SHEETS = {
  '151gIII5qADkg6c-3GroAoe0hIz2X05KXz44n8iQUxcM': { kind: 'form', tab: 'การตอบแบบฟอร์ม', cols: 23, win: 80 },
  '1NMUhbSa8pAkdkX6_nE-SdUEwMgfrOjjOIsgtDQLyR28': { kind: 'hand', tab: 'Data2', cols: 5, first: 13375 }
};

function pushConf_() {
  var c = PUSH_SHEETS[SpreadsheetApp.getActiveSpreadsheet().getId()];
  if (!c) throw new Error('ชีตนี้ไม่ได้อยู่ในรายการที่ตั้งไว้');
  return c;
}
function pushCall_(fn, body) {
  var r = UrlFetchApp.fetch(PUSH_API + fn, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: PUSH_PUB, Authorization: 'Bearer ' + PUSH_PUB, 'Content-Profile': 'arana_cs' }, payload: JSON.stringify(body) });
  var t = r.getContentText();
  if (r.getResponseCode() >= 300) throw new Error('ระบบตอบ ' + r.getResponseCode() + ': ' + t.slice(0, 200));
  return JSON.parse(t);
}
function pushRows_(sh, from, to, cols) {
  if (to < from) return [];
  var v = sh.getRange(from, 1, to - from + 1, cols).getDisplayValues(), out = [];
  for (var i = 0; i < v.length; i++) out.push({ row: from + i, v: v[i] });
  return out;
}

/** ส่งแถวใหม่ (เรียกโดยตัวตั้งเวลา/เมื่อมีการส่งฟอร์ม) */
function push_(force) {
  var c = pushConf_(), p = PropertiesService.getScriptProperties(), key = p.getProperty('KEY');
  if (!key) return 'ยังไม่ได้รัน pushSetup';
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return 'มีรอบอื่นกำลังส่งอยู่';
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(c.tab), last = sh.getLastRow();
    if (!force && String(last) === p.getProperty('LAST')) return 'ไม่มีแถวใหม่';
    var res;
    if (c.kind === 'form') {
      var from = Math.max(2, last - c.win + 1);
      res = pushCall_('sheet_ingest', { p_key: key, p_kind: 'form', p_rows: pushRows_(sh, from, last, c.cols) });
      if (res && res.ok === false && res.need_from) { // ระบบยังขาดแถวก่อนหน้า → ส่งตั้งแต่แถวที่ขาด (ครั้งละไม่เกิน 2,500 แถว)
        res = pushCall_('sheet_ingest', { p_key: key, p_kind: 'form', p_rows: pushRows_(sh, res.need_from, Math.min(last, res.need_from + 2499), c.cols) });
      }
    } else {
      res = pushCall_('sheet_ingest', { p_key: key, p_kind: 'hand', p_rows: pushRows_(sh, c.first, last, c.cols) });
    }
    if (res && res.ok) p.setProperty('LAST', String(last));
    return JSON.stringify(res);
  } finally { lock.releaseLock(); }
}
function pushTick() { push_(false); }
function pushOnChange(e) { push_(false); }
function pushOnForm(e) { push_(true); }

/** รันครั้งเดียว: สร้างกุญแจของชีตนี้ ลงทะเบียนกับระบบ ตั้งตัวส่งอัตโนมัติ แล้วส่งรอบแรก */
function pushSetup() {
  var c = pushConf_(), p = PropertiesService.getScriptProperties(), key = p.getProperty('KEY');
  if (!key) { key = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('KEY', key); }
  pushCall_('sheet_ingest_register', { p_key: key });
  pushStop();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.newTrigger('pushTick').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('pushOnChange').forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger('pushOnForm').forSpreadsheet(ss).onFormSubmit().create();
  var out = push_(true);
  Logger.log('ติดตั้งแล้ว (' + c.kind + ') ผลรอบแรก: ' + out);
  return out;
}
/** หยุดส่ง: ลบเฉพาะตัวตั้งเวลาของตัวส่งนี้ (ไม่แตะสคริปต์อื่นในชีต) */
function pushStop() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (/^push(Tick|OnChange|OnForm)$/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
}
/** ส่งเดี๋ยวนี้ 1 รอบ แล้วดูผลใน บันทึกการดำเนินการ */
function pushSendNow() { Logger.log(push_(true)); }
