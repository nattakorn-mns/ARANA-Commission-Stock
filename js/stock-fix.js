/**
 * ARANA Staff — ขอแก้ไข / ขอยกเลิก ใบสต๊อกที่อนุมัติแล้ว (คุณออม 14/11, SQL ไฟล์ 35)
 *  พนักงาน: ใบของฉัน → ⋯ → "ขอแก้ไข" (เปิดฟอร์มเดิมกรอกไว้ให้) / "ขอยกเลิกใบนี้" → เลือกเหตุผล + ถ่ายรูปใหม่ → "รออนุมัติแก้ไข"
 *           ยกเลิกคำขอเองได้ · 1 ใบ ขอค้างได้ 1 คำขอ · ใบรับโอน: แก้จำนวนที่รับ (ยกเลิกไม่ได้)
 *  ผู้ตรวจ: การ์ด "คำขอแก้ไข (n)" ในแต่ละแท็บสต๊อก — เดิม vs ใหม่ · รูปทั้ง 2 ชุด · เหตุผล · ประโยคบอกว่าระบบจะทำอะไร
 *           "อนุมัติการแก้ไข" กดครั้งเดียว ระบบทำให้ทั้งหมด (คืนของ/ตัดใหม่ตามวันที่ในใบ, ยกเลิกใน ERP แล้วส่งใบใหม่, ใบโอนกลับ)
 *           "แก้ไขใบนี้" ข้างปุ่มถอยการอนุมัติ = แก้แทนพนักงาน (ต้องใส่เหตุผล) อนุมัติทันที มีหมายเหตุ "แก้ไขแทน เพราะ …" ทุกที่
 *  เปลี่ยนคนเบิกได้เฉพาะผ่านการแก้ไข + ต้องใส่เหตุผล (ประวัติเก็บชื่อเดิม/ชื่อใหม่)
 *  ฟังก์ชันคิดล้วน ๆ (diff / preview) อยู่ด้านบน — ทดสอบใน tests/stock-fix-1114.test.cjs
 *  ฟังก์ชันฐานข้อมูลของไฟล์ 35 ต่อท้าย DB ที่ล่างสุดของไฟล์นี้ (ไม่แก้ js/db.js ที่มีคนอื่นแก้อยู่)
 */
const StockFix = {
  WORD: { out: 'เบิกใช้', in: 'รับเข้า', transfer: 'โอนออก', receive: 'รับโอน' },
  REASONS: ['ใส่จำนวนผิด', 'เลือกสินค้าผิด', 'ผิดหน่วย', 'ผิดสาขา', 'ผิดวันที่', 'บันทึกซ้ำ', 'ไม่ได้ใช้/ไม่ได้รับจริง', 'ของชำรุด/หมดอายุ', 'รูปผิด', 'ผิดชื่อคนเบิก'],
  BRANCHES: ['พิษณุโลก', 'กำแพงเพชร', 'แม่สอด', 'นครสวรรค์'],
  esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },

  // ── ฟังก์ชันคิดล้วน ๆ ─────────────────────────────────────
  num(n) { const x = Math.round(Number(n || 0) * 1000) / 1000; return String(x); },
  dmy(d) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(d || '-'); },
  // รวมจำนวนตามรหัสสินค้า (ไม่นับจำนวน 0) → [{ code, name, unit, qty }]
  sumLines(lines, key = 'qty') {
    const m = new Map();
    (lines || []).forEach(l => {
      const code = l && (l.product_code || l.code);
      const q = Number(l && l[key]) || 0;
      if (!code) return;
      const o = m.get(code) || { code, name: l.product_name || l.name || code, unit: l.unit || '', qty: 0 };
      o.qty += q; if (!o.unit && l.unit) o.unit = l.unit; if (o.name === code && l.product_name) o.name = l.product_name;
      m.set(code, o);
    });
    return [...m.values()].filter(x => Math.abs(x.qty) > 1e-9);
  },
  // รายการใหม่ที่ไม่มีชื่อ/หน่วย → เติมจากรายการเดิม
  named(lines, ref) {
    const m = new Map((ref || []).map(l => [l.product_code, l]));
    return (lines || []).map(l => { const r = m.get(l.product_code) || {}; return { ...l, product_name: l.product_name || r.product_name, unit: l.unit || r.unit }; });
  },
  // เดิม vs ใหม่ ต่อสินค้า → [{ code, name, unit, old, new, delta }] (เรียงตามชื่อ)
  diff(oldLines, newLines, oldKey = 'qty') {
    const a = new Map(this.sumLines(oldLines, oldKey).map(x => [x.code, x]));
    const b = new Map(this.sumLines(this.named(newLines, oldLines)).map(x => [x.code, x]));
    const codes = [...new Set([...a.keys(), ...b.keys()])];
    return codes.map(code => {
      const o = a.get(code), n = b.get(code);
      const old = o ? o.qty : 0, nw = n ? n.qty : 0;
      const r3 = x => (Math.round(x * 1000) / 1000) || 0;   // ไม่ให้เป็น -0
      return { code, name: (o && o.name !== code ? o.name : n && n.name) || code, unit: (o && o.unit) || (n && n.unit) || '',
               old: r3(old), new: r3(nw), delta: r3(nw - old) };
    }).sort((x, y) => String(x.name).localeCompare(String(y.name), 'th'));
  },
  listText(rows) {
    const l = (rows || []).filter(x => Math.abs(Number(x.qty)) > 1e-9);
    return l.length ? l.map(x => `${x.name} ${this.num(Math.abs(x.qty))}${x.unit ? ' ' + x.unit : ''}`).join(', ') : '-';
  },
  // สิ่งที่เปลี่ยนนอกจากจำนวน (วันที่ / สาขา / ปลายทาง / คนเบิก)
  changes(c) {
    const old = c.old || {}, pl = c.payload || {}, out = [];
    if (pl.p_log_date && old.log_date && pl.p_log_date !== old.log_date) out.push(`วันที่ ${this.dmy(old.log_date)} → ${this.dmy(pl.p_log_date)}`);
    if (c.kind !== 'receive' && pl.p_branch_name && old.branch && pl.p_branch_name !== old.branch) out.push(`สาขา ${old.branch} → ${pl.p_branch_name}`);
    if (c.kind === 'transfer' && pl.p_to_branch_name && old.to_branch && pl.p_to_branch_name !== old.to_branch) out.push(`ปลายทาง ${old.to_branch} → ${pl.p_to_branch_name}`);
    if (c.requester_new_name && c.requester_new !== c.requester_old)
      out.push(`คนเบิก ${c.requester_old_name || old.requester_name || '-'} → ${c.requester_new_name}${c.requester_reason ? ' เพราะ ' + c.requester_reason : ''}`);
    return out;
  },
  // ประโยคบอกผู้ตรวจว่ากดอนุมัติแล้วระบบจะทำอะไร (c = แถวจาก list_stock_corrections)
  preview(c) {
    const st = String(c.stage || ''), old = c.old || {}, pl = c.payload || {}, word = this.WORD[c.kind] || '';
    if (st.startsWith('BLOCK:')) return 'ยังอนุมัติไม่ได้: ' + st.slice(6);
    const cancel = c.action === 'cancel', extra = this.changes(c);
    const join = (main, erp) => [main, ...extra].filter(Boolean).join(' · ') + ' · ' + erp;
    if (st === 'META') return join('จำนวนเท่าเดิม — ไม่แตะสต๊อก', 'ERP: ไม่ต้องทำอะไร');
    if (st === 'S3R') {
      const d = this.diff(old.lines, pl.p_lines).filter(x => x.delta);
      const total = d.reduce((s, x) => s + x.delta, 0);
      const main = d.length ? `แก้จำนวนรับโอน ${d.map(x => `${x.name} ${this.num(x.old)} → ${this.num(x.new)}`).join(', ')} (สต๊อกสาขา${old.branch || ''} ${total > 0 ? 'เพิ่ม' : 'ลด'}ตามส่วนต่าง)` : 'จำนวนรับเท่าเดิม';
      return join(main, old.erp_sent ? 'ERP: ส่งใบรับโอนไปแล้ว — ต้องปรับยอดใน ERP ด้วยมือ (ระบบบอกว่าต้องคีย์อะไร)' : 'ERP: ใบรับโอนยังไม่ส่ง — ส่งตามจำนวนใหม่');
    }
    if (st === 'S3T') {
      const recv = this.sumLines(old.lines, 'qty_received');
      const nw = cancel ? [] : this.sumLines(this.named(pl.p_lines, old.lines));
      const to = pl.p_to_branch_name || old.to_branch, date = pl.p_log_date || old.log_date;
      const full = cancel || to !== old.to_branch || date !== old.log_date;
      const d = this.diff(old.lines, pl.p_lines, 'qty_received');
      const back = full ? recv : d.filter(x => x.delta < 0).map(x => ({ ...x, qty: -x.delta }));
      const fwd = cancel ? [] : full ? nw : d.filter(x => x.delta > 0).map(x => ({ ...x, qty: x.delta }));
      const parts = ['ปลายทางรับของแล้ว ใบเดิมไม่ถูกแก้'];
      if (back.length) parts.push(`ทำใบโอนกลับ ${old.to_branch}→${old.branch} ${this.listText(back)} (รับครบในตัว)`);
      if (fwd.length) parts.push(`ทำใบโอนเพิ่ม ${old.branch}→${to} ${this.listText(fwd)}`);
      if (!back.length && !fwd.length) parts.push('จำนวนเท่าเดิม');
      return join(parts.join(' · '), old.erp_sent ? 'ERP: ส่งใบโอนกลับ/โอนเพิ่มให้อัตโนมัติ' : 'ERP: ใบโอนกลับ/โอนเพิ่มรอส่งพร้อมใบอื่น');
    }
    const verb = { out: 'ตัดใหม่', in: 'รับเข้าใหม่', transfer: 'โอนใหม่' }[c.kind] || 'ใบใหม่';
    const main = `คืน${word}เดิม ${this.listText(this.sumLines(old.lines))}` + (cancel ? ' · ไม่มีใบใหม่' : ` → ${verb} ${this.listText(this.sumLines(this.named(pl.p_lines, old.lines)))}`);
    const erp = {
      S1: cancel ? 'ERP: ใบเดิมยังไม่ได้ส่ง ไม่ต้องทำอะไร' : 'ERP: ใบเดิมยังไม่ได้ส่ง · ใบใหม่รอส่งตามปกติ',
      S2: cancel ? 'ERP: ยกเลิกใบเดิมอัตโนมัติ' : 'ERP: ยกเลิกใบเดิมแล้วส่งใบใหม่ อัตโนมัติ',
      S2M: 'ERP: ใบเดิมคีย์มือ — ต้องยกเลิกใน ERP ด้วยมือ' + (cancel ? '' : ' แล้วค่อยส่งใบใหม่'),
      S3M: 'ERP: ไม่ยกเลิกใบเดิม — ปรับยอดใน ERP ด้วยมือ (ระบบบอกว่าต้องคีย์อะไร)'
    }[st] || 'ERP: -';
    return join(main, erp);
  },
  // ข้อความ error จากฐานข้อมูล → ภาษาง่าย (ใช้ hint ก่อน)
  errText(e) {
    const msg = (e && (e.message || '')) || String(e || '');
    if (/request_stock_correction|list_stock_corrections|approve_stock_correction|Could not find the function|PGRST202/i.test(msg)) return 'ยังเปิดใช้ไม่ได้ (รอผู้ดูแลระบบรัน SQL ไฟล์ 35)';
    if (e && e.hint) return e.hint;
    const map = {
      NOT_APPROVED_YET: 'ขอแก้ได้เฉพาะใบที่อนุมัติแล้ว', NOT_YOUR_SLIP: 'ขอแก้ได้เฉพาะใบของตัวเอง', REASON_REQUIRED: 'กรุณาเลือกหรือพิมพ์เหตุผล',
      NEW_PHOTO_REQUIRED: 'ต้องถ่ายรูปใหม่อย่างน้อย 1 รูป', EVIDENCE_REQUIRED: 'ต้องถ่ายรูปอย่างน้อย 1 รูป', CORRECTION_OPEN: 'ใบนี้มีคำขอแก้ไขรออนุมัติอยู่แล้ว',
      REQUESTER_REASON_REQUIRED: 'เปลี่ยนคนเบิกต้องใส่เหตุผล', RECEIVE_CANCEL_NOT_ALLOWED: 'ยกเลิกใบรับโอนไม่ได้ — ใส่จำนวนที่รับจริงแทน (ไม่ได้รับใส่ 0)',
      NOT_OPEN: 'คำขอนี้ไม่ได้รออนุมัติแล้ว กรุณารีเฟรชหน้า', SLIP_CHANGED: 'ใบนี้ถูกแก้/ถอยไปแล้ว', FORBIDDEN: 'ไม่มีสิทธิ์ทำรายการนี้'
    };
    const k = Object.keys(map).find(x => msg.includes(x));
    return k ? map[k] : (typeof DB !== 'undefined' && DB.stockErrorText ? DB.stockErrorText(e) : msg);
  },

  // ── พนักงาน: ใบของฉัน ─────────────────────────────────────
  open(r) { return r && r.correction && r.correction.status === 'รออนุมัติแก้ไข'; },
  mineMenu(r) {
    if (!r || r.cancelled) return [];
    if (this.open(r)) return [['undo-2', 'ยกเลิกคำขอแก้ไข', `StockFix.cancelAsk('${r.correction.id}')`, 'danger']];
    if (!r.correctable) return [];
    const k = `'${r.request_id}','${r.kind}'`;
    return [['file-pen-line', 'ขอแก้ไข', `StockFix.startEdit(${k})`],
            r.kind !== 'receive' && ['file-x', 'ขอยกเลิกใบนี้', `StockFix.startCancel(${k})`, 'danger']].filter(Boolean);
  },
  mineBadge(r) {
    const c = r && r.correction, out = [];
    if (c && c.status === 'ไม่อนุมัติ') out.push(`<div class="sfx-mine-note sfx-bad">ไม่อนุมัติการแก้ไข${c.decision_note ? ': ' + this.esc(c.decision_note) : ''}</div>`);
    if (c && c.status === 'ต้องปรับยอดใน ERP ด้วยมือ') out.push('<div class="sfx-mine-note">แก้แล้ว · ผู้ตรวจกำลังปรับยอดใน ERP</div>');
    if (r && r.correction_note) out.push(`<div class="sfx-mine-note">${this.esc(r.correction_note)}</div>`);
    return out.join('');
  },
  mineNote(r) {
    const t = this.mineBadge(r);
    return t ? `<div class="sfx-view-note">${t}</div>` : '';
  },
  _row(id, kind) { return (typeof mineRows !== 'undefined' ? mineRows : []).find(x => x.request_id === id && x.kind === kind); },
  startEdit(id, kind) {
    const r = this._row(id, kind);
    if (!r) return;
    if (kind === 'receive') { this.receiveForm(r); return; }
    mineEdit(id, false, true);
  },
  startCancel(id, kind) {
    const r = this._row(id, kind);
    if (!r) return;
    this.askReason({ kind, action: 'cancel', requestId: id, branch: r.branch, photos: [], needCamera: true,
      onDone: () => { if (typeof mineSumStockRender === 'function') mineSumStockRender(); } });
  },
  cancelAsk(id) { confirmDialog('ยกเลิกคำขอแก้ไขนี้? ใบเดิมจะอยู่ตามเดิม', () => StockFix.cancelNow(id)); },
  async cancelNow(id) {
    try { await DB.cancelMyStockCorrectionSupabase(id); Toast.show('ยกเลิกคำขอแก้ไขแล้ว — ใบเดิมอยู่ตามเดิม', 'success'); }
    catch (e) { Toast.show('ยกเลิกไม่สำเร็จ: ' + this.errText(e), 'error', 6000); }
    if (typeof mineSumStockRender === 'function') mineSumStockRender();
  },
  // ใบรับโอน: แก้จำนวนที่รับ (กรอกเอง ไม่เห็นจำนวนที่ส่งมา) + วันที่รับ + รูปใหม่
  receiveForm(r) {
    const lines = (r.lines || []).map(l => ({ code: l.product_code, name: l.product_name, unit: l.unit, qty: Number(l.qty) || 0 }));
    const body = `<div class="table-wrap"><table><thead><tr><th>สินค้า</th><th class="num">จำนวนที่รับจริง</th><th>หน่วย</th></tr></thead><tbody>
        ${lines.map((l, i) => `<tr><td>${this.esc(l.name)}</td><td class="num"><input type="number" min="0" step="any" inputmode="decimal" class="form-input sfx-qty" id="sfx-rq-${i}" value="${l.qty}"></td><td>${this.esc(l.unit || '')}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="form-group" style="margin-top:10px;"><label class="form-label">วันที่รับของจริง</label>
        <input type="date" class="form-input" id="sfx-rdate" value="${this.esc(r.log_date || '')}" max="${typeof todayISO === 'function' ? todayISO() : ''}"></div>`;
    this.askReason({ kind: 'receive', action: 'edit', requestId: r.request_id, branch: r.branch, photos: [], needCamera: true, body,
      oldImages: r.images || [],
      collect: () => {
        const out = [];
        for (let i = 0; i < lines.length; i++) {
          const v = document.getElementById('sfx-rq-' + i)?.value;
          if (v === '' || v == null || !(Number(v) >= 0)) return 'กรุณากรอกจำนวนที่รับจริงทุกรายการ (ไม่ได้รับใส่ 0)';
          out.push({ product_code: lines[i].code, qty: Number(v) });
        }
        return { lines: out, date: document.getElementById('sfx-rdate')?.value || r.log_date };
      },
      onDone: () => { if (typeof mineSumStockRender === 'function') mineSumStockRender(); } });
  },

  // ── หน้าต่างเหตุผล + รูป (ใช้ทั้งพนักงานและผู้ตรวจแก้ไขแทน) ──────────────
  // o: { kind, action, requestId, branch, toBranch, date, lines, photos, needCamera, body, collect(), proxy, oldImages, onDone }
  _o: null,
  askReason(o) {
    this._o = { ...o, reasons: new Set(), photos: o.photos || [] };
    const word = this.WORD[o.kind] || '';
    const title = o.proxy ? `แก้ไขใบ${word}แทนพนักงาน` : o.action === 'cancel' ? `ขอยกเลิกใบ${word}` : `ขอแก้ไขใบ${word}`;
    const canBranch = o.action === 'edit' && (o.kind === 'out' || o.kind === 'transfer') && !o.lockBranch;
    const canRequester = o.action === 'edit' && o.kind !== 'receive';
    openModal(`<div class="modal sfx-modal" style="max-width:560px;"><div class="modal-header"><h3 class="modal-title"><i data-lucide="file-pen-line"></i>${this.esc(title)}</h3>
        <button class="modal-close btn btn-ghost btn-icon btn-sm" onclick="closeModalDirect()"><i data-lucide="x"></i></button></div>
      <div class="modal-body">
        ${o.proxy ? '' : `<div class="alert-box alert-info" style="margin-bottom:10px;"><i data-lucide="info"></i><span>${o.action === 'cancel' ? 'ส่งคำขอให้ผู้ตรวจ — ผู้ตรวจอนุมัติแล้วระบบคืนของตามใบเดิมให้เอง' : 'ส่งคำขอให้ผู้ตรวจ — ยังไม่มีอะไรเปลี่ยนจนกว่าผู้ตรวจอนุมัติ'}</span></div>`}
        ${o.proxy ? `<div class="form-group"><label class="form-label">แก้ไขแทน เพราะ <span class="required">*</span></label><input class="form-input" id="sfx-proxy" placeholder="เช่น พนักงานแจ้งทางไลน์ / พนักงานลา"></div>` : ''}
        ${o.body || ''}
        <p style="margin:10px 0 6px;font-weight:600;">เหตุผล <span class="required">*</span> <small style="font-weight:400;color:var(--gray-500);">(เลือกได้หลายข้อ)</small></p>
        <div class="ntf-chips sfx-chips">${this.REASONS.filter(x => o.kind !== 'receive' || !['ผิดสาขา', 'บันทึกซ้ำ', 'ผิดชื่อคนเบิก'].includes(x))
          .map((x, i) => `<button type="button" class="ntf-chip" data-sfx-reason="${i}" onclick="StockFix.toggleReason(this, ${i})">${this.esc(x)}</button>`).join('')}</div>
        <input class="form-input" id="sfx-note" placeholder="หรือพิมพ์เหตุผลเพิ่ม" style="margin-top:8px;">
        ${canBranch ? `<div class="form-group" style="margin-top:10px;"><label class="form-label">สาขาที่เบิก (เปลี่ยนเมื่อบันทึกผิดสาขา)</label>
          <select class="form-select" id="sfx-branch">${this.BRANCHES.map(b => `<option value="${b}"${b === o.branch ? ' selected' : ''}>${b}</option>`).join('')}</select></div>` : ''}
        ${canRequester ? `<div class="form-group" style="margin-top:10px;"><label class="form-label">คนเบิก</label>
          <select class="form-select" id="sfx-req" onchange="document.getElementById('sfx-req-why-wrap').hidden = !this.value"><option value="">คนเดิม</option></select>
          <div id="sfx-req-why-wrap" hidden style="margin-top:6px;"><input class="form-input" id="sfx-req-why" placeholder="เหตุผลที่เปลี่ยนคนเบิก (บังคับ)"></div></div>` : ''}
        ${o.needCamera ? `<p style="margin:12px 0 6px;font-weight:600;">รูปตอนนี้ <span class="required">*</span> <small style="font-weight:400;color:var(--gray-500);">(อย่างน้อย 1 รูป)</small></p>
          <div class="photo-upload-area" role="button" tabindex="0" onclick="StockFix.camera()" onkeydown="if(event.key==='Enter')StockFix.camera()"><i data-lucide="camera"></i><p>เปิดกล้องถ่ายรูป</p></div>
          <div class="photo-thumbnails" id="sfx-thumbs" style="margin-top:8px;"></div>` : ''}
      </div>
      <div class="modal-footer"><button class="btn btn-ghost" onclick="closeModalDirect()">ปิด</button>
        <button class="btn btn-primary" id="sfx-send" onclick="StockFix.send()">${o.proxy ? 'บันทึกการแก้ไข (อนุมัติทันที)' : o.action === 'cancel' ? 'ส่งคำขอยกเลิก' : 'ส่งคำขอแก้ไข'}</button></div></div>`);
    if (typeof lucide !== 'undefined') lucide.createIcons();
    if (canRequester) this._loadRequesters(o.branch);
    this._thumbs();
  },
  async _loadRequesters(branch) {
    let list = [];
    try { list = await DB.listStockRequestersSupabase(branch); } catch (e) { list = []; }
    const sel = document.getElementById('sfx-req');
    if (!sel) return;
    sel.innerHTML = '<option value="">คนเดิม</option>' + (list || []).map(u => `<option value="${this.esc(u.id)}">${this.esc(u.label)}</option>`).join('');
  },
  toggleReason(btn, i) {
    const o = this._o; if (!o) return;
    if (o.reasons.has(i)) o.reasons.delete(i); else o.reasons.add(i);
    btn.classList.toggle('active', o.reasons.has(i));
  },
  camera() {
    const o = this._o; if (!o || typeof StockCam === 'undefined') return;
    StockCam.open({ kind: o.kind, branch: o.branch, photos: () => o.photos,
      onAdd: p => { o.photos.push(p); this._thumbs(); },
      onRemove: id => this.removePhoto(id) });
  },
  removePhoto(id) { const o = this._o; if (!o) return; o.photos = o.photos.filter(p => p.id !== id); this._thumbs(); },
  _thumbs() {
    const el = document.getElementById('sfx-thumbs');
    if (el && this._o && typeof StockCam !== 'undefined') el.innerHTML = StockCam.thumbsHtml(this._o.photos, 'StockFix.removePhoto', 'sfx');
  },
  async send() {
    const o = this._o; if (!o) return;
    const reasons = [...o.reasons].map(i => this.REASONS[i]);
    const note = (document.getElementById('sfx-note')?.value || '').trim();
    if (!reasons.length && !note) { Toast.show('กรุณาเลือกหรือพิมพ์เหตุผล', 'error'); return; }
    const proxy = o.proxy ? (document.getElementById('sfx-proxy')?.value || '').trim() : null;
    if (o.proxy && !proxy) { Toast.show('กรุณาใส่เหตุผลที่แก้ไขแทน', 'error'); return; }
    const requester = document.getElementById('sfx-req')?.value || null;
    const requesterReason = (document.getElementById('sfx-req-why')?.value || '').trim();
    if (requester && !requesterReason) { Toast.show('เปลี่ยนคนเบิกต้องใส่เหตุผล', 'error'); return; }
    let extra = {};
    if (o.collect) { extra = o.collect(); if (typeof extra === 'string') { Toast.show(extra, 'error', 5000); return; } }
    const old = new Set(o.oldImages || []);
    if (!o.photos.some(p => !p.old && !old.has(StockCam.value(p)))) { Toast.show('กรุณาถ่ายรูปใหม่อย่างน้อย 1 รูป (รูปตอนนี้)', 'error', 5000); return; }
    const btn = document.getElementById('sfx-send'); if (btn) btn.disabled = true;
    try {
      const values = await StockCam.values(o.photos);
      const storeKind = StockCam.STORE_KIND[o.kind] || o.kind;
      const images = typeof Photos !== 'undefined' ? await Photos.store(storeKind, o.branch, values) : values;
      const branch = document.getElementById('sfx-branch')?.value || o.branch;
      const payload = { p_images: images, p_photo_hashes: o.photos.map(p => p.hash || null) };
      if (o.action === 'edit') {
        Object.assign(payload, { p_branch_name: branch, p_log_date: extra.date || o.date || null, p_lines: extra.lines || o.lines || [] });
        if (o.kind === 'transfer') payload.p_to_branch_name = extra.toBranch || o.toBranch || null;
      }
      if (o.keepOld) payload.p_keep_old_images = true;
      const res = await DB.requestStockCorrectionSupabase({ requestId: o.requestId, kind: o.kind, action: o.action, payload, reasons, note,
        proxyReason: proxy, requester, requesterReason });
      closeModalDirect();
      if (o.proxy) await this.afterProxy(res, o.kind);
      else Toast.show(o.action === 'cancel' ? 'ส่งคำขอยกเลิกแล้ว ⏳ รอผู้ตรวจอนุมัติ' : 'ส่งคำขอแก้ไขแล้ว ⏳ รอผู้ตรวจอนุมัติ — ยังไม่มีอะไรเปลี่ยนจนกว่าอนุมัติ', 'success', 6000);
      this._o = null;
      if (o.onDone) await o.onDone(res);
    } catch (e) {
      if (btn) btn.disabled = false;
      Toast.show('ส่งไม่สำเร็จ: ' + this.errText(e), 'error', 8000);
    }
  },

  // ── ผู้ตรวจ: การ์ดคำขอแก้ไขในแท็บสต๊อก ───────────────────────
  _list: [],
  kindsOf(kind) { return kind === 'transfer' ? ['transfer', 'receive'] : [kind]; },
  async loadAuditor(kind) {
    const box = document.getElementById('aud-corrections');
    if (!box) return;
    let rows;
    try { rows = await DB.listStockCorrectionsSupabase(this.kindsOf(kind), true); }
    catch (e) { box.innerHTML = ''; console.warn('list_stock_corrections', e); return; }
    if (!rows) { box.innerHTML = ''; return; }   // ยังไม่ได้รันไฟล์ 35
    this._list = rows; this._kind = kind;
    const open = rows.filter(r => r.status === 'รออนุมัติแก้ไข'), manual = rows.filter(r => r.status === 'ต้องปรับยอดใน ERP ด้วยมือ');
    if (!rows.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="glass-card sfx-card"><div class="sfx-card-head"><i data-lucide="file-pen-line"></i> คำขอแก้ไข (${open.length})
        ${manual.length ? `<span class="sfx-chip-warn">รอปรับยอดใน ERP ด้วยมือ ${manual.length}</span>` : ''}</div>
      ${rows.map(r => this.itemHtml(r)).join('')}</div>`;
    if (typeof lucide !== 'undefined') lucide.createIcons();
  },
  photosHtml(list, key) {
    const l = (list || []).filter(Boolean);
    if (typeof StockCam !== 'undefined') StockCam._lists[key] = l;
    return l.length ? l.map((m, i) => `<img src="${this.esc(m)}" data-photo-thumb="1" class="sfx-ph rds-zoomable" alt="" onclick="StockCam.viewList('${this.esc(key)}', ${i})">`).join('') : '<span class="sfx-muted">ไม่มีรูป</span>';
  },
  itemHtml(r) {
    const old = r.old || {}, pl = r.payload || {}, word = this.WORD[r.kind] || '';
    const isOpen = r.status === 'รออนุมัติแก้ไข', blocked = String(r.stage || '').startsWith('BLOCK:');
    const d = r.action === 'cancel' ? this.sumLines(old.lines, r.kind === 'receive' ? 'qty' : 'qty').map(x => ({ ...x, old: x.qty, new: 0, delta: -x.qty }))
      : this.diff(old.lines, pl.p_lines, 'qty');
    const reasons = [...(r.reasons || []), r.note].filter(Boolean).join(' · ');
    const head = `${r.action === 'cancel' ? 'ขอยกเลิก' : 'ขอแก้ไข'}ใบ${word} ${this.dmy(old.log_date)} · ${this.esc(old.branch || '')}${old.to_branch && r.kind !== 'receive' ? ' → ' + this.esc(old.to_branch) : ''}`;
    return `<div class="sfx-item${isOpen ? '' : ' sfx-item-manual'}" id="sfx-item-${r.id}">
      <div class="sfx-item-head"><b>${head}</b><span class="sfx-muted">${this.esc(r.created_by_name || '-')}${r.by_auditor ? ' (ผู้ตรวจแก้แทน)' : ''} · ${r.created_at ? new Date(r.created_at).toLocaleString('th-TH', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) : ''}</span></div>
      <div class="sfx-reason">เหตุผล: ${this.esc(reasons || '-')}${r.proxy_reason ? ` · <b>แก้ไขแทน เพราะ ${this.esc(r.proxy_reason)}</b>` : ''}</div>
      <div class="table-wrap"><table class="sfx-diff"><thead><tr><th>สินค้า</th><th class="num">เดิม</th><th class="num">ใหม่</th><th>หน่วย</th></tr></thead><tbody>
        ${d.map(x => `<tr class="${x.delta ? 'sfx-changed' : ''}"><td>${this.esc(x.name)}</td><td class="num">${this.num(x.old)}</td><td class="num">${this.num(x.new)}</td><td>${this.esc(x.unit)}</td></tr>`).join('') || '<tr><td colspan="4">-</td></tr>'}
      </tbody></table></div>
      ${this.changes(r).length ? `<div class="sfx-reason">${this.changes(r).map(x => this.esc(x)).join(' · ')}</div>` : ''}
      <div class="sfx-photos"><div><small>รูปเดิม</small><div>${this.photosHtml(old.images, 'sfx-old-' + r.id)}</div></div>
        <div><small>รูปใหม่</small><div>${this.photosHtml(pl.p_images, 'sfx-new-' + r.id)}</div></div></div>
      ${isOpen ? `<div class="alert-box ${blocked ? 'alert-danger' : 'alert-info'} sfx-preview"><i data-lucide="${blocked ? 'alert-triangle' : 'wand-2'}"></i><span>${this.esc(this.preview(r))}</span></div>
        <div class="sfx-actions"><button class="btn btn-success btn-sm" data-write ${blocked ? 'disabled' : ''} onclick="StockFix.approve('${r.id}', this)">อนุมัติการแก้ไข</button>
          <button class="btn btn-danger btn-sm" data-write onclick="StockFix.declineAsk('${r.id}')">ไม่อนุมัติ</button></div>`
      : `<div class="alert-box alert-warning sfx-preview"><i data-lucide="keyboard"></i><span><b>ต้องปรับยอดใน ERP ด้วยมือ</b><pre class="sfx-erp-text">${this.esc(r.erp_manual_text || '')}</pre></span></div>
        <div class="sfx-actions"><input class="form-input" id="sfx-doc-${r.id}" placeholder="เลขเอกสาร ERP ที่คีย์แล้ว" style="max-width:220px;">
          <button class="btn btn-primary btn-sm" data-write onclick="StockFix.recordDoc('${r.id}')">บันทึกเลขเอกสาร ERP</button></div>`}
    </div>`;
  },
  // อนุมัติ: กดครั้งเดียว ระบบทำให้ทั้งหมด — ใบที่ระบบส่ง ERP แล้ว ผ่าน Edge Function (ERP ยกเลิกใบเดิมก่อน แล้วส่งใบใหม่)
  async approve(id, btn, force) {
    const r = this._list.find(x => x.id === id) || {};
    if (btn) btn.disabled = true;
    let res;
    try {
      try { res = await DB.approveStockCorrectionSupabase(id, null, !!force); }
      catch (e) {
        if (!/ERP_REVERSE_FIRST/.test((e && (e.message || '')) || '')) throw e;
        res = await DB.stockCorrectionErpSupabase(id);   // ERP ยกเลิกใบเดิม → ทำในระบบนี้ → ส่งใบใหม่
      }
    } catch (e) {
      if (btn) btn.disabled = false;
      if (e && e.stage === 'erp' && ['out', 'in'].includes(r.kind)) {
        confirmDialog(`ERP ไม่ยอมยกเลิกใบเดิม: ${this.esc(e.message || '')}<br><small>ยังไม่มีอะไรเปลี่ยนในระบบนี้ — กดยืนยัน = อนุมัติแบบ "ปรับยอดใน ERP ด้วยมือ" (ระบบบอกว่าต้องคีย์อะไร)</small>`,
          () => StockFix.approve(id, null, true));
        return;
      }
      Toast.show((e && e.stage === 'erp' ? 'ERP ไม่ยอมยกเลิกใบเดิม: ' + (e.message || '') + ' — ยังไม่มีอะไรเปลี่ยน'
        : e && e.stage === 'app' ? (e.message || '') : 'อนุมัติไม่สำเร็จ: ' + this.errText(e)), 'error', 12000);
      return;
    }
    await this.afterApprove(res);
    this.reloadAuditor();
  },
  // ใบโอนกลับ/โอนเพิ่มของใบที่ส่ง ERP แล้ว → ส่งเข้า ERP ให้เลย
  async afterApprove(res) {
    res = res || {};
    let failed = 0;
    const sentByEdge = new Set((res.sent || []).map(x => x.request_id));
    (res.sent || []).forEach(x => { if (!x.ok) failed++; });
    for (const rid of (res.send || [])) {
      if (sentByEdge.has(rid)) continue;
      try { await DB.erpPushSupabase(rid, 'send'); } catch (e) { failed++; }
    }
    const msg = res.status === 'ต้องปรับยอดใน ERP ด้วยมือ' ? 'อนุมัติแล้ว — ต้องปรับยอดใน ERP ด้วยมือ (ดูรายการในการ์ดคำขอแก้ไข)'
      : res.mode === 'META' ? 'อนุมัติแล้ว — เปลี่ยนคนเบิก/รูปแล้ว ไม่แตะสต๊อก'
      : res.mode === 'S2M' ? 'อนุมัติแล้ว — ใบเดิมขึ้น "ต้องยกเลิกที่ ERP" ยกเลิกใน ERP ด้วยมือก่อน แล้วค่อยส่งใบใหม่'
      : res.mode === 'S3T' ? 'อนุมัติแล้ว — ทำใบโอนกลับ/โอนเพิ่มให้แล้ว' : 'อนุมัติการแก้ไขแล้ว ✓';
    Toast.show(msg + (failed ? ` · ส่งเข้า ERP ไม่สำเร็จ ${failed} ใบ (กดนำส่งซ้ำได้ในตารางด้านล่าง)` : ''), failed ? 'warning' : 'success', 8000);
    if (typeof audWarnNegative === 'function') audWarnNegative(res);
  },
  async afterProxy(res, kind) {
    if (res && res.needs_erp) {   // ใบเดิมระบบส่ง ERP แล้ว → ผ่าน Edge Function
      this._list = [{ id: res.id, kind }];
      await this.approve(res.id, null);
      return;
    }
    await this.afterApprove(res);
    this.reloadAuditor();
  },
  reloadAuditor() {
    const k = this._kind;
    if (k) this.loadAuditor(k);
    if (k && typeof audLoadApprovedStock === 'function' && document.getElementById('aud-approved-stock')) audLoadApprovedStock(k);
    if (typeof audRefreshStockCounts === 'function') audRefreshStockCounts();
  },
  declineAsk(id) {
    openModal(`<div class="modal" style="max-width:440px;"><div class="modal-header"><h3 class="modal-title">ไม่อนุมัติการแก้ไข</h3></div>
      <div class="modal-body"><label class="form-label">เหตุผล (พนักงานเห็น) <span class="required">*</span></label><textarea id="sfx-decline" class="form-textarea" rows="3"></textarea></div>
      <div class="modal-footer"><button class="btn btn-ghost" onclick="closeModalDirect()">ปิด</button><button class="btn btn-danger" onclick="StockFix.decline('${id}')">ยืนยันไม่อนุมัติ</button></div></div>`);
  },
  async decline(id) {
    const note = (document.getElementById('sfx-decline')?.value || '').trim();
    if (!note) { Toast.show('กรุณาระบุเหตุผล', 'error'); return; }
    try { await DB.declineStockCorrectionSupabase(id, note); closeModalDirect(); Toast.show('ไม่อนุมัติแล้ว — ใบเดิมอยู่ตามเดิม', 'success'); }
    catch (e) { Toast.show('บันทึกไม่สำเร็จ: ' + this.errText(e), 'error', 6000); return; }
    this.reloadAuditor();
  },
  async recordDoc(id) {
    const doc = (document.getElementById('sfx-doc-' + id)?.value || '').trim();
    if (!doc) { Toast.show('กรุณาใส่เลขเอกสาร ERP', 'error'); return; }
    try { await DB.recordCorrectionErpDocSupabase(id, doc); Toast.show('บันทึกเลขเอกสาร ERP แล้ว ✓', 'success'); }
    catch (e) { Toast.show('บันทึกไม่สำเร็จ: ' + this.errText(e), 'error', 6000); return; }
    this.reloadAuditor();
  },

  // ── ผู้ตรวจ "แก้ไขใบนี้" (แก้แทนพนักงาน) ───────────────────────
  _px: null,
  async proxyOpen(requestId, kind) {
    const g = (window._audApprovedGroups || []).find(x => x.requestId === requestId);
    if (!g) return;
    if (!this._products) { try { this._products = await DB.getProductsSupabase(); } catch (e) { this._products = []; } }
    this._px = { kind, lines: g.items.map(i => ({ code: i.product_code, qty: Number(i.qty), exp: i.expire_date || '', lot: i.lot_no || '' })) };
    const body = `<label style="display:flex;gap:8px;align-items:center;margin-bottom:8px;"><input type="checkbox" id="sfx-px-cancel" onchange="document.getElementById('sfx-px-edit').hidden = this.checked"> ยกเลิกทั้งใบ (คืนของตามใบเดิม)</label>
      <div id="sfx-px-edit"><div class="form-row">
        <div class="form-group"><label class="form-label">วันที่</label><input type="date" class="form-input" id="sfx-px-date" value="${this.esc(g.log_date || '')}" max="${typeof todayISO === 'function' ? todayISO() : ''}"></div>
        ${kind === 'transfer' ? `<div class="form-group"><label class="form-label">โอนไปสาขา</label><select class="form-select" id="sfx-px-to">${this.BRANCHES.map(b => `<option${b === g.to_branch_name ? ' selected' : ''}>${b}</option>`).join('')}</select></div>` : ''}
      </div><div id="sfx-px-lines"></div>
      <button type="button" class="btn btn-ghost btn-sm" onclick="StockFix.pxAdd()"><i data-lucide="plus"></i> เพิ่มรายการ</button></div>`;
    this.askReason({ kind, action: 'edit', requestId, branch: g.branch_name, proxy: true, needCamera: true, keepOld: true, body, lockBranch: kind === 'in',
      collect: () => this.pxCollect(),
      onDone: () => this.reloadAuditor() });
    this.pxPaint();
  },
  pxPaint() {
    const el = document.getElementById('sfx-px-lines'), px = this._px;
    if (!el || !px) return;
    const opts = code => (this._products || []).map(p => `<option value="${this.esc(p.code)}"${p.code === code ? ' selected' : ''}>${this.esc(p.name)} (${this.esc(p.unit || '')})</option>`).join('');
    el.innerHTML = px.lines.map((l, i) => `<div class="sfx-px-row">
        <select class="form-select" onchange="StockFix._px.lines[${i}].code=this.value">${l.code ? '' : '<option value="">-- เลือกสินค้า --</option>'}${opts(l.code)}</select>
        <input type="number" class="form-input" min="0" step="any" inputmode="decimal" value="${l.qty}" onchange="StockFix._px.lines[${i}].qty=Number(this.value)" aria-label="จำนวน">
        ${px.kind === 'in' ? `<input type="date" class="form-input" value="${this.esc(l.exp)}" onchange="StockFix._px.lines[${i}].exp=this.value" aria-label="วันหมดอายุ">` : ''}
        <button type="button" class="btn btn-ghost btn-icon btn-sm" onclick="StockFix._px.lines.splice(${i},1);StockFix.pxPaint()" aria-label="ลบรายการ"><i data-lucide="trash-2"></i></button></div>`).join('');
    if (typeof lucide !== 'undefined') lucide.createIcons();
  },
  pxAdd() { if (this._px) { this._px.lines.push({ code: '', qty: 1, exp: '', lot: '' }); this.pxPaint(); } },
  pxCollect() {
    const px = this._px;
    if (document.getElementById('sfx-px-cancel')?.checked) { this._o.action = 'cancel'; return {}; }
    this._o.action = 'edit';
    const lines = px.lines.filter(l => l.code && Number(l.qty) > 0)
      .map(l => ({ product_code: l.code, qty: Number(l.qty), expire_date: l.exp || null, lot_no: l.lot || null }));
    if (!lines.length) return 'ต้องมีอย่างน้อย 1 รายการ — ถ้าจะยกเลิกทั้งใบ ติ๊ก "ยกเลิกทั้งใบ"';
    return { lines, date: document.getElementById('sfx-px-date')?.value || null, toBranch: document.getElementById('sfx-px-to')?.value || null };
  }
};

// ── ต่อเข้ากับห้องตรวจ (ไม่แก้ audit.js): การ์ดคำขอแก้ไข + ปุ่ม "แก้ไขใบนี้" + หมายเหตุการแก้ (คุณออม 14/11) ──
if (typeof audRenderStock === 'function') {
  const sfxOrigRenderStock = audRenderStock;
  audRenderStock = async function (body, kind) {
    const out = await sfxOrigRenderStock.apply(this, arguments);
    if (kind !== 'opd' && body && !body.querySelector('#aud-corrections')) {
      const box = document.createElement('div'); box.id = 'aud-corrections'; box.style.marginTop = '12px';
      const approved = body.querySelector('#aud-approved-stock');
      const host = approved ? approved.closest('.glass-card') : null;
      if (host) host.before(box); else body.appendChild(box);
      StockFix.loadAuditor(kind);
    }
    return out;
  };
}
if (typeof audLoadApprovedStock === 'function') {
  const sfxOrigLoadApproved = audLoadApprovedStock;
  audLoadApprovedStock = async function (kind) {
    const out = await sfxOrigLoadApproved.apply(this, arguments);
    const box = document.getElementById('aud-approved-stock');
    if (!box) return out;
    const groups = window._audApprovedGroups || [];
    box.querySelectorAll('button[onclick^="audStockRevertPrompt("]').forEach(b => {
      const id = (/audStockRevertPrompt\('([^']+)'/.exec(b.getAttribute('onclick') || '') || [])[1];
      if (!id || b.parentElement.querySelector('.sfx-proxy-btn')) return;
      b.insertAdjacentHTML('afterend', ` <button class="btn btn-ghost btn-sm sfx-proxy-btn" data-write onclick="StockFix.proxyOpen('${StockFix.esc(id)}','${StockFix.esc(kind)}')">แก้ไขใบนี้</button>`);
      const g = groups.find(x => x.requestId === id);
      const note = g && (g.items || []).map(i => i.correction_note).find(Boolean);
      const tr = b.closest('tr');
      if (note && tr && tr.cells[2] && !tr.querySelector('.sfx-row-note')) tr.cells[2].insertAdjacentHTML('beforeend', `<div class="sfx-row-note">${StockFix.esc(note)}</div>`);
    });
    return out;
  };
}

// ── ฐานข้อมูล (SQL ไฟล์ 35) ──
if (typeof DB !== 'undefined') Object.assign(DB, {
  async requestStockCorrectionSupabase({ requestId, kind, action, payload, reasons, note, proxyReason, requester, requesterReason }) {
    return await this._positionRpc('request_stock_correction', { p_request_id: requestId, p_kind: kind, p_action: action, p_payload: payload,
      p_reasons: reasons || [], p_note: note || null, p_proxy_reason: proxyReason || null, p_requester: requester || null, p_requester_reason: requesterReason || null });
  },
  async approveStockCorrectionSupabase(id, note, force) {
    return await this._positionRpc('approve_stock_correction', { p_id: id, p_note: note || null, p_force_manual: !!force });
  },
  async declineStockCorrectionSupabase(id, note) { return await this._positionRpc('decline_stock_correction', { p_id: id, p_note: note }); },
  async cancelMyStockCorrectionSupabase(id) { return await this._positionRpc('cancel_my_stock_correction', { p_id: id }); },
  async recordCorrectionErpDocSupabase(id, doc) { return await this._positionRpc('record_correction_erp_doc', { p_id: id, p_doc_no: doc }); },
  // ยังไม่ได้รันไฟล์ 35 → null (การ์ดไม่แสดง)
  async listStockCorrectionsSupabase(kinds, openOnly) {
    try { return (await this._positionRpc('list_stock_corrections', { p_kinds: kinds || null, p_open_only: openOnly !== false })) || []; }
    catch (error) { if (this._isMissingRpc && this._isMissingRpc(error)) return null; throw error; }
  },
  async listStockRequestersSupabase(branch) { return (await this._positionRpc('list_stock_requesters', { p_branch_name: branch })) || []; },
  // ใบเดิมระบบส่ง ERP แล้ว: Edge Function erp-pull ให้ ERP ยกเลิกใบเดิม → แก้ในระบบนี้ → ส่งใบใหม่ (err.stage: check / erp / app)
  async stockCorrectionErpSupabase(id, note) {
    const token = this._sessionToken();
    if (!token) throw new Error('SESSION_REQUIRED');
    const r = await fetch(`${SUPABASE_URL}/functions/v1/cs-erp-pull`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ action: 'correction', session_token: token, correction_id: id, note: note || '' })
    });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) { const err = new Error(j.error || `ส่งไม่สำเร็จ (${r.status})`); err.stage = j.stage || ''; throw err; }
    return j;
  }
});
