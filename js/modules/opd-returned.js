/**
 * เบิก OPD ที่บัญชีตีกลับ (คุณออม 27/12 · ฐานข้อมูล 00567)
 * แสดงบนหน้าแรกและหน้า "ผลงานของฉัน": ลูกค้า + เหตุผลจากบัญชี + ปุ่มแก้รายการเบิก / ส่งให้บัญชีตรวจอีกครั้ง
 * เห็นและส่งได้เฉพาะรายการที่ตัวเองลง · ไม่มีใบตีกลับ = ไม่แสดงอะไรเลย
 */
const OpdReturned = {
  rows: [], cur: null, photos: [], seq: 0,
  esc: v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  day: d => `${String(d).slice(8, 10)}/${String(d).slice(5, 7)}/${Number(String(d).slice(0, 4)) + 543}`,

  // วางกล่องไว้บนสุดของหน้า แล้วโหลดทีหลัง (โหลดไม่สำเร็จ = ไม่แสดง ไม่กวนหน้าหลัก)
  async mount(container, before) {
    const seq = ++this.seq, box = document.createElement('div');
    box.id = 'opd-returned';
    const root = container.firstElementChild || container;
    root.insertBefore(box, before && before.parentNode === root ? before : root.firstChild);
    try { const r = await DB.myReturnedSuppliesSupabase(); if (seq !== this.seq || !box.isConnected) return; this.rows = Array.isArray(r) ? r : []; }
    catch (e) { console.warn('my_returned_supplies:', e && e.message); return; }
    this.paint();
  },
  paint() {
    const box = document.getElementById('opd-returned'); if (!box) return;
    const e = this.esc;
    box.innerHTML = !this.rows.length ? '' : `<section class="opdr" aria-label="บัญชีตีกลับใบเบิก OPD">
      <h2>บัญชีตีกลับใบเบิก OPD ${this.rows.length} ใบ</h2>
      ${this.rows.map((r, i) => `<div class="opdr-item">
        <b>${e(r.hn)} ${e(r.customer)}</b><small>${this.day(r.date)} · สาขา${e(r.branch)}</small>
        <p class="opdr-why"><span>เหตุผลจากบัญชี</span>${e(r.note || '-')}</p>
        <p class="opdr-lines">ของที่เบิกไว้: ${(r.lines || []).map(l => `${e(l.name)} ${e(l.qty)} ${e(l.unit || '')}`.trim()).join(' · ')}</p>
        ${r.waiting ? '<p class="opdr-lines">แก้ค่ามือ/ค่าคอมไว้ ยังรออนุมัติ จึงแก้รายการเบิกไม่ได้ตอนนี้</p>' : ''}
        <div class="opdr-btns">${r.waiting ? '' : `<button type="button" class="btn btn-primary" onclick="OpdReturned.edit(${i})">แก้รายการเบิก</button>`}
          <button type="button" class="btn btn-ghost" onclick="OpdReturned.ask(${i})">แนบรูป / ส่งตรวจอีกครั้ง</button></div>
      </div>`).join('')}</section>`;
  },
  edit(i) { const r = this.rows[i]; if (r) histDoEditBill(r.billId); },
  ask(i) {
    const r = this.rows[i]; if (!r) return;
    this.cur = r; this.photos = [];
    openModal(`<div class="modal" style="max-width:460px;"><div class="modal-header"><h3 class="modal-title">ส่งให้บัญชีตรวจอีกครั้ง</h3></div>
      <div class="modal-body">
        <p style="margin:0 0 10px;"><b>${this.esc(r.hn)} ${this.esc(r.customer)}</b><br>เหตุผลจากบัญชี: ${this.esc(r.note || '-')}</p>
        <p style="margin:0 0 12px;color:var(--gray-600);font-size:.9rem;">ใช้เมื่อเพิ่มรูป หรือรายการเบิกถูกแล้ว · ถ้าชื่อของหรือจำนวนผิด ให้กด "แก้รายการเบิก" แทน</p>
        <label class="btn btn-ghost" style="cursor:pointer;">ถ่ายหรือเลือกรูปใบ OPD<input type="file" accept="image/*" multiple style="position:absolute;opacity:0;width:1px;height:1px;" onchange="OpdReturned.pick(event)"></label>
        <div id="opdr-ph" class="opdr-ph"></div>
        <label for="opdr-note" style="display:block;margin:12px 0 4px;">ข้อความถึงบัญชี (ไม่แนบรูป ต้องใส่)</label>
        <textarea id="opdr-note" class="form-input" rows="3" maxlength="300" placeholder="เช่น เขียนเพิ่มในใบ OPD แล้ว / ส่วนที่ลงไว้ถูกแล้ว"></textarea>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-ghost" onclick="closeModalDirect()">ยกเลิก</button>
        <button type="button" class="btn btn-primary" id="opdr-send" onclick="OpdReturned.send()">ส่งให้บัญชีตรวจ</button></div></div>`);
  },
  async pick(ev) {
    const input = ev.target, files = Array.from(input.files || []).filter(f => f.type.startsWith('image/'));
    for (const f of files) {
      const raw = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
      this.photos.push({ name: f.name, data: await Photos.compress(raw, OPD_PHOTO_MAX, OPD_PHOTO_Q) });
    }
    input.value = ''; this.paintPhotos();
  },
  drop(i) { this.photos.splice(i, 1); this.paintPhotos(); },
  paintPhotos() {
    const el = document.getElementById('opdr-ph'); if (!el) return;
    el.innerHTML = this.photos.map((p, i) => `<span><img src="${p.data}" alt="รูปที่ ${i + 1}"><button type="button" aria-label="ลบรูปที่ ${i + 1}" onclick="OpdReturned.drop(${i})">×</button></span>`).join('');
  },
  async send() {
    const r = this.cur, note = (document.getElementById('opdr-note')?.value || '').trim(), btn = document.getElementById('opdr-send');
    if (!r) return;
    if (!note && !this.photos.length) { Toast.show('แนบรูป หรือพิมพ์ข้อความถึงบัญชีก่อน', 'error'); return; }
    if (btn) btn.disabled = true;
    try { await DB.resendReturnedSuppliesSupabase(r.billId, { note, images: this.photos, branch_name: r.branch }); }
    catch (e) { if (btn) btn.disabled = false; Toast.show('ส่งไม่สำเร็จ: ' + DB.stockErrorText(e), 'error', 6000); return; }
    this.cur = null; this.photos = [];
    this.rows = this.rows.filter(x => x.billId !== r.billId);
    closeModalDirect(); this.paint();
    Toast.show('ส่งให้บัญชีตรวจแล้ว ✓', 'success', 4000);
  }
};
// ต่อเข้ากับหน้าแรกและหน้า "ผลงานของฉัน" โดยไม่แก้ตัวหน้าเดิม
(function hookOpdReturned() {
  const home = renderHome, hist = renderHistory;
  renderHome = function (c) { home(c); if (homeCan('history')) OpdReturned.mount(c, c.querySelector('.rd-hello')?.nextSibling); };
  renderHistory = function (c) { hist(c); OpdReturned.mount(c); };
})();
