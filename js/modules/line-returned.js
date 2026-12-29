/**
 * ค่ามือ/ค่าคอมที่ผู้ตรวจส่งกลับให้แก้ (คุณออม 29/12 · ฐานข้อมูล 00580)
 * แสดงบนหน้าแรกและหน้า "ผลงานของฉัน": ลูกค้า + เรื่องที่ให้แก้ + ปุ่มแก้ไข / ตอบกลับว่ารายการถูกแล้ว
 * เห็นเฉพาะรายการที่ตัวเองลง · ไม่มีรายการ = ไม่แสดงอะไรเลย · แก้แล้วกล่องหายเอง
 */
const LineReturned = {
  rows: [], cur: null, seq: 0,
  money: n => Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 }),
  async mount(container, before) {
    const seq = ++this.seq, box = document.createElement('div');
    box.id = 'line-returned';
    const root = container.firstElementChild || container;
    root.insertBefore(box, before && before.parentNode === root ? before : root.firstChild);
    try { const r = await DB.myReturnedLinesSupabase(); if (seq !== this.seq || !box.isConnected) return; this.rows = Array.isArray(r) ? r : []; }
    catch (e) { console.warn('my_returned_lines:', e && e.message); return; }
    this.paint();
  },
  paint() {
    const box = document.getElementById('line-returned'); if (!box) return;
    const e = OpdReturned.esc;
    box.innerHTML = !this.rows.length ? '' : `<section class="opdr" aria-label="รายการที่ผู้ตรวจส่งกลับให้แก้">
      <h2>ค่ามือ/ค่าคอมที่ต้องแก้ ${this.rows.length} รายการ</h2>
      ${this.rows.map((r, i) => `<div class="opdr-item">
        <b>${e(r.hn)} ${e(r.customer)}</b><small>${OpdReturned.day(r.date)} · สาขา${e(r.branch)}</small>
        <p class="opdr-lines">${e(r.kind)} ${e(r.program || '')} ${this.money(r.amount)} บาท</p>
        <p class="opdr-why"><span>เรื่องที่ให้แก้</span>${e(r.note || '-')}</p>
        ${r.waiting ? '<p class="opdr-lines">ใบนี้มีคำขอแก้ไขรออนุมัติอยู่ จึงแก้เพิ่มไม่ได้ตอนนี้</p>' : ''}
        <div class="opdr-btns">${r.waiting ? '' : `<button type="button" class="btn btn-primary" onclick="LineReturned.edit(${i})">แก้ไขรายการ</button>`}
          <button type="button" class="btn btn-ghost" onclick="LineReturned.ask(${i})">รายการถูกแล้ว ตอบกลับ</button></div>
      </div>`).join('')}</section>`;
  },
  edit(i) { const r = this.rows[i]; if (r) histDoEditBill(r.billId); },
  ask(i) {
    const r = this.rows[i]; if (!r) return;
    this.cur = r;
    const e = OpdReturned.esc;
    openModal(`<div class="modal" style="max-width:460px;"><div class="modal-header"><h3 class="modal-title">ตอบกลับผู้ตรวจ</h3></div>
      <div class="modal-body">
        <p style="margin:0 0 10px;"><b>${e(r.hn)} ${e(r.customer)}</b><br>เรื่องที่ให้แก้: ${e(r.note || '-')}</p>
        <label for="liner-note" style="display:block;margin:0 0 4px;">อธิบายว่ารายการนี้ถูกแล้วเพราะอะไร</label>
        <textarea id="liner-note" class="form-input" rows="3" maxlength="500" placeholder="เช่น ลูกค้าจ่ายเพิ่มหน้าร้าน 1,000 ตามใบเสร็จ"></textarea>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-ghost" onclick="closeModalDirect()">ยกเลิก</button>
        <button type="button" class="btn btn-primary" id="liner-send" onclick="LineReturned.send()">ส่งคำตอบ</button></div></div>`);
  },
  async send() {
    const r = this.cur, note = (document.getElementById('liner-note')?.value || '').trim(), btn = document.getElementById('liner-send');
    if (!r) return;
    if (!note) { Toast.show('พิมพ์ข้อความถึงผู้ตรวจก่อน', 'error'); return; }
    if (btn) btn.disabled = true;
    try { await DB.replyReturnedLineSupabase(r.id, note); }
    catch (e) { if (btn) btn.disabled = false; Toast.show('ส่งไม่สำเร็จ: ' + ((e && (e.hint || e.message)) || ''), 'error', 6000); return; }
    this.cur = null;
    this.rows = this.rows.filter(x => x.id !== r.id);
    closeModalDirect(); this.paint();
    Toast.show('ส่งคำตอบแล้ว ✓', 'success', 4000);
  }
};
// ต่อเข้ากับหน้าแรกและหน้า "ผลงานของฉัน" โดยไม่แก้ตัวหน้าเดิม (โหลดต่อจาก opd-returned.js)
(function hookLineReturned() {
  const home = renderHome, hist = renderHistory;
  renderHome = function (c) { home(c); if (homeCan('history')) LineReturned.mount(c, c.querySelector('.rd-hello')?.nextSibling); };
  renderHistory = function (c) { hist(c); LineReturned.mount(c); };
})();
