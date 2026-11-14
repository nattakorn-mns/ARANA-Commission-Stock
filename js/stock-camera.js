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
    if (s) s.innerHTML = list.map(p => `<img src="${this.esc(this.src(p))}" alt="" />`).join('');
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
    this.upload(p, this._o.kind, this._o.branch, this._o.onUploaded);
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

  // ── อัปโหลดรูปทันทีที่ถ่าย ครั้งเดียว (คุณออม 14/11) ──────────────
  // ได้ "storage:..." กลับมา → เก็บไว้ที่ p.ref · ร่าง/การส่งจริงใช้ p.ref แทนตัวรูป (ไม่อัปโหลดซ้ำ ร่างเล็กลง)
  // อัปโหลดไม่ได้ (เน็ตหลุด / ยังไม่ติดตั้ง Edge Function photos) → ใช้ตัวรูปแบบเดิม ตอนส่งจริงค่อยอัปโหลด
  STORE_KIND: { out: 'out', in: 'in', transfer: 'transfer', receive: 'transfer-receive' },
  src(p) { return typeof p === 'string' ? p : (p && (p.data || p.ref)) || ''; },
  value(p) { return typeof p === 'string' ? p : (p && (p.ref || p.data)) || ''; },
  async upload(p, kind, branch, onDone) {
    if (!p || p.ref || !/^data:image\//.test(String(p.data || '')) || typeof Photos === 'undefined' || Photos._disabled || !Photos._call) return;
    if (p._uploading) return p._uploading;
    p._uploading = (async () => {
      try {
        const thumb = await Photos.compress(p.data, Photos.THUMB_SIDE, Photos.THUMB_Q);
        const j = await Photos._call({ action: 'upload', kind: this.STORE_KIND[kind] || kind || 'out', branch: branch || '', images: [{ full: p.data, thumb }] });
        const ref = j && Array.isArray(j.paths) ? j.paths[0] : null;
        if (ref && Photos.isMarker(ref)) { p.ref = ref; if (typeof onDone === 'function') onDone(p); }
      } catch (e) {
        if (e && e.notInstalled) Photos._disabled = true;
      } finally { delete p._uploading; }
    })();
    return p._uploading;
  },
  // ก่อนส่งจริง: รอรูปที่กำลังอัปโหลดอยู่ (ไม่เกิน 15 วินาที) แล้วคืนค่าที่จะส่ง (storage:... หรือตัวรูป)
  async values(list) {
    const busy = (list || []).map(p => p && p._uploading).filter(Boolean);
    if (busy.length) await Promise.race([Promise.all(busy), new Promise(r => setTimeout(r, 15000))]);
    return (list || []).map(p => this.value(p));
  },
  // ลิงก์รูปที่ส่งจริง (ใช้แชร์เข้ากลุ่ม LINE): รูปที่อัปโหลดตอนถ่ายแล้ว + รูปที่เพิ่งอัปโหลดตอนส่ง (Photos.lastStored เรียงตามลำดับ)
  sentMarkers(values) {
    const fresh = (typeof Photos !== 'undefined' && Array.isArray(Photos.lastStored)) ? Photos.lastStored.slice() : [];
    return (values || []).map(v => (typeof Photos !== 'undefined' && Photos.isMarker(v)) ? v : fresh.shift()).filter(Boolean);
  },

  // ── ดูรูปเต็มจอ ซูมได้ (คุณออม 14/11) ─────────────────────────────
  // แตะรูปย่อ → รูปเต็มจอ · 2 นิ้วถ่าง / ลูกกลิ้งเมาส์ / แตะ 2 ครั้ง = ซูม · ลากเพื่อเลื่อน · ปุ่ม/ปัดซ้ายขวา = รูปก่อน/ถัดไป
  _lists: {},
  _v: null,
  viewList(key, i) { const l = this._lists[key]; if (l) this.view(l.map(p => this.src(p)), i); },
  view(srcs, i) {
    const list = (srcs || []).filter(Boolean);
    if (!list.length) return;
    this._v = { list, i: Math.max(0, Math.min(list.length - 1, Number(i) || 0)), z: 1, x: 0, y: 0, pts: new Map() };
    document.getElementById('szoom')?.remove();
    const el = document.createElement('div');
    el.id = 'szoom'; el.className = 'szoom'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'ดูรูปเต็มจอ');
    el.innerHTML = `<div class="szoom-top"><span id="szoom-count"></span>
        <button type="button" class="szoom-btn" onclick="StockCam.zoomBy(1.6)" aria-label="ซูมเข้า">＋</button>
        <button type="button" class="szoom-btn" onclick="StockCam.zoomBy(1/1.6)" aria-label="ซูมออก">－</button>
        <button type="button" class="szoom-close" onclick="StockCam.viewClose()">ปิด</button></div>
      <div class="szoom-stage" id="szoom-stage"><img id="szoom-img" alt="" draggable="false" /></div>
      <button type="button" class="szoom-nav szoom-prev" onclick="StockCam.viewGo(-1)" aria-label="รูปก่อน">‹</button>
      <button type="button" class="szoom-nav szoom-next" onclick="StockCam.viewGo(1)" aria-label="รูปถัดไป">›</button>`;
    document.body.appendChild(el);
    const st = el.querySelector('#szoom-stage');
    st.addEventListener('wheel', e => { e.preventDefault(); this.zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
    st.addEventListener('dblclick', () => this.zoomBy(this._v.z > 1 ? 1 / this._v.z : 2.5));
    st.addEventListener('pointerdown', e => this._pDown(e));
    st.addEventListener('pointermove', e => this._pMove(e));
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => st.addEventListener(t, e => this._pUp(e)));
    this._key = e => { if (e.key === 'Escape') this.viewClose(); else if (e.key === 'ArrowRight') this.viewGo(1); else if (e.key === 'ArrowLeft') this.viewGo(-1); };
    document.addEventListener('keydown', this._key);
    this._viewPaint();
  },
  _viewPaint() {
    const v = this._v; if (!v) return;
    const img = document.getElementById('szoom-img');
    if (img) {
      img.removeAttribute('data-photo-done'); img.removeAttribute('data-photo');
      img.src = v.list[v.i];
    }
    const c = document.getElementById('szoom-count'); if (c) c.textContent = `${v.i + 1}/${v.list.length}`;
    document.querySelectorAll('.szoom-nav').forEach(b => { b.hidden = v.list.length < 2; });
    v.z = 1; v.x = 0; v.y = 0; this._apply();
  },
  _apply() {
    const v = this._v, img = document.getElementById('szoom-img');
    if (v && img) img.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
  },
  zoomBy(f) {
    const v = this._v; if (!v) return;
    v.z = Math.max(1, Math.min(6, v.z * f));
    if (v.z === 1) { v.x = 0; v.y = 0; }
    this._apply();
  },
  viewGo(d) { const v = this._v; if (!v || v.list.length < 2) return; v.i = (v.i + d + v.list.length) % v.list.length; this._viewPaint(); },
  viewClose() {
    document.getElementById('szoom')?.remove();
    if (this._key) document.removeEventListener('keydown', this._key);
    this._v = null; this._key = null;
  },
  _pDown(e) {
    const v = this._v; if (!v) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (x) { /* บางเครื่องไม่รองรับ */ }
    v.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    v.start = { z: v.z, x: v.x, y: v.y, pts: new Map(v.pts), sx: e.clientX, sy: e.clientY, at: Date.now() };
  },
  _pMove(e) {
    const v = this._v; if (!v || !v.pts.has(e.pointerId) || !v.start) return;
    v.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s = v.start;
    if (v.pts.size >= 2 && s.pts.size >= 2) {
      const [a, b] = [...v.pts.values()], [a0, b0] = [...s.pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y) || 1;
      v.z = Math.max(1, Math.min(6, s.z * d / d0));
      if (v.z === 1) { v.x = 0; v.y = 0; }
    } else if (v.z > 1) { v.x = s.x + (e.clientX - s.sx); v.y = s.y + (e.clientY - s.sy); }
    this._apply();
  },
  _pUp(e) {
    const v = this._v; if (!v || !v.pts.has(e.pointerId)) return;
    const s = v.start;
    // ปัดซ้าย/ขวา ตอนไม่ได้ซูม = เปลี่ยนรูป
    if (s && v.pts.size === 1 && v.z === 1 && Date.now() - s.at < 600) {
      const dx = e.clientX - s.sx;
      if (Math.abs(dx) > 60 && Math.abs(e.clientY - s.sy) < 80) { v.pts.delete(e.pointerId); this.viewGo(dx < 0 ? 1 : -1); return; }
    }
    v.pts.delete(e.pointerId);
    v.start = v.pts.size ? { z: v.z, x: v.x, y: v.y, pts: new Map(v.pts), sx: [...v.pts.values()][0].x, sy: [...v.pts.values()][0].y, at: Date.now() } : null;
  },

  // รูปย่อในฟอร์ม (ลำดับ + ป้ายรูปซ้ำ + ปุ่มลบ) — onDel = ชื่อฟังก์ชันลบ เช่น 'invRemovePhoto' · แตะรูป = ดูเต็มจอ ซูมได้ (คุณออม 14/11)
  // onDel ว่าง = ดูอย่างเดียว ไม่มีปุ่มลบ · key = ชื่อชุดรูป (ค่าเริ่มต้น = onDel)
  thumbsHtml(list, onDel, key) {
    const k = key || onDel || 'list';
    this._lists[k] = list || [];
    return (list || []).map((p, i) => `<div class="photo-thumb-wrap rds-thumb">
      <img src="${this.esc(this.src(p))}" class="photo-thumb rds-zoomable" alt="รูปที่ ${i + 1}" onclick="StockCam.viewList('${this.esc(k)}', ${i})" onerror="this.style.display='none'" />
      <span class="rds-thumb-no">${i + 1}</span>${p.dupLocal ? '<span class="rds-thumb-dup">ซ้ำ</span>' : ''}${p.old ? '<span class="rds-thumb-old">เดิม</span>' : ''}
      ${onDel ? `<button type="button" class="photo-thumb-del" aria-label="ลบรูปที่ ${i + 1}" onclick="${onDel}('${this.esc(p.id)}')">×</button>` : ''}</div>`).join('');
  }
};
