/**
 * ARANA Staff — ใบสรุปแบบเดิม (คุณออม 26/12/2569 · ฐานข้อมูล 00531)
 * หน้าตาแบบใบลงค่ามือ/ค่าคอมกระดาษ · ดูอย่างเดียว เฉพาะรายการของตัวเอง ทีละวัน
 * เปิดจากปุ่ม "ใบสรุปแบบเดิม" ที่หน้า "ผลงานของฉัน"
 */
const OS_KINDS = [['fee', 'ค่ามือ'], ['upsell', 'อัพเซล'], ['cross', 'ขายเพิ่ม'], ['product', 'ขายของ']];
let osDate = '';
const osEsc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const osNum = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const osFmt = n => osNum(n).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const osThaiDate = iso => { const p = String(iso || '').slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${Number(p[0]) + 543}` : '-'; };
const osShift = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// รวมจำนวนรายการ + เงิน ของแต่ละชนิด (ใช้ทั้งหน้าจอและชุดทดสอบ)
function osTotals(rows) {
  const t = { fee: { n: 0, amt: 0 }, upsell: { n: 0, amt: 0 }, cross: { n: 0, amt: 0 }, product: { n: 0, amt: 0 }, all: 0 };
  (rows || []).forEach(r => { const k = t[r.kind] ? r.kind : 'cross'; t[k].n += 1; t[k].amt += osNum(r.amount); t.all += osNum(r.amount); });
  return t;
}
function osTableHtml(rows) {
  if (!rows || !rows.length) return '<p style="text-align:center;color:var(--gray-500);padding:26px 0;">วันนี้ยังไม่มีรายการที่บันทึก</p>';
  const t = osTotals(rows);
  const cell = (r, k) => `<td class="n">${r.kind === k ? osFmt(r.amount) : '-'}</td>`;
  const body = rows.map((r, i) => `<tr><td class="c">${i + 1}</td>
    <td><div>${osEsc([r.hn, r.customer].filter(Boolean).join(' ') || '-')}</div><div class="it">${osEsc(r.item || '-')}</div></td>
    ${OS_KINDS.map(([k]) => cell(r, k)).join('')}</tr>`).join('');
  return `<table class="os-table"><colgroup><col style="width:9%"><col><col style="width:14%"><col style="width:15%"><col style="width:15%"><col style="width:15%"></colgroup>
    <tbody><tr><th>ที่</th><th>ลูกค้า / รายการ</th>${OS_KINDS.map(([, l]) => `<th>${l}</th>`).join('')}</tr>${body}
      <tr class="tot"><td colspan="2">จำนวนรายการ</td>${OS_KINDS.map(([k]) => `<td class="n">${t[k].n || '-'}</td>`).join('')}</tr>
      <tr class="tot"><td colspan="2">รวมเงิน</td>${OS_KINDS.map(([k]) => `<td class="n">${t[k].n ? osFmt(t[k].amt) : '-'}</td>`).join('')}</tr>
    </tbody></table>
    <div class="os-grand">รวมทั้งหมด ${osFmt(t.all)}</div>`;
}
async function osLoad() {
  const box = document.getElementById('os-body'); if (!box) return;
  const lab = document.getElementById('os-date-label'); if (lab) lab.textContent = osThaiDate(osDate);
  const next = document.getElementById('os-next'); if (next) next.disabled = osDate >= todayISO();
  box.innerHTML = '<p style="text-align:center;color:var(--gray-500);padding:26px 0;">กำลังโหลด...</p>';
  const want = osDate;
  try {
    const d = await DB.oldSheetSupabase(want);
    if (want !== osDate || !document.getElementById('os-body')) return;
    const who = document.getElementById('os-who');
    if (who) who.textContent = [currentUser.nickname || currentUser.name || '', (d && d.branch) || currentUser.branch || ''].filter(Boolean).join(' · ');
    box.innerHTML = osTableHtml((d && d.rows) || []);
  } catch (e) {
    console.error('oldSheet error:', e);
    if (want === osDate) box.innerHTML = '<p style="text-align:center;color:var(--red-600,#dc2626);padding:26px 0;">โหลดไม่สำเร็จ ลองกดใหม่อีกครั้ง</p>';
  }
}
function osMove(n) { const d = osShift(osDate, n); if (d > todayISO()) return; osDate = d; osLoad(); }
function osPick(v) { if (!v || v > todayISO()) return; osDate = v; osLoad(); }
function oldSheetOpen(date) {
  osDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) && date <= todayISO() ? date : todayISO();
  openModal(`<div class="modal os-modal" style="max-width:560px;">
    <div class="modal-header"><h3 class="modal-title">ใบสรุปแบบเดิม</h3><button class="modal-close btn btn-ghost btn-icon btn-sm" onclick="closeModalDirect()" aria-label="ปิด"><i data-lucide="x"></i></button></div>
    <div class="modal-body">
      <div class="os-bar">
        <button type="button" class="btn btn-ghost btn-sm" onclick="osMove(-1)" aria-label="วันก่อนหน้า">&lsaquo;</button>
        <label class="os-date"><span id="os-date-label">${osThaiDate(osDate)}</span><input type="date" max="${todayISO()}" value="${osDate}" onchange="osPick(this.value)" aria-label="เลือกวันที่"></label>
        <button type="button" class="btn btn-ghost btn-sm" id="os-next" onclick="osMove(1)" aria-label="วันถัดไป">&rsaquo;</button>
      </div>
      <div class="os-who" id="os-who"></div>
      <div id="os-body"></div>
      <p class="os-note">ดูอย่างเดียว · ถ้ารายการผิดให้กด "ขอแก้ไข" ที่รายการนั้นในหน้าผลงานของฉัน</p>
    </div></div>`);
  if (typeof lucide !== 'undefined') lucide.createIcons();
  osLoad();
}
if (typeof module !== 'undefined' && module.exports) module.exports = { osTotals, osTableHtml, osThaiDate, osShift };
