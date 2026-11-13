/**
 * ARANA Staff — กล้องถ่ายรูปฟอร์มคลังสินค้า (คุณออม 14/11, SQL ไฟล์ 31)
 * ใช้กับ เบิกใช้ / รับเข้า / โอนออก / รับโอน
 *  - ถ่ายจากกล้องในระบบเท่านั้น (กล้องหลัง) · เลือกรูปเก่าจากเครื่องไม่ได้
 *    ถ้าเครื่องเปิดกล้องในหน้าเว็บไม่ได้เลย → ใช้ช่องถ่ายรูปของเครื่อง (capture=environment)
 *  - ถ่ายได้หลายรูปต่อใบ (ไม่เกิน 10 รูป ตามที่ฐานข้อมูลรับ)
 *  - ระบบพิมพ์ วันที่ เวลา (เวลาไทย) · ชื่อเล่นพนักงาน · สาขา · ประเภทใบ ลงบนรูปให้เอง แล้วย่อรูปแบบเดียวกับตอนส่ง
 *  - ลายนิ้วมือรูป (dHash 64 บิต) คิดจากรูปก่อนพิมพ์ข้อความ → ฐานข้อมูลเทียบกับรูปของใบอื่นในสาขาเดียวกัน 30 วัน (ผู้ตรวจเห็นป้าย "รูปซ้ำใบก่อน")
 *    และเตือนพนักงานทันทีถ้ารูปเหมือนรูปที่ถ่ายไปแล้วในใบเดียวกัน
 * ฟังก์ชันคิดล้วน ๆ (ข้อความบนรูป / ลายนิ้วมือ / ระยะห่าง / ย้อนหลังกี่วัน) อยู่ด้านบน — ทดสอบได้ใน tests/stock-forms-1114.test.cjs
 */
const StockCam = {
  MAX_PHOTOS: 10,
  DUP_DIST: 5,         // ลายนิ้วมือต่างกันไม่เกิน 5 บิต = ถือว่ารูปเดียวกัน
  FULL_SIDE: 1280, FULL_Q: 0.72,
  KIND_WORD: { out: 'เบิกใช้', in: 'รับเข้า', transfer: 'โอนออก', receive: 'รับโอน' },

  // ── ฟังก์ชันคิดล้วน ๆ ─────────────────────────────────────
  // วันที่ พ.ศ. + เวลา ตามเวลาไทย เช่น "14/11/2569 14:32"
  thaiStamp(d) {
    const p = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d instanceof Date ? d : new Date(d)).forEach(x => { p[x.type] = x.value; });
    return `${p.day}/${p.month}/${Number(p.year) + 543} ${p.hour}:${p.minute}`;
  },
  // ชื่อบนรูป: ชื่อเล่น (ไม่มีชื่อเล่น → ชื่อจริงคำแรก)
  staffLabel(user) {
    const nick = String((user && user.nickname) || '').trim();
    return nick || String((user && user.name) || '').trim().split(/\s+/)[0] || '-';
  },
  // ข้อความ 2 บรรทัดที่พิมพ์ลงรูป
  stampLines({ at, user, branch, kind }) {
    return [`${this.thaiStamp(at || new Date())} · ${this.staffLabel(user)}`, `${branch || '-'} · ${this.KIND_WORD[kind] || kind || '-'}`];
  },
  // dHash: ค่าความสว่าง 9 คอลัมน์ x 8 แถว (72 ตัว) → เลขฐาน 16 ยาว 16 ตัว
  dHashFromGray(gray) {
    if (!gray || gray.length < 72) return null;
    let hex = '';
    for (let r = 0; r < 8; r++) {
      for (let half = 0; half < 2; half++) {
        let nib = 0;
        for (let c = half * 4; c < half * 4 + 4; c++) nib = (nib << 1) | (gray[r * 9 + c] > gray[r * 9 + c + 1] ? 1 : 0);
        hex += nib.toString(16);
      }
    }
    return hex;
  },
  validHash(h) { return typeof h === 'string' && /^[0-9a-f]{16}$/.test(h); },
  // รูปพื้นเรียบ (ปิดเลนส์ / มืดทั้งรูป) ไม่นับว่าซ้ำ
  blankHash(h) { return h === '0000000000000000' || h === 'ffffffffffffffff'; },
  // จำนวนบิตที่ต่างกัน (ลายนิ้วมือไม่ถูกต้อง = 64)
  hamming(a, b) {
    if (!this.validHash(a) || !this.validHash(b)) return 64;
    let n = 0;
    for (let i = 0; i < 16; i++) {
      let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
      while (x) { n += x & 1; x >>= 1; }
    }
    return n;
  },
  // รูปในใบเดียวกันที่เหมือนรูปนี้ (คืนลำดับรูป หรือ -1)
  findDup(hash, photos, skipId) {
    if (!this.validHash(hash) || this.blankHash(hash)) return -1;
    return (photos || []).findIndex(p => p && p.id !== skipId && this.validHash(p.hash) && !this.blankHash(p.hash) && this.hamming(hash, p.hash) <= this.DUP_DIST);
  },
  // บันทึกย้อนหลังกี่วัน: วันที่ในใบ เทียบวันที่กดบันทึก (เวลาไทย)
  backdateDays(logDate, createdAt) {
    if (!logDate) return 0;
    const made = createdAt ? new Date(createdAt) : new Date();
    if (isNaN(made)) return 0;
    const madeDay = made.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
    const diff = Math.round((Date.parse(madeDay + 'T00:00:00Z') - Date.parse(String(logDate).slice(0, 10) + 'T00:00:00Z')) / 864e5);
    return Number.isFinite(diff) && diff > 0 ? diff : 0;
  },

  // ── ทำรูป: ย่อ + ลายนิ้วมือ + พิมพ์ข้อความ ─────────────────
  _canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; },
  hashOf(source, w, h) {
    try {
      const c = this._canvas(9, 8), x = c.getContext('2d');
      x.drawImage(source, 0, 0, w, h, 0, 0, 9, 8);
      const d = x.getImageData(0, 0, 9, 8).data, gray = [];
      for (let i = 0; i < 72; i++) gray.push(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
      return this.dHashFromGray(gray);
    } catch (e) { return null; }
  },
  burn(ctx, W, H, lines) {
    const fs = Math.max(14, Math.round(Math.min(W, H) * 0.038)), lh = Math.round(fs * 1.35), pad = Math.round(fs * 0.5);
    const boxH = lines.length * lh + pad * 2;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, H - boxH, W, boxH);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'top';
    ctx.font = `600 ${fs}px "IBM Plex Sans Thai", "Prompt", sans-serif`;
    lines.forEach((t, i) => ctx.fillText(t, pad, H - boxH + pad + i * lh, W - pad * 2));
  },
  // source = <video> หรือ <img> → { id, data, hash, at, cam }
  make(source, sw, sh, info) {
    const scale = Math.min(1, this.FULL_SIDE / Math.max(sw || 1, sh || 1));
    const W = Math.max(1, Math.round(sw * scale)), H = Math.max(1, Math.round(sh * scale));
    const c = this._canvas(W, H), ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(source, 0, 0, W, H);
    const hash = this.hashOf(c, W, H);   // ก่อนพิมพ์ข้อความ
    const at = new Date();
    this.burn(ctx, W, H, this.stampLines({ at, user: info.user, branch: info.branch, kind: info.kind }));
    return { id: 'cam_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), data: c.toDataURL('image/jpeg', this.FULL_Q), hash, at: at.toISOString(), cam: true };
  },

  // ── หน้ากล้อง ─────────────────────────────────────────────
  _o: null,      // { kind, branch, photos(), onAdd(p), onRemove(id) }
  _stream: null,
  _busy: false,
  esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  hasLiveCamera() { return !!(typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia); },

  async open(opts) {
    this._o = opts;
    if ((opts.photos() || []).length >= this.MAX_PHOTOS) { Toast.show(`ถ่ายได้ไม่เกิน ${this.MAX_PHOTOS} รูปต่อใบ`, 'warning'); return; }
    if (!this.hasLiveCamera()) { this._fileFallback(); return; }
    this._paint();
    try {
      this._stream = await navigator.mediaDevices.getUserMedia({ audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      const v = document.getElementById('scam-video');
      if (!v) { this._stop(); return; }
      v.srcObject = this._stream;
      await v.play().catch(() => {});
    } catch (e) {
      this.close();
      if (e && /NotFound|NotReadable|Overconstrained/i.test(e.name || '')) { this._fileFallback(); return; }
      Toast.show('เปิดกล้องไม่ได้ — กรุณากด "อนุญาต" ให้ใช้กล้อง แล้วลองใหม่', 'error', 6000);
    }
  },
  _paint() {
    document.getElementById('scam')?.remove();
    const o = this._o, word = this.KIND_WORD[o.kind] || '';
    const el = document.createElement('div');
    el.id = 'scam'; el.className = 'scam'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'ถ่ายรูป' + word);
    el.innerHTML = `<div class="scam-top"><b>ถ่ายรูป${this.esc(word)}</b><span id="scam-count" class="scam-count"></span>
        <button type="button" class="scam-done" onclick="StockCam.close()">เสร็จ</button></div>
      <div class="scam-stage"><video id="scam-video" playsinline autoplay muted></video></div>
      <div id="scam-warn" class="scam-warn" hidden></div>
      <div id="scam-strip" class="scam-strip"></div>
      <div class="scam-bar"><button type="button" id="scam-shot" class="scam-shot" aria-label="ถ่ายรูป" onclick="StockCam.shoot()"></button></div>`;
    document.body.appendChild(el);
    this._strip();
  },
  _strip() {
    const list = this._o ? this._o.photos() || [] : [];
    const c = document.getElementById('scam-count');
    if (c) c.textContent = `${list.length}/${this.MAX_PHOTOS} รูป`;
    const s = document.getElementById('scam-strip');
    if (s) s.innerHTML = list.map(p => `<img src="${this.esc(p.data)}" alt="" />`).join('');
    const b = document.getElementById('scam-shot');
    if (b) b.disabled = list.length >= this.MAX_PHOTOS;
  },
  shoot() {
    const v = document.getElementById('scam-video');
    if (!v || !v.videoWidth || this._busy) return;
    this._busy = true;
    try { this._add(this.make(v, v.videoWidth, v.videoHeight, this._info())); }
    finally { this._busy = false; }
  },
  _info() { return { kind: this._o.kind, branch: this._o.branch, user: typeof currentUser !== 'undefined' ? currentUser : null }; },
  _add(p) {
    const list = this._o.photos() || [];
    if (list.length >= this.MAX_PHOTOS) { Toast.show(`ถ่ายได้ไม่เกิน ${this.MAX_PHOTOS} รูปต่อใบ`, 'warning'); return; }
    const dup = this.findDup(p.hash, list);
    if (dup >= 0) p.dupLocal = true;
    this._o.onAdd(p);
    this._strip();
    const w = document.getElementById('scam-warn');
    if (dup >= 0) {
      if (w) { w.hidden = false; w.innerHTML = `รูปนี้เหมือนรูปที่ ${dup + 1} ในใบนี้ <button type="button" onclick="StockCam.dropLast('${p.id}')">ลบรูปนี้</button>`; }
      else Toast.show(`รูปนี้เหมือนรูปที่ ${dup + 1} ในใบนี้ — ถ้าถ่ายซ้ำ กดลบรูปได้`, 'warning', 6000);
    } else if (w) w.hidden = true;
  },
  dropLast(id) {
    if (this._o && this._o.onRemove) this._o.onRemove(id);
    const w = document.getElementById('scam-warn'); if (w) w.hidden = true;
    this._strip();
  },
  _stop() { if (this._stream) { this._stream.getTracks().forEach(t => t.stop()); this._stream = null; } },
  close() {
    this._stop();
    document.getElementById('scam')?.remove();
    if (this._o && this._o.onClose) this._o.onClose();
  },
  // เครื่องที่เปิดกล้องในหน้าเว็บไม่ได้: ช่องถ่ายรูปของเครื่อง (กล้องหลัง ไม่ใช่คลังรูป)
  _fileFallback() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
    inp.style.display = 'none';
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      inp.remove();
      if (!f) return;
      const url = URL.createObjectURL(f), img = new Image();
      img.onload = () => {
        try { this._add(this.make(img, img.naturalWidth, img.naturalHeight, this._info())); }
        finally { URL.revokeObjectURL(url); }
      };
      img.onerror = () => { URL.revokeObjectURL(url); Toast.show('อ่านรูปไม่ได้ กรุณาถ่ายใหม่', 'error'); };
      img.src = url;
    };
    document.body.appendChild(inp);
    inp.click();
  },

  // รูปย่อในฟอร์ม (ลำดับ + ป้ายรูปซ้ำ + ปุ่มลบ) — onDel = ชื่อฟังก์ชันลบ เช่น 'invRemovePhoto'
  thumbsHtml(list, onDel) {
    return (list || []).map((p, i) => `<div class="photo-thumb-wrap rds-thumb">
      <img src="${this.esc(p.data)}" class="photo-thumb" alt="รูปที่ ${i + 1}" onerror="this.style.display='none'" />
      <span class="rds-thumb-no">${i + 1}</span>${p.dupLocal ? '<span class="rds-thumb-dup">ซ้ำ</span>' : ''}
      <button type="button" class="photo-thumb-del" aria-label="ลบรูปที่ ${i + 1}" onclick="${onDel}('${this.esc(p.id)}')">×</button></div>`).join('');
  }
};
