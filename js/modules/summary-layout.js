/* Approved full presentation adapter for the real "สรุปยอดของฉัน" data. */
let summaryLayoutStatus = 'all', summaryLayoutPeriod = 'all', summaryLayoutBranch = '', summaryDeposits = [], summaryLegacyFee = [];
const sumFmt = v => '฿' + Number(v || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sumDate = v => { const d = new Date(v); return isNaN(d) ? '-' : d.toLocaleDateString('th-TH', { day:'2-digit', month:'2-digit', year:'numeric' }); };
const sumEsc = v => String(v ?? '-').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// (คุณออม 18/12) คำที่โชว์บนจอ: อนุมัติแล้ว → ตรวจแล้ว (ค่าสถานะในฐานข้อมูลคงเดิม)
function sumStatusText(s) { return s === 'อนุมัติแล้ว' ? 'ตรวจแล้ว' : s; }
function sumStatusClass(s) { return s === 'อนุมัติแล้ว' ? 'approved' : (s === 'ตีกลับ' || s === 'รอแก้ไข' ? 'revision' : 'pending'); }
// Deposit commission: status follows the money check (payment_status); a cancelled commission earns nothing.
// (คุณออม 18/12 แก้ความเข้าใจ) ยอดเต็มของมัดจำทางแชท อิงตำแหน่ง:
//   หน้าร้าน/บิวตี้คอนเซาท์ = ยอดมัดจำเต็มที่ลูกค้าโอน (โอน 1,500 ได้ 1,500)
//   แอดมิน/CRM = ยอดที่ได้ (ฐานคิดค่าคอม เช่น โอน 1,500 แต่ได้ 1,000) — ไม่มีฐานในข้อมูลก็คิดย้อนจากค่าคอม ÷ %
function sumDepositFull(d, base) {
  const role = typeof currentUser !== 'undefined' && currentUser ? currentUser.role : '';
  if (role !== 'OnlineSales') return base;
  const cb = Number(d.commission_base || 0); if (cb > 0) return cb;
  const pct = Number(d.commission_pct || 0), amt = Number(d.commission_amt || 0);
  return pct > 0 && amt > 0 ? Math.round(amt / pct * 100 * 100) / 100 : base;
}
// (คุณออม 19/12) แถว "มัดจำทางแชท" + "มาจ่ายเพิ่ม-แชท": หน้าร้านแสดงเฉพาะ Beauty Consult (ตำแหน่งที่ปิดทางแชทได้) · ทรีทเม้นท์/ผู้ช่วยแพทย์ ไม่แสดง
// แอดมิน/CRM/ผู้ตรวจ: คงแถวมัดจำทางแชทแบบเดิมไว้ก่อน (รอคุณออมออกแบบตารางของแอดมิน/CRM)
function sumBkGate(root) {
  const u = typeof currentUser !== 'undefined' && currentUser ? currentUser : {};
  const floor = u.role === 'Frontdesk', bc = u.position === 'Beauty Consult';
  const show = { deposit: !floor || bc, visit: floor && bc };
  (root || document).querySelectorAll('.rd-mw-bk [data-bk]').forEach(r => { if (r.dataset.bk in show) r.style.display = show[r.dataset.bk] ? '' : 'none'; });
}
// ลูกค้าเคสแชทมาใช้บริการแล้วจ่ายเพิ่มหน้าร้าน (ผู้ตรวจยืนยันแล้ว) → 1 แถวแยกจากมัดจำ · ก้อนออนไลน์ ไม่ปนยอดหน้าร้าน
function sumVisitRows() {
  return (summaryDeposits || []).filter(d => d.visit_status === 'ยืนยันแล้ว' && !(d.commission_status === 'ยกเลิก' || /^คืน/.test(d.payment_status || ''))).map(d => {
    const paid = Number(d.visit_paid || 0);
    return { id:d.id, kind:'visit', raw:d, date:d.visit_date || d.deposit_date, branch:d.branch_name, customer:d.customer_name, program:d.program_name || '-', source:'มาจ่ายเพิ่ม-แชท', fee:0, pct:Number(d.visit_commission_pct || 0), base:paid, earned:Number(d.visit_commission || 0), full:paid, status:'อนุมัติแล้ว' };
  });
}
function sumDepositRows() {
  return (summaryDeposits || []).map(d => {
    const paid = d.payment_status === 'ยืนยันแล้ว' || d.payment_status === 'เชื่อม OPD แล้ว';
    const cancelled = d.commission_status === 'ยกเลิก' || /^คืน/.test(d.payment_status || '');
    const status = cancelled ? 'ยกเลิก' : paid ? 'อนุมัติแล้ว' : (d.payment_status || 'รอตรวจสอบ');
    const base = Number(d.deposit_amount || 0), earned = cancelled ? 0 : Number(d.commission_amt || 0);
    // (คุณออม 14/11) ขอแก้ไขมัดจำ: ระหว่างรอผู้ตรวจ ป้ายสถานะขึ้น "รออนุมัติแก้ไข"
    const editing = d.edit_status === 'รออนุมัติ';
    return { id:d.id, kind:'deposit', raw:d, date:d.deposit_date, branch:d.branch_name, customer:d.customer_name, program:d.program_name || '-', source:'มัดจำทางแชท', fee:0, pct:Number(d.commission_pct || 0), base, earned, full: cancelled ? 0 : sumDepositFull(d, base), status: editing && !cancelled ? 'รออนุมัติแก้ไข' : status };
  });
}
function sumRows() {
  const bills = histGetBills();
  const services = historyRemote ? historyRemote.services : (DB._get('bill_services') || []);
  const sales = historyRemote ? historyRemote.sales : (DB._get('bill_sales') || []);
  const rows = [];
  bills.forEach(b => {
    const sv = services.filter(x => x.billId === b.id && !x.is_superseded && (historyRemote || currentUser.role !== 'Frontdesk' || x.createdBy === currentUser.id));
    const sl = sales.filter(x => x.billId === b.id && !x.is_superseded && (historyRemote || currentUser.role !== 'Frontdesk' || x.createdBy === currentUser.id));
    const fee = sv.reduce((n,x) => n + Number(x.commission || 0), 0), status = b.status || 'รอตรวจสอบ';
    const programs = sv.map(x => x.programName || x.programCode).filter(Boolean);
    // The service fee belongs to the bill, so it gets one row of its own; sale rows never repeat it.
    if (sv.length || !sl.length) rows.push({ es:b.editState, id:b.id, date:b.date, branch:b.branch, customer:b.customerName, program:programs.join(', ') || '-', source:'ค่ามือ', fee, pct:null, base:0, earned:0, full:0, status });
    sl.forEach(x => {
      const base = Number(x.commissionBase || x.amountPaid || 0), earned = Number(x.commissionAmt || 0);
      const pct = x.commissionPct != null && x.commissionPct !== '' ? Number(x.commissionPct) : (base ? Math.round(earned / base * 10000) / 100 : null);
      // (คุณออม 14/11) ยอดที่ได้ที่พนักงานยืนยันไม่ตรงสูตร → ป้ายแดง "ไม่ตรงสูตร: ระบบคิด ฿X" (ยอด/ค่าคอมที่แสดง ยังเป็นยอดที่ยืนยัน)
      const warn = typeof CommissionCheck !== 'undefined' ? CommissionCheck.auditText(x) : '';
      rows.push({ es:b.editState, id:b.id, date:b.date, branch:b.branch, customer:b.customerName, program:x.newProgram || programs.join(', ') || '-', source:x.payType === 'จ่ายเพิ่ม (ปิดทางแชท)' ? 'มาจ่ายเพิ่ม-แชท' : x.type === 'upsell' ? 'อัพเซลส์' : x.type === 'crosssell' ? 'ขายเพิ่ม' : 'ขายสินค้า', fee:0, pct, base, earned, full: x.type === 'upsell' ? Number(x.commissionBase || x.amountPaid || 0) : Number(x.amountPaid || x.commissionBase || 0), paid:Number(x.amountPaid || 0), status, warn });
    });
  });
  return rows.concat(sumDepositRows(), sumVisitRows(), sumLegacyFeeRows(rows));
}
// (คุณออม 19/12) ค่ามือรวมรายวันจากชีต: 1 แถวต่อวัน · วันไหนมีค่ามือรายเคสในระบบแล้ว ไม่เอายอดชีตมาซ้ำ
const SUM_FEE_CUTOVER = '2026-12-26';   // (คุณออม 19/12) วันเริ่มส่งค่ามือ/อัพเซลส์ในระบบใหม่
function sumLegacyFeeRows(billRows) {
  const has = new Set(billRows.filter(r => r.source === 'ค่ามือ' && Number(r.fee) > 0).map(r => String(r.date || '').slice(0, 10)));
  const branch = typeof currentUser !== 'undefined' && currentUser ? (currentUser.branch || '') : '';
  return (summaryLegacyFee || []).filter(l => !has.has(String(l.date).slice(0, 10))).map(l => ({ id:'legacy-' + l.date, kind:'legacy', date:String(l.date).slice(0, 10), branch, customer:'ค่ามือรวมทั้งวัน', program:'ยังไม่แยกรายการ', source:'ค่ามือ-จากชีต', fee:Number(l.fee || 0), pct:null, base:0, earned:0, full:0, status:'รอตรวจสอบ' }));
}
// "รอแก้ไข" tab covers both the old and the new name for sent-back items.
const SUM_REVISION = ['ตีกลับ', 'รอแก้ไข'];
// ---------- ผลงานของฉัน: จัดหน้าใหม่ (คุณออม 13/11) ----------
// เพิ่มช่วง "เมื่อวาน" + เลือกช่วงวันที่เอง · สรุป 3 กล่อง + ตารางแยกประเภท · มือถือแสดงเป็นการ์ดแยกตามวัน
// วิธีคิดยอดแต่ละแถว (sumRows) ไม่ได้แก้ — แก้เฉพาะการแสดงผล
let summaryLayoutFrom = '', summaryLayoutTo = '';
const sumShiftDay = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const sumDayLabel = v => { const d = new Date(String(v || '').slice(0, 10) + 'T00:00:00Z'); return isNaN(d) ? 'ไม่ระบุวันที่' : d.toLocaleDateString('th-TH', { weekday:'short', day:'numeric', month:'short', year:'2-digit', timeZone:'UTC' }); };
const sumShortDate = v => { const d = new Date(String(v || '').slice(0, 10) + 'T00:00:00Z'); return isNaN(d) ? '-' : d.toLocaleDateString('th-TH', { day:'2-digit', month:'2-digit', year:'2-digit', timeZone:'UTC' }); };
// สีป้ายสถานะ: ใช้กลุ่มเดิม (sumStatusClass) + แยกสี "ฉบับร่าง" ให้เด่น และ "ยกเลิก" เป็นสีเทา
const sumStatusCls = s => sumStatusClass(s) + (s === 'ฉบับร่าง' ? ' draft' : s === 'ยกเลิก' ? ' cancelled' : '');
// การ์ด 1 ใบ = 1 แถวของตาราง (มือถือ/ไอแพดแนวตั้ง) — ไม่แสดง HN
// (คุณออม 14/11) ป้ายแดงใต้ยอดที่ได้ เมื่อยอดที่ยืนยันไม่ตรงสูตร
const sumWarnHtml = t => t ? `<small class="sum-cm-mismatch" style="display:block;color:var(--red-600,#dc2626);font-weight:700;">${sumEsc(t)}</small>` : '';
// (คุณออม 14/11) เมนูของแถวมัดจำ: "ขอแก้ไข" เปิดฟอร์มมัดจำเดิมพร้อมข้อมูล (มีผลทันที รอผู้ตรวจอนุมัติ) · "ยกเลิก" เฉพาะที่ยังรอตรวจยอดเงิน
function sumDepositMenu(x) {
  const d = x.raw || {};
  if (d.erp) return '<small class="muted">ลงใน ERP</small>'; // มัดจำแชทที่ลงในฟอร์มจองนัดของ ERP แก้ที่ ERP เท่านั้น (คุณออม 25/12)
  const cancelled = d.commission_status === 'ยกเลิก' || /^คืน/.test(d.payment_status || '');
  const pending = d.edit_status === 'รออนุมัติ';
  const items = [];
  if (!cancelled && !d.linked_bill_id && !pending) items.push(['pencil', 'ขอแก้ไข', `depEditOpen('${sumEsc(x.id)}')`]);
  if (!cancelled && !pending && d.payment_status === 'รอตรวจสอบ' && typeof mineAskCancel === 'function') items.push(['x-circle', 'ยกเลิก', `mineAskCancel('deposit','${sumEsc(x.id)}')`, 'danger']);
  if (!items.length) return pending ? '<small class="muted">รอผู้ตรวจอนุมัติการแก้ไข</small>' : '';
  return typeof rowMenu === 'function' ? rowMenu(items) : items.map(i => `<button class="btn btn-sm" onclick="${i[2]}">${i[1]}</button>`).join(' ');
}
function sumCard(x, act) {
  const isFee = x.source === 'ค่ามือ' || x.kind === 'legacy', isDeposit = x.kind === 'deposit';
  const got = Number(x.fee || 0) + Number(x.earned || 0);
  const pct = x.pct == null ? '' : ' ' + sumEsc(x.pct + '%');
  let amount = '', calc;
  if (isFee) calc = 'ค่ามือ ' + (x.fee ? sumFmt(x.fee) : '—');
  else if (isDeposit) { amount = 'ยอดมัดจำ ' + sumFmt(x.base); calc = `ค่าคอม${pct} = ${sumFmt(x.earned)}`; }
  else if (x.source === 'อัพเซลส์') { amount = 'ยอดที่ได้ ' + sumFmt(x.full) + (x.paid && x.paid !== x.full ? ' · ลูกค้าจ่าย ' + sumFmt(x.paid) : ''); calc = `ค่าคอม${pct} = ${sumFmt(x.earned)}`; }
  else { amount = 'ปิดยอดได้ ' + sumFmt(x.full) + (x.base !== x.full ? ' · ฐานคิดค่าคอม ' + sumFmt(x.base) : ''); calc = `ค่าคอม${pct} = ${sumFmt(x.earned)}`; }
  if (x.warn) amount += sumWarnHtml(x.warn);
  return `<div class="rd-mw-bill">
    <div class="l1"><strong>${sumEsc(x.customer)}</strong><span class="got">${isFee && !x.fee ? '—' : 'ได้ ' + sumFmt(got)}</span></div>
    <div class="l2"><span class="summary-type">${sumEsc(x.source)}</span><span>${sumEsc(x.program)}</span></div>
    ${amount ? `<div class="l3">${amount}</div>` : ''}
    <div class="l3">${calc}</div>
    <div class="ft"><span class="summary-status ${sumStatusCls(x.status)}">${sumEsc(sumStatusText(x.status))}</span><span class="br">${sumEsc(x.branch)}</span><span class="act">${act || ''}</span></div>
  </div>`;
}
// (คุณออม 13/11 แก้หลังตรวจ) ตัวเลขเงินในการ์ดสรุป เช่น ฿1,250.50 — มีแต่ตัวเลขจากการคำนวณ ไม่มีข้อความจากผู้ใช้
function sumMoneyHtml(v) {
  const s = Number(v || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const whole = s.slice(-3) === '.00';
  return '<span class="cur">฿</span>' + (whole ? s.slice(0, -3) + '<span class="dec0">.00</span>' : s);
}
// มือถือ: ตัวเลข 3 กล่องบนสุดอยู่บรรทัดเดียว ถ้ายาวเกินกล่องให้ย่อลงเท่ากันทั้ง 3 กล่อง (เล็กสุด 14px) — จอใหญ่ไม่ล้นจึงไม่ถูกแตะ
function sumFitHero() {
  const els = ['sum-fee', 'sum-total-comm', 'sum-grand'].map(id => document.getElementById(id)).filter(Boolean);
  if (!els.length || typeof getComputedStyle !== 'function') return;
  els.forEach(e => { e.style.fontSize = ''; });
  let size = parseFloat(getComputedStyle(els[0]).fontSize) || 18, guard = 0;
  while (size > 14 && guard++ < 12 && els.some(e => e.scrollWidth > e.clientWidth + 0.5)) {
    size -= 1;
    els.forEach(e => { e.style.fontSize = size + 'px'; });
  }
}
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', () => { if (document.getElementById('sum-grand')) sumFitHero(); });
function sumRender() {
  const el = document.getElementById('sum-layout-table'); if (!el) return;
  let rows = sumRows(), today = todayISO();
  if (summaryLayoutPeriod === 'today') rows = rows.filter(x => x.date === today);
  if (summaryLayoutPeriod === 'yesterday') { const y = sumShiftDay(today, -1); rows = rows.filter(x => x.date === y); }
  // (คุณออม 18/12) รอบจ่ายปัจจุบัน = วันที่ 26 ถึง 25 รอบเดียวกับเงินเดือน
  if (summaryLayoutPeriod === 'cycle') { const c = sumCycle(today); rows = rows.filter(x => { const d = String(x.date || '').slice(0, 10); return d >= c.from && d <= c.to; }); }
  if (summaryLayoutPeriod === 'custom') {
    let a = summaryLayoutFrom, b = summaryLayoutTo;
    if (a && !b) b = a; else if (b && !a) a = b;   // ใส่ช่องเดียว = ดูวันเดียว (คุณออม 18/12)
    if (a && b && a > b) { const t = a; a = b; b = t; }
    rows = rows.filter(x => { const d = String(x.date || '').slice(0, 10); return (!a || d >= a) && (!b || d <= b); });
  }
  if (summaryLayoutPeriod === 'week') { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate()-6); rows = rows.filter(x => x.date >= d.toISOString().slice(0,10) && x.date <= today); }
  if (summaryLayoutPeriod === 'month') rows = rows.filter(x => String(x.date || '').slice(0,7) === today.slice(0,7));
  if (summaryLayoutPeriod === 'year') rows = rows.filter(x => String(x.date || '').slice(0,4) === today.slice(0,4));
  if (summaryLayoutBranch) rows = rows.filter(x => x.branch === summaryLayoutBranch);
  if (summaryLayoutStatus === 'ตีกลับ') rows = rows.filter(x => SUM_REVISION.includes(x.status));
  else if (summaryLayoutStatus !== 'all') rows = rows.filter(x => x.status === summaryLayoutStatus);
  // Totals follow the filters on screen and include items still waiting for audit (status column tells them apart).
  const total = (key, filter, list) => (list || rows).filter(filter || (() => true)).reduce((n,x) => n + Number(x[key] || 0), 0);
  const approved = rows.filter(x => x.status === 'อนุมัติแล้ว');
  // (คุณออม 13/11 แก้หลังตรวจ) ตัวเลขในการ์ดสรุป: แยก "฿" กับ ".00" ไว้ให้ CSS ซ่อนบนมือถือ ตัวเลขหลักจะได้ใหญ่พอ — ยอดเท่าเดิมทุกบาท
  const set = (id,v) => { const e = document.getElementById(id); if (e) e.innerHTML = sumMoneyHtml(v); };
  const sumBox = document.querySelector('.rd-mw-sum'); if (sumBox) sumBox.classList.remove('is-loading');
  const setOk = (id,v) => { const e = document.getElementById(id); if (e) e.textContent = 'ตรวจแล้ว ' + sumFmt(v); };
  const bySource = s => x => x.source === s;
  set('sum-fee',total('fee')); setOk('sum-fee-ok',total('fee',null,approved));
  [['sum-upsell','อัพเซลส์'],['sum-cross','ขายเพิ่ม'],['sum-product','ขายสินค้า'],['sum-deposit','มัดจำทางแชท'],['sum-visit','มาจ่ายเพิ่ม-แชท']].forEach(([id,s]) => { set(id,total('earned',bySource(s))); setOk(id+'-ok',total('earned',bySource(s),approved)); });
  set('sum-total-fee',total('fee',bySource('ค่ามือ'))); set('sum-legacy-fee',total('fee',bySource('ค่ามือ-จากชีต'))); set('sum-total-comm',total('earned')); set('sum-perf-upsell',total('full',bySource('อัพเซลส์'))); set('sum-perf-cross',total('full',bySource('ขายเพิ่ม'))); set('sum-perf-product',total('full',bySource('ขายสินค้า'))); set('sum-perf-deposit',total('full',bySource('มัดจำทางแชท'))); set('sum-perf-visit',total('full',bySource('มาจ่ายเพิ่ม-แชท'))); set('sum-perf-total',total('full'));
  // (คุณออม 13/11) กล่อง ค่าคอม / รวมได้ + จำนวนรายการแต่ละประเภท — ตามตัวกรองบนจอเหมือนยอดอื่น
  const put = (id,t) => { const e = document.getElementById(id); if (e) e.textContent = t; };
  const feeAll = total('fee'), commAll = total('earned'), feeOk = total('fee',null,approved), commOk = total('earned',null,approved);
  setOk('sum-comm-ok',commOk); set('sum-grand',feeAll + commAll); setOk('sum-grand-ok',feeOk + commOk); setOk('sum-bk-fee-ok',total('fee',bySource('ค่ามือ'),approved)); set('sum-bk-total',feeAll + commAll);
  [['sum-n-upsell','อัพเซลส์'],['sum-n-cross','ขายเพิ่ม'],['sum-n-product','ขายสินค้า'],['sum-n-deposit','มัดจำทางแชท'],['sum-n-visit','มาจ่ายเพิ่ม-แชท']].forEach(([id,s]) => put(id, rows.filter(bySource(s)).length.toLocaleString('th-TH')));
  put('sum-n-fee', rows.filter(bySource('ค่ามือ')).length.toLocaleString('th-TH') + ' เคส');
  // (คุณออม 19/12) ค่ามือ-จากชีต: แถวแยก + หมายเหตุแดง — แสดงเมื่อมียอดจากชีตของคนนี้เท่านั้น
  // 26/12 เริ่มส่งค่ามือในระบบใหม่ (เริ่มรอบใหม่): ก่อนวันนั้นซ่อนแถว "ค่ามือ" · ตั้งแต่วันนั้นซ่อนแถว "ค่ามือ-จากชีต"
  // แต่ช่วงที่เลือกดูมีข้อมูลจากทางไหน แถวของทางนั้นขึ้นเสมอ (ดูย้อนหลังต้องตรงกับฐานข้อมูล)
  { const after = today >= SUM_FEE_CUTOVER;
    const hasCase = rows.some(x => x.source === 'ค่ามือ' && Number(x.fee) > 0), hasSheet = rows.some(x => x.kind === 'legacy');
    const showSheet = hasSheet || (!after && (summaryLegacyFee || []).length > 0);
    document.querySelectorAll('.rd-mw-bk [data-bk="fee"]').forEach(e => { e.style.display = after || hasCase ? '' : 'none'; });
    document.querySelectorAll('.rd-mw-bk [data-bk="legacy"], #sum-legacy-note').forEach(e => { e.style.display = showSheet ? '' : 'none'; }); }
  sumFitHero();
  if (!rows.length) {
    el.innerHTML = `<div class="empty-state"><i data-lucide="inbox"></i><h4>ยังไม่มีรายการในตัวกรองนี้</h4><p>ลองเปลี่ยนช่วงเวลา สาขา หรือสถานะ</p></div>`;
    lucide.createIcons();
    return;
  }
  // ปุ่มจัดการสร้างครั้งเดียวต่อแถว แล้วใช้ซ้ำทั้งในตาราง (จอใหญ่) และการ์ด (มือถือ)
  const seenBills = new Set();
  const acts = rows.map(x => x.kind === 'legacy' || x.kind === 'visit' ? '' : x.kind === 'deposit' ? sumDepositMenu(x) : sumBillMenu(x, seenBills));   // (คุณออม 14/11) เมนูมัดจำแบบใหม่
  // จอใหญ่: ตารางคอลัมน์เดิมครบ ลำดับเดิม
  const table = `<div class="summary-table-scroll rd-mw-desk"><table><thead><tr><th>วันที่</th><th>สาขา</th><th>ชื่อลูกค้า</th><th>ชื่อโปรแกรม</th><th class="num">ค่ามือ</th><th>คอมมิชชั่น</th><th class="num">คิด %</th><th class="num">ยอดที่ได้</th><th class="num">%ค่าคอมที่ได้</th><th>สถานะ</th><th>จัดการ</th></tr></thead><tbody>${rows.map((x, i) => `<tr><td data-label="วันที่">${sumDate(x.date)}</td><td data-label="สาขา">${sumEsc(x.branch)}</td><td data-label="ชื่อลูกค้า"><strong>${sumEsc(x.customer)}</strong></td><td data-label="ชื่อโปรแกรม"><small>${sumEsc(x.program)}</small></td><td data-label="ค่ามือ" class="num">${x.fee ? sumFmt(x.fee) : '—'}</td><td data-label="คอมมิชชั่น"><span class="summary-type">${sumEsc(x.source)}</span></td><td data-label="คิด %" class="num">${x.pct == null ? '—' : sumEsc(x.pct + '%')}</td><td data-label="ยอดที่ได้" class="num">${x.source === 'ค่ามือ' || x.kind === 'legacy' ? '—' : sumFmt(x.base) + sumWarnHtml(x.warn)}</td><td data-label="%ค่าคอมที่ได้" class="num emphasis">${x.source === 'ค่ามือ' || x.kind === 'legacy' ? '—' : sumFmt(x.earned)}</td><td data-label="สถานะ"><span class="summary-status ${sumStatusCls(x.status)}">${sumEsc(sumStatusText(x.status))}</span></td><td>${acts[i]}</td></tr>`).join('')}</tbody></table></div>`;
  // มือถือ: การ์ดแยกตามวัน (วันล่าสุดอยู่บน) พร้อมยอดรวมของวันนั้น
  const days = [], byDay = {};
  rows.forEach((x, i) => { const k = String(x.date || '').slice(0, 10); if (!byDay[k]) { byDay[k] = []; days.push(k); } byDay[k].push(i); });
  days.sort((a, b) => b.localeCompare(a));
  const cards = `<div class="rd-mw-cards">${days.map(k => {
    const list = byDay[k], sub = list.reduce((n, i) => n + Number(rows[i].fee || 0) + Number(rows[i].earned || 0), 0);
    return `<div class="rd-mw-day"><h3><span>${sumEsc(sumDayLabel(k))}</span><span>${list.length} รายการ · ${sumFmt(sub)}</span></h3>${list.map(i => sumCard(rows[i], acts[i])).join('')}</div>`;
  }).join('')}</div>`;
  el.innerHTML = table + cards;
  lucide.createIcons();
}
// ขอแก้ไขค่ามือ/ค่าคอมจากเมนูนี้ได้เลย (คุณออม 29/10) — ปุ่มเดียวต่อบิล บนแถวแรกของบิลนั้น
function sumBillMenu(x, seen) {
  const first = !seen.has(x.id);
  seen.add(x.id);
  const es = x.es || {};
  const pending = es.request_status === 'รออนุมัติ';
  const canEdit = first && es.has_own_lines && !pending;
  const menu = typeof rowMenu === 'function'
    ? rowMenu([['eye', 'ดูรายละเอียด', `histViewBill('${x.id}')`], canEdit && ['pencil', 'ขอแก้ไขค่ามือ/ค่าคอม', `histDoEditBill('${x.id}')`], first && es.has_own_lines && pending && ['pencil', 'แก้รายการเบิก', `histDoEditBill('${x.id}')`]])
    : `<button class="btn btn-ghost btn-icon btn-sm" onclick="histViewBill('${x.id}')"><i data-lucide="eye"></i></button>`;
  return (first && pending ? '<span class="badge badge-pending" title="แก้ไขแล้ว รอคุณออมอนุมัติ" style="margin-right:4px;">รออนุมัติแก้ไข</span>' : '') + menu;
}
// รอบจ่าย 26–25 ของวันที่ให้มา (ใช้ตัวคำนวณเดียวกับหน้าเทียบกับ ERP ถ้าโหลดแล้ว)
function sumCycle(today) {
  if (typeof ErpCompare !== 'undefined' && ErpCompare.payrollPeriod) return ErpCompare.payrollPeriod(today);
  const [y, m, d] = String(today).slice(0, 10).split('-').map(Number);
  let sy = y, sm = m; if (d < 26) { sm = m - 1; if (sm < 1) { sm = 12; sy = y - 1; } }
  let ey = sy, em = sm + 1; if (em > 12) { em = 1; ey = sy + 1; }
  const p2 = n => String(n).padStart(2, '0');
  return { from: `${sy}-${p2(sm)}-26`, to: `${ey}-${p2(em)}-25` };
}
// ปุ่มช่วงเวลา: กดช่วงสำเร็จรูป = ล้างช่วงวันที่ที่เลือกเองและปิดแถวปฏิทิน (คุณออม 13/11)
function sumPeriod(v) {
  summaryLayoutPeriod = v; summaryLayoutFrom = ''; summaryLayoutTo = '';
  ['sum-from', 'sum-to'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
  sumRangeShow(false);
  sumPeriodPaint();
  sumRender();
  if (typeof mineSumStockRender === 'function') mineSumStockRender();
}
function sumRangeShow(open) {
  const row = document.getElementById('sum-range'), btn = document.getElementById('sum-range-btn');
  if (row) row.classList.toggle('open', !!open);
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}
function sumRangeToggle() {
  const row = document.getElementById('sum-range');
  sumRangeShow(!(row && row.classList.contains('open')));
}
// เลือกวันเองจากปฏิทิน: ใส่วันเดียวก็ได้ (ตั้งแต่… / ถึง…) · ลบวันออกหมด = กลับไป "วันนี้" (คุณออม 18/12)
function sumRange() {
  summaryLayoutFrom = (document.getElementById('sum-from') || {}).value || '';
  summaryLayoutTo = (document.getElementById('sum-to') || {}).value || '';
  summaryLayoutPeriod = summaryLayoutFrom || summaryLayoutTo ? 'custom' : 'today';
  sumPeriodPaint();
  sumRender();
  if (typeof mineSumStockRender === 'function') mineSumStockRender();
}
function sumPeriodPaint() {
  if (typeof mineConfirmBar === 'function') mineConfirmBar();   // แถบยืนยันส่งสรุป: เฉพาะวันนี้/เมื่อวาน (19/12)
  const custom = summaryLayoutPeriod === 'custom';
  document.querySelectorAll('#sum-period-seg button').forEach(b => b.classList.toggle('on', b.dataset.period === summaryLayoutPeriod));
  const btn = document.getElementById('sum-range-btn'), label = document.getElementById('sum-range-label');
  if (btn) btn.classList.toggle('on', custom);
  if (label) {
    let a = summaryLayoutFrom, b = summaryLayoutTo;
    if (a && !b) b = a; else if (b && !a) a = b;
    if (a && b && a > b) { const t = a; a = b; b = t; }
    label.textContent = !custom ? 'เลือกวันที่' : a && b ? (a === b ? sumShortDate(a) : sumShortDate(a).slice(0, 5) + ' – ' + sumShortDate(b)) : a ? 'ตั้งแต่ ' + sumShortDate(a) : 'ถึง ' + sumShortDate(b);
  }
  // แท็บคลังสินค้า (stock-mine.js) ยังรู้จักแค่ช่วงเดิม — บอกพนักงานตรง ๆ เมื่อเลือกช่วงที่แท็บนั้นกรองไม่ได้
  const note = document.getElementById('sum-stock-note');
  if (note) note.classList.toggle('on', custom || summaryLayoutPeriod === 'yesterday');
}
function sumBranch(v) { summaryLayoutBranch = v; sumRender(); }
function sumTab(v,b) { summaryLayoutStatus = v; document.querySelectorAll('#sum-layout-tabs button').forEach(x => x.classList.remove('active')); b.classList.add('active'); sumRender(); }
renderHistory = function(container) {
  // (คุณออม 13/11) หน้า "ผลงานของฉัน": หัวหน้า + ช่วงเวลา → สรุป 3 กล่อง + ตารางแยกประเภท → ตัวกรองสถานะ/สาขา → รายการ
  // ทุกบล็อกต้องเป็นลูกตรงของ .summary-preview (แท็บคลังสินค้าใน stock-mine.js ซ่อนตามนั้น) และ id เดิมของตัวเลขคงไว้ทั้งหมด
  // (คุณออม 18/12) เหลือ วันนี้ (เปิดมาเจอก่อน) / เมื่อวาน / รอบจ่ายปัจจุบัน + ปุ่มเลือกวันที่ (วันเดียวหรือช่วงวัน)
  const periods = [['today','วันนี้'],['yesterday','เมื่อวาน'],['cycle','รอบจ่ายปัจจุบัน']];
  const bkRow = (label, countId, fullCell, moneyId, okId, key) => `<div class="r" role="row"${key ? ` data-bk="${key}"` : ''}><span class="c" role="rowheader">${label}</span><span class="c" role="cell" id="${countId}">–</span><span class="c" role="cell">${fullCell}</span><span class="c" role="cell"><b id="${moneyId}">–</b><small id="${okId}">ตรวจแล้ว –</small></span></div>`;
  container.innerHTML = `<div class="summary-preview rd-mw">
    <div class="summary-welcome">
      <div class="rd-mw-head"><h1>ผลงานของฉัน <span class="title-note">(ที่พนักงานส่ง)</span></h1><p>ค่ามือ ค่าคอม และสถานะการตรวจของแต่ละรายการ</p></div>
      <div class="rd-mw-period">
        <div class="rd-mw-seg" id="sum-period-seg" role="group" aria-label="ช่วงเวลา">${periods.map(([v, t]) => `<button type="button" data-period="${v}"${v === 'today' ? ' class="on"' : ''} onclick="sumPeriod(this.dataset.period)">${t}</button>`).join('')}</div>
        <button type="button" class="rd-mw-datebtn" id="sum-range-btn" aria-expanded="false" aria-controls="sum-range" title="เลือกช่วงวันที่เอง" onclick="sumRangeToggle()"><i data-lucide="calendar-days"></i><span id="sum-range-label">เลือกวันที่</span></button>
      </div>
      <button type="button" class="rd-mw-oldsheet" title="ดูแบบใบลงค่ามือ/ค่าคอมกระดาษ (ของตัวเอง ทีละวัน)" onclick="oldSheetOpen(summaryLayoutPeriod === 'yesterday' ? sumShiftDay(todayISO(), -1) : (summaryLayoutFrom && (!summaryLayoutTo || summaryLayoutTo === summaryLayoutFrom) ? summaryLayoutFrom : ''))"><i data-lucide="file-text"></i>ใบสรุปแบบเดิม</button>
      <div class="rd-mw-range" id="sum-range">
        <label>วันที่ / ตั้งแต่<input type="date" id="sum-from" onchange="sumRange()"></label>
        <label>ถึง (เว้นว่างได้ถ้าดูวันเดียว)<input type="date" id="sum-to" onchange="sumRange()"></label>
        <button type="button" class="rd-mw-clear" onclick="sumPeriod('today')">ล้างวันที่</button>
      </div>
      <div class="rd-mw-stocknote" id="sum-stock-note">แท็บคลังสินค้ายังกรองตามช่วงนี้ไม่ได้ — แสดงย้อนหลัง 7 วัน</div>
    </div>
    <div id="hist-db-status" style="display:none;margin:0 0 14px;padding:9px 14px;font-size:.82rem;border-radius:8px;background:var(--gray-100);"></div>
    <div class="rd-mw-sum is-loading">
      <div class="rd-mw-hero">
        <div><span class="lb">ค่ามือ</span><b id="sum-fee">–</b><small id="sum-fee-ok">ตรวจแล้ว –</small></div>
        <div><span class="lb">ค่าคอม</span><b id="sum-total-comm">–</b><small id="sum-comm-ok">ตรวจแล้ว –</small></div>
        <div class="money"><span class="lb">รวมได้</span><b id="sum-grand">–</b><small id="sum-grand-ok">ตรวจแล้ว –</small></div>
      </div>
      <div class="rd-mw-bk" role="table" aria-label="แยกตามประเภท">
        <div class="r hd" role="row"><span class="c" role="columnheader">ประเภท</span><span class="c" role="columnheader">รายการ</span><span class="c" role="columnheader">ปิดยอดได้</span><span class="c" role="columnheader">ได้เงิน</span></div>
        ${bkRow('อัพเซลส์', 'sum-n-upsell', '<span id="sum-perf-upsell">–</span>', 'sum-upsell', 'sum-upsell-ok')}
        ${bkRow('ขายเพิ่ม', 'sum-n-cross', '<span id="sum-perf-cross">–</span>', 'sum-cross', 'sum-cross-ok')}
        ${bkRow('ขายสินค้า', 'sum-n-product', '<span id="sum-perf-product">–</span>', 'sum-product', 'sum-product-ok')}
        ${bkRow('มัดจำทางแชท', 'sum-n-deposit', '<span id="sum-perf-deposit">–</span>', 'sum-deposit', 'sum-deposit-ok', 'deposit')}
        ${bkRow('มาจ่ายเพิ่ม-แชท', 'sum-n-visit', '<span id="sum-perf-visit">–</span>', 'sum-visit', 'sum-visit-ok', 'visit')}
        ${bkRow('ค่ามือ', 'sum-n-fee', '—', 'sum-total-fee', 'sum-bk-fee-ok', 'fee')}
        <div class="r" role="row" data-bk="legacy" style="display:none;"><span class="c" role="rowheader">ค่ามือ-จากชีต</span><span class="c" role="cell">– เคส</span><span class="c" role="cell">—</span><span class="c" role="cell"><b id="sum-legacy-fee">–</b></span></div>
        <div class="r tot" role="row"><span class="c" role="rowheader">รวม</span><span class="c" role="cell"></span><span class="c" role="cell" id="sum-perf-total">–</span><span class="c" role="cell"><b id="sum-bk-total">–</b></span></div>
      </div>
      <p class="rd-mw-hint" id="sum-legacy-note" style="display:none;color:var(--red-600,#dc2626);font-weight:600;">ค่ามือ-จากชีต ยังไม่แยกรายการ อ้างอิงยอดรวมรายวันตามรายงานสรุปประจำวัน</p>
      <p class="rd-mw-hint"><span class="rd-mw-unit">หน่วย: บาท · </span>ยอดนี้รวมรายการที่รอผู้ตรวจด้วย</p>
    </div>
    <div class="summary-toolbar">
      <div class="summary-tabs" id="sum-layout-tabs"><button class="active" data-status="all" onclick="sumTab(this.dataset.status,this)">ทั้งหมด</button><button data-status="รอตรวจสอบ" onclick="sumTab(this.dataset.status,this)">รอตรวจสอบ</button><button data-status="อนุมัติแล้ว" onclick="sumTab(this.dataset.status,this)">ตรวจแล้ว</button><button data-status="ตีกลับ" onclick="sumTab(this.dataset.status,this)">รอแก้ไข</button></div>
      <label class="summary-branch"><i data-lucide="map-pin"></i><select aria-label="สาขา" onchange="sumBranch(this.value)"><option value="">ทุกสาขา</option><option>พิษณุโลก</option><option>กำแพงเพชร</option><option>แม่สอด</option><option>นครสวรรค์</option></select></label>
    </div>
    <div id="sum-layout-table" class="summary-table-wrap"></div>
  </div>`;
  sumBkGate(container);
  summaryLayoutPeriod = 'today'; summaryLayoutStatus = 'all'; summaryLayoutBranch = ''; summaryDeposits = [];
  summaryLayoutFrom = ''; summaryLayoutTo = '';
  histLoadRemote();
  DB.getMyDepositsSupabase().then(d => { summaryDeposits = d; if (historyRemote) sumRender(); });
  DB.myLegacyHandfeeSupabase().then(d => { summaryLegacyFee = d; if (historyRemote) sumRender(); });
  lucide.createIcons();
};

