// ส่งข้อมูลสำรองเข้ากูเกิ้ลชีต — แท็บใหม่ของระบบ C&S (คุณออม 14/11 รอบ 2, SQL ไฟล์ 36)
// เลิกเขียนแท็บเดิม (การตอบแบบฟอร์ม / ตอบฟอร์ม CRM / Data) ทั้งหมด → เขียน 2 แท็บใหม่ที่ระบบสร้างเอง
//   "จากระบบ C&S"            : 1 แถวต่อ 1 รายการขาย · 1 แถวต่อค่ามือของพนักงาน 1 คนในบิล · 1 แถวต่อมัดจำ
//                              คอลัมน์เดียวกับตารางคัดกรองค่าคอมของผู้ตรวจ + เลขอ้างอิง C&S + อัปเดตล่าสุด
//   "ยืนยันยอดรายวัน C&S"     : 1 แถวต่อพนักงาน/สาขา/วัน
// แถวในชีตตรงกับ "เลขอ้างอิง C&S" — ส่งซ้ำ/แก้ไข/อนุมัติ/ยกเลิก = เขียนทับแถวเดิม (ไม่ต่อแถวติดลบแบบเดิม)
// ส่วนคำนวณล้วน ไม่แตะฐานข้อมูล/เครือข่าย → ทดสอบด้วย node ได้ (tests/sheet-mirror-1114.test.cjs)
// ใช้ได้ทั้ง Edge Function (Deno: import "./mapping.js" แล้วอ่าน globalThis.SheetMirrorMap) และ node (require)
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else root.SheetMirrorMap = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TAB_MAIN = 'จากระบบ C&S';
  const TAB_DAILY = 'ยืนยันยอดรายวัน C&S';
  const KEY_COL = 'เลขอ้างอิง C&S';
  const AT_COL = 'อัปเดตล่าสุด';
  // คอลัมน์ = ตารางคัดกรองค่าคอมของผู้ตรวจ (js/modules/audit.js AUD_CM_COLS ไม่รวม รูป/OPD · จัดการ) + 2 ช่องท้าย
  const COLS = ['วันที่', 'สาขา', 'พนักงาน', 'ชื่อลูกค้า', 'จองมาโปร', 'จองราคา', 'ค่ามือ', 'ประเภท', 'การชำระ', 'รายการ',
    'ราคาเต็ม', 'ยอดที่ชำระ', 'ยอดที่ได้', '% ค่าคอม', 'ยอดเงินที่ได้', 'ช่องทาง', 'หมายเหตุ', 'สถานะ', KEY_COL, AT_COL];
  const DAILY_COLS = ['วันที่', 'สาขา', 'พนักงาน', 'ค่ามือ', 'อัพเซลส์', 'ขายเพิ่ม', 'ขายสินค้า', 'รวม', 'สถานะ', 'ส่งครั้งที่', KEY_COL, AT_COL];
  const STATUSES = ['รอตรวจ', 'อนุมัติแล้ว', 'ตีกลับ', 'ยกเลิก', 'แก้ไขแล้ว'];
  const SALE_TYPE = { upsell: 'อัพเซลส์', crosssell: 'ขายเพิ่ม', product: 'ขายสินค้า' };

  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const r2 = (n) => Math.round(num(n) * 100) / 100;
  const has = (v) => v !== null && v !== undefined && v !== '';
  const money = (v) => (has(v) && Number.isFinite(Number(v)) ? r2(v) : '');
  const txt = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
  const isoDate = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); return m ? `${m[1]}-${m[2]}-${m[3]}` : ''; };
  const baht = (n) => '฿' + r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const join = (parts) => parts.map(txt).filter((x) => x && x !== '-').join(' · ');
  const status = (s) => (STATUSES.includes(s) ? s : 'รอตรวจ');

  // การชำระ: เหมือนตารางผู้ตรวจ (audPayLabel) · "จ่ายเพิ่มจากมัดจำ" = "จ่ายส่วนที่เหลือ"
  function payLabel(s) {
    const t = txt(s && s.pay_type);
    if (!t) return '';
    if (t === 'แบ่งชำระ') { const n = txt(s.installment_no); return n ? `แบ่งชำระ งวดที่ ${n}` : 'แบ่งชำระ'; }
    if (t === 'จ่ายเพิ่มจากมัดจำ') return 'จ่ายส่วนที่เหลือ';
    return t;
  }
  // ยอดที่ได้ที่ระบบคำนวณ — สูตรเดียวกับ CommissionCheck.systemBase ใน js/db.js (หน้าเว็บ) · Edge Function อ่านไฟล์ในโฟลเดอร์ตัวเองเท่านั้นจึงคัดลอกมา
  function systemBase(s) {
    const type = txt(s && s.sale_type).toLowerCase();
    const paid = num(s && s.amount_paid);
    if (type === 'upsell' && txt(s.pay_type) !== 'จ่ายเพิ่มจากมัดจำ') return r2(Math.max(0, paid - num(s.old_price)));
    return r2(paid);
  }
  function baseWarn(s) {
    if (!has(s && s.commission_base)) return '';
    const sys = systemBase(s);
    return Math.abs(r2(s.commission_base) - sys) >= 0.005 ? `ไม่ตรงสูตร: ระบบคิด ${baht(sys)}` : '';
  }

  function blankMain() { const o = {}; COLS.forEach((c) => { o[c] = ''; }); return o; }

  // 1) รายการขายในบิล OPD
  function saleRow(s) {
    const type = txt(s.sale_type).toLowerCase();
    const isUp = type === 'upsell';
    const old = txt(s.old_program_name);
    const v = blankMain();
    Object.assign(v, {
      'วันที่': isoDate(s.date), 'สาขา': txt(s.branch), 'พนักงาน': txt(s.staff), 'ชื่อลูกค้า': txt(s.customer),
      'จองมาโปร': isUp ? (old.toLowerCase() === 'walkin' ? 'Walk-in' : old) : '',
      'จองราคา': isUp ? money(s.old_price) : '',
      'ประเภท': SALE_TYPE[type] || type, 'การชำระ': payLabel(s), 'รายการ': txt(s.new_program_name),
      'ราคาเต็ม': money(s.new_price), 'ยอดที่ชำระ': money(s.amount_paid), 'ยอดที่ได้': money(s.commission_base),
      '% ค่าคอม': money(s.commission_pct), 'ยอดเงินที่ได้': money(s.commission_amt), 'ช่องทาง': txt(s.customer_source),
      'หมายเหตุ': join([s.commission_note, baseWarn(s)]), 'สถานะ': status(s.status),
    });
    return v;
  }

  // 2) ค่ามือ (รวมของพนักงาน 1 คนในบิล — ตารางผู้ตรวจแสดงในช่อง "ค่ามือ")
  function feeRow(s) {
    const v = blankMain();
    Object.assign(v, {
      'วันที่': isoDate(s.date), 'สาขา': txt(s.branch), 'พนักงาน': txt(s.staff), 'ชื่อลูกค้า': txt(s.customer),
      'ค่ามือ': money(s.fee), 'ประเภท': 'ค่ามือ', 'รายการ': txt(s.programs), 'ช่องทาง': txt(s.customer_source), 'สถานะ': status(s.status),
    });
    return v;
  }

  // 3) มัดจำ (มัดจำทางแชท / มัดจำ CRM / มัดจำหน้าร้าน)
  function depositType(role) { return role === 'CRM' ? 'มัดจำ CRM' : role === 'แอดมิน' ? 'มัดจำทางแชท' : 'มัดจำหน้าร้าน'; }
  function depositRow(d) {
    const v = blankMain();
    Object.assign(v, {
      'วันที่': isoDate(d.date), 'สาขา': txt(d.branch), 'พนักงาน': txt(d.staff), 'ชื่อลูกค้า': txt(d.customer),
      'ประเภท': depositType(d.closer_role), 'การชำระ': txt(d.payment_method), 'รายการ': txt(d.program_name),
      'ราคาเต็ม': num(d.package_price) > 0 ? r2(d.package_price) : '', 'ยอดที่ชำระ': money(d.deposit_amount),
      'ยอดที่ได้': money(has(d.rule_base) ? d.rule_base : d.deposit_amount), '% ค่าคอม': money(d.commission_pct),
      'ยอดเงินที่ได้': money(d.commission_amt), 'ช่องทาง': txt(d.channel),
      'หมายเหตุ': join([d.deposit_no, d.note, d.edit_reason ? 'ขอแก้ไข: ' + d.edit_reason : '']), 'สถานะ': status(d.status),
    });
    return v;
  }

  // 4) ยืนยันยอดรายวัน
  function dailyRow(t) {
    const fee = r2(t.fee), up = r2(t.upsell), cr = r2(t.cross), pr = r2(t.product);
    return {
      'วันที่': isoDate(t.date), 'สาขา': txt(t.branch), 'พนักงาน': txt(t.staff),
      'ค่ามือ': fee, 'อัพเซลส์': up, 'ขายเพิ่ม': cr, 'ขายสินค้า': pr, 'รวม': r2(fee + up + cr + pr),
      'สถานะ': txt(t.status) || 'ส่งแล้ว', 'ส่งครั้งที่': num(t.times) || 1,
    };
  }

  // เหตุการณ์จากคิว 1 รายการ → แถว [{ key, target, values, partial }]
  //   snapshot = สถานะปัจจุบันของรายการ (ฐานข้อมูลคำนวณตอนส่ง) · ไม่มี snapshot = รายการถูกลบ → เปลี่ยนสถานะเป็น "ยกเลิก" อย่างเดียว
  function rowsForEvent(ev) {
    const key = String((ev && (ev.event_key || ev.id)) || '');
    if (!key) throw new Error('NO_KEY');
    const kind = ev.source_kind;
    if (kind === 'test') return [{ key, target: 'test', values: {} }];
    if (!['sale', 'fee', 'deposit', 'daily'].includes(kind)) throw new Error('UNKNOWN_KIND ' + kind);
    const s = ev.snapshot && typeof ev.snapshot === 'object' ? ev.snapshot : null;
    const target = kind === 'daily' ? 'cs_daily' : 'cs';
    const at = (s && s.at) || ev.at || '';
    if (!s || !s.kind) return [{ key, target, partial: true, values: { 'สถานะ': 'ยกเลิก', [KEY_COL]: key, [AT_COL]: at } }];
    const values = kind === 'sale' ? saleRow(s) : kind === 'fee' ? feeRow(s) : kind === 'deposit' ? depositRow(s) : dailyRow(s);
    values[KEY_COL] = key;
    values[AT_COL] = at;
    return [{ key, target, values }];
  }

  // ผลจาก Apps Script → สถานะของเหตุการณ์ (สำเร็จเมื่อทุกแถวสำเร็จ)
  function eventOutcome(rows, results) {
    const byKey = new Map((Array.isArray(results) ? results : []).map((r) => [String(r && r.key), r]));
    const errs = [], notes = [];
    for (const row of rows) {
      const r = byKey.get(row.key);
      if (!r) { errs.push(row.key + ': ไม่มีผลตอบกลับ'); continue; }
      if (!r.ok) { errs.push(String(r.error || 'เขียนไม่สำเร็จ')); continue; }
      notes.push(r.info ? String(r.info) : (r.updated ? 'แก้แถว ' : 'แถวใหม่ ') + (r.row || '?'));
    }
    return errs.length ? { ok: false, error: errs.join(' | ').slice(0, 500) } : { ok: true, note: notes.join(', ').slice(0, 300) };
  }

  return { TAB_MAIN, TAB_DAILY, KEY_COL, AT_COL, COLS, DAILY_COLS, STATUSES, rowsForEvent, eventOutcome,
           saleRow, feeRow, depositRow, dailyRow, payLabel, systemBase, baseWarn, depositType };
});
