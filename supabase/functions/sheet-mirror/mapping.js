// ส่งสำเนาเข้ากูเกิ้ลชีตเดิม (คุณออม 14/11, SQL ไฟล์ 34) — แปลง "เหตุการณ์" จากคิว เป็นแถวของชีตเดิม
// ส่วนคำนวณล้วน ไม่แตะฐานข้อมูล/เครือข่าย → ทดสอบด้วย node ได้ (tests/sheet-mirror-1114.test.cjs)
// ใช้ได้ทั้ง Edge Function (Deno: import "./mapping.js" แล้วอ่าน globalThis.SheetMirrorMap) และ node (require)
//
// ชื่อช่องในผลลัพธ์ = หัวคอลัมน์ของชีตเดิมแบบตัดอีโมจิ/ช่องว่างออก (Apps Script จับคู่กับหัวคอลัมน์จริงเอง)
//   ชื่อที่ซ้ำในแท็บเดียว (เดือน/ปี มี 2 ชุด) ใช้ "เดือน#2" / "ปี#2" สำหรับชุดที่สอง
// วันที่ส่งเป็น "YYYY-MM-DD" · เวลาเป็น ISO → Apps Script แปลงเป็นวันที่จริงตามเขตเวลาของชีต (ปี ค.ศ. แบบแถวเดิม)
// ตัวเลขส่งเป็นตัวเลข (ไม่ใส่ลูกน้ำ)
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else root.SheetMirrorMap = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const NOTE_EDIT_NEW = 'แก้ไข จาก C&S — รายการใหม่';
  const NOTE_EDIT_OLD = 'แก้ไข จาก C&S — ยกเลิกรายการเดิม';
  const NOTE_CANCEL = 'ยกเลิก จาก C&S';
  const SOURCE_MARK = 'ระบบ C&S';   // ใส่ในช่องอีเมลพนักงาน ให้เห็นว่าแถวนี้มาจากระบบ ไม่ใช่ฟอร์ม

  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const r2 = (n) => Math.round(num(n) * 100) / 100;
  const txt = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
  const isoDate = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? `${m[1]}-${m[2]}-${m[3]}` : ''; };

  // ปี/เดือนแบบแถวเดิม: ปี = 2026 (ค.ศ.) · เดือน = "พ.ย. 2026" · เดือน (ชุดที่สอง) = "พ.ย."
  function yearMonth(dateIso) {
    const d = isoDate(dateIso);
    if (!d) return { year: '', monthYear: '', month: '' };
    const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
    return { year: y, monthYear: `${TH_MONTHS[m - 1]} ${y}`, month: TH_MONTHS[m - 1] };
  }

  // ชื่อพนักงานแบบฟอร์มเดิม = ชื่อเล่น (ไม่มีชื่อเล่น ใช้ชื่อจริงคำแรก)
  function staffName(s) {
    const nick = txt(s && s.staff_nick);
    if (nick) return nick;
    return txt(s && s.staff_name).split(' ')[0] || '';
  }

  // ร้าน/สาขาในแท็บการตอบแบบฟอร์ม: ตั้งได้ในหน้าตั้งค่า · ไม่ได้ตั้ง = "ARANA <สาขา>" (เหมือนข้อความ Telegram รูปแบบเดิม)
  function shopLabel(branch, labels) {
    const b = txt(branch);
    const set = labels && typeof labels === 'object' ? txt(labels[b]) : '';
    return set || (b ? 'ARANA ' + b : '');
  }

  function pctValue(p) {
    if (p == null || p === '') return '';
    const n = Number(p);
    return Number.isFinite(n) ? n : '';
  }

  function noteFor(action, base, extra) {
    const parts = [];
    if (action === 'edit') parts.push(NOTE_EDIT_NEW);
    else if (action === 'reverse') parts.push(NOTE_EDIT_OLD);
    else if (action === 'cancel') parts.push(NOTE_CANCEL);
    if (txt(extra)) parts.push(txt(extra));
    const b = txt(base);
    if (b && b !== '-') parts.push(b);
    return parts.join(' · ');
  }
  // แถวยกเลิก/ถอยรายการเดิม: ยอดเงินติดลบ ให้ผลรวมในชีตถูกต้องโดยไม่ต้องลบแถวเดิม
  const signOf = (action) => (action === 'cancel' || action === 'reverse' ? -1 : 1);
  const money = (v, sign) => { const n = r2(v); return n === 0 ? 0 : r2(n * sign); };

  // ---------- 1) รายการขายจากบิล OPD → แท็บ "การตอบแบบฟอร์ม" (1 รายการขาย = 1 แถว เหมือนข้อความ Telegram ทีละรายการ) ----------
  // ใช้กติกาเดียวกับ private.sale_vars (SQL ไฟล์ 23) ที่ส่งเข้า Telegram อยู่แล้ว
  function saleRow(s, action, extraNote, labels) {
    const sign = signOf(action);
    const old = txt(s.old_program_name);
    const oldName = old && old.toLowerCase() !== 'walkin' ? old : '';
    const part = txt(s.pay_type || 'จ่ายเต็ม') !== 'จ่ายเต็ม';
    const t = s.sale_type;
    const ym = yearMonth(s.bill_date);
    const v = {
      'ปี': ym.year, 'เดือน': ym.monthYear,
      'ประทับเวลา': s.created_at || '',
      'ที่อยู่อีเมล': SOURCE_MARK,
      'วันที่': isoDate(s.bill_date),
      'สาขา': shopLabel(s.branch, labels),
      'ชื่อพนักงาน': staffName(s),
      'ชื่อลูกค้า': txt(s.customer_name),
      'จองมาโปร': oldName,
      'จองราคา': oldName && num(s.old_price) > 0 ? r2(s.old_price) : '',
      'อัพเพิ่ม': t === 'upsell' ? txt(s.new_program_name) : '',
      'อัพเพิ่มราคา': t === 'upsell' ? money(s.new_price, sign) : '',
      'ขายเพิ่ม': t === 'crosssell' ? txt(s.new_program_name) : '',
      'ขายเพิ่มราคา': t === 'crosssell' ? money(s.new_price, sign) : '',
      'แบ่งจ่าย/มัดจำ': part ? [txt(s.pay_type), txt(s.installment_no)].filter(Boolean).join(' ') : '',
      'ยอดแบ่งจ่าย/มัดจำ': part ? money(s.amount_paid, sign) : '',
      'ขายสินค้า': t === 'product' ? txt(s.new_program_name) : '',
      'สินค้าราคา': t === 'product' ? money(s.new_price, sign) : '',
      'ยอดรวมที่ได้': money(s.amount_paid, sign),
      'หมายเหตุ': noteFor(action, s.commission_note, extraNote),
      'เปอร์เซ็นต์ค่าคอม': pctValue(s.commission_pct),
      'ช่องทาง': txt(s.customer_source),
      'เดือน#2': ym.month, 'ปี#2': ym.year,
    };
    return v;
  }

  // ---------- 2) มัดจำ ----------
  // ปิดจากแชท (แอดมิน/CRM) → แท็บ "ตอบฟอร์ม CRM" · หน้าร้าน → แท็บ "การตอบแบบฟอร์ม" ช่องแบ่งจ่าย/มัดจำ
  const isChatCloser = (role) => role === 'แอดมิน' || role === 'CRM';

  function depositCrmRow(d, action, extraNote) {
    const sign = signOf(action);
    return {
      'ประทับเวลา': d.created_at || '',
      'ที่อยู่อีเมล': SOURCE_MARK,
      'วันที่': isoDate(d.deposit_date),
      'สาขา': txt(d.branch),
      'จองจาก': txt(d.channel),
      'ชื่อพนักงาน': staffName(d),
      'ชื่อลูกค้า': txt(d.customer_name),
      'ประเภท': 'มัดจำ',
      'จองโปร': txt(d.program_name),
      'โปรราคาเต็ม': num(d.package_price) > 0 ? r2(d.package_price) : '',
      'ยอดที่ชำระ': money(d.deposit_amount, sign),
      'หมายเหตุ': noteFor(action, [txt(d.deposit_no), txt(d.note)].filter(x => x && x !== '-').join(' '), extraNote),
      'เปอร์เซ็นต์ค่าคอม': pctValue(d.commission_pct),
      'ค่าคอมที่ได้': money(d.commission_amt, sign),
    };
  }

  function depositStoreRow(d, action, extraNote, labels) {
    const sign = signOf(action);
    const ym = yearMonth(d.deposit_date);
    return {
      'ปี': ym.year, 'เดือน': ym.monthYear,
      'ประทับเวลา': d.created_at || '',
      'ที่อยู่อีเมล': SOURCE_MARK,
      'วันที่': isoDate(d.deposit_date),
      'สาขา': shopLabel(d.branch, labels),
      'ชื่อพนักงาน': staffName(d),
      'ชื่อลูกค้า': txt(d.customer_name),
      'จองมาโปร': '', 'จองราคา': '',
      'แบ่งจ่าย/มัดจำ': ['มัดจำ', txt(d.program_name)].filter(Boolean).join(' '),
      'ยอดแบ่งจ่าย/มัดจำ': money(d.deposit_amount, sign),
      'ยอดรวมที่ได้': money(d.deposit_amount, sign),
      'หมายเหตุ': noteFor(action, [txt(d.deposit_no), txt(d.note)].filter(x => x && x !== '-').join(' '), extraNote),
      'เปอร์เซ็นต์ค่าคอม': pctValue(d.commission_pct),
      'ช่องทาง': txt(d.channel),
      'เดือน#2': ym.month, 'ปี#2': ym.year,
    };
  }

  // ---------- 3) ยืนยันยอดสรุปรายวัน → แท็บ "Data" (1 แถวต่อการกดยืนยัน เหมือนฟอร์มรายวันเดิมที่ส่งวันละครั้ง) ----------
  function dailyRow(t) {
    return {
      'ประทับเวลา': t.at || '',
      'วันที่': isoDate(t.for_date),
      'ชื่อพนักงาน': staffName(t),
      'สาขา': txt(t.branch),
      'ค่ามือ': r2(t.fee), 'อัพเซลล์': r2(t.upsell), 'ขายเพิ่ม': r2(t.cross), 'ขายของ': r2(t.product),
    };
  }

  // เหตุการณ์ 1 รายการ → แถว [{ key, target, values }]  (key = กันซ้ำในชีต)
  function rowsForEvent(ev, settings) {
    const s = (ev && ev.snapshot) || {};
    const labels = settings && settings.branch_labels;
    const action = ev.action || 'new';
    const key = String(ev.event_key || ev.id || '');
    if (!key) throw new Error('NO_KEY');
    if (ev.source_kind === 'test') return [{ key, target: 'test', values: {} }];
    if (ev.source_kind === 'sale') return [{ key, target: 'upsell', values: saleRow(s, action, ev.note, labels) }];
    if (ev.source_kind === 'deposit') {
      return isChatCloser(s.closer_role)
        ? [{ key, target: 'crm', values: depositCrmRow(s, action, ev.note) }]
        : [{ key, target: 'upsell', values: depositStoreRow(s, action, ev.note, labels) }];
    }
    if (ev.source_kind === 'daily') return [{ key, target: 'daily', values: dailyRow(s) }];
    throw new Error('UNKNOWN_KIND ' + ev.source_kind);
  }

  // ผลจาก Apps Script → สถานะของเหตุการณ์ (สำเร็จเมื่อทุกแถวสำเร็จ · แถวที่เคยเขียนแล้ว = สำเร็จ)
  function eventOutcome(rows, results) {
    const byKey = new Map((Array.isArray(results) ? results : []).map(r => [String(r && r.key), r]));
    const errs = [], notes = [];
    for (const row of rows) {
      const r = byKey.get(row.key);
      if (!r) { errs.push(row.key + ': ไม่มีผลตอบกลับ'); continue; }
      if (!r.ok) { errs.push(String(r.error || 'เขียนไม่สำเร็จ')); continue; }
      notes.push(r.dup ? 'เคยเขียนแล้ว แถว ' + (r.row || '?') : r.info ? String(r.info) : 'แถว ' + (r.row || '?'));
    }
    return errs.length ? { ok: false, error: errs.join(' | ').slice(0, 500) } : { ok: true, note: notes.join(', ').slice(0, 300) };
  }

  return { rowsForEvent, eventOutcome, saleRow, depositCrmRow, depositStoreRow, dailyRow, yearMonth, staffName, shopLabel,
           NOTE_EDIT_NEW, NOTE_EDIT_OLD, NOTE_CANCEL, SOURCE_MARK };
});
