/**
 * ARANA Commission & Stock — ผู้ตรวจดูรูปใบสต๊อกข้างรายการ (คุณออม 14/11, SQL ไฟล์ 31)
 * ตารางสต๊อกของผู้ตรวจ (รอตรวจ / ตรวจแล้ว / ตรวจรับโอน) มีคอลัมน์
 *   "ป้าย" = ย้อนหลัง N วัน (วันที่ในใบ เทียบวันที่กดบันทึก) · รูปซ้ำใบก่อน (รูปเหมือนรูปของใบอื่น สาขาเดียวกัน ภายใน 30 วัน)
 *   "รูป"  = รูปตา + จำนวนรูป → กดแล้วเปิดแผงด้านข้าง: รูป (มีวันที่/เวลา/ชื่อ/สาขาประทับ) อยู่ข้างรายการ + ปุ่มอนุมัติ/ตีกลับเดิม
 * ไม่แก้ตรรกะอนุมัติ/ตีกลับเดิม — เรียกฟังก์ชันเดิม (audStockRequestAction / audStockRequestReject / audShowReceipt)
 */
const RDS_SRC = { pending: 'pending', approved: 'approved', receipt: 'receipt' };
window._rdsFlags = window._rdsFlags || {};

function rdsEsc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function rdsKey(source, id) { return source + ':' + id; }
function rdsDomId(source, id) { return String(source + '-' + id).replace(/[^a-zA-Z0-9_-]/g, ''); }

// ป้าย "ย้อนหลัง N วัน"
function rdsLateBadge(logDate, createdAt) {
  const n = typeof StockCam !== 'undefined' ? StockCam.backdateDays(logDate, createdAt) : 0;
  return n ? `<span class="rds-flag rds-flag-late" title="วันที่ในใบ ${rdsEsc(logDate)} · กดบันทึกทีหลัง ${n} วัน">ย้อนหลัง ${n} วัน</span>` : '';
}
function rdsDupBadge(f) {
  const dup = (f && Array.isArray(f.dup)) ? f.dup : [];
  if (!dup.length) return '';
  const tip = dup.slice(0, 5).map(d => `${d.kind_word || d.kind || ''} ${d.at ? new Date(d.at).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok' }) : ''} ${d.who || ''}`.trim()).join(' / ');
  return `<span class="rds-flag rds-flag-dup" title="${rdsEsc('เหมือนรูปของ: ' + tip)}">รูปซ้ำใบก่อน</span>`;
}
// ช่อง "ป้าย" ในตาราง (ป้ายรูปซ้ำเติมทีหลังเมื่อโหลดเสร็จ)
function rdsFlagCell(id, logDate, createdAt, source) {
  const src = source || RDS_SRC.receipt;
  return `<td class="rds-flag-cell" id="rds-flag-${rdsDomId(src, id)}" data-late="${rdsEsc(rdsLateBadge(logDate, createdAt))}">${rdsLateBadge(logDate, createdAt) || '<span class="rds-flag-none">-</span>'}</td>`;
}
// ช่อง "รูป" = รูปตา + จำนวนรูป (count = null → รอโหลด)
function rdsEyeCell(source, id, count) {
  return `<td><button type="button" class="rds-eye" id="rds-eye-${rdsDomId(source, id)}" title="ดูรูปข้างรายการ" onclick="rdsOpen('${source}','${rdsEsc(id)}')"><i data-lucide="eye"></i><em>${count == null ? '…' : count}</em></button></td>`;
}

// โหลดจำนวนรูป + ป้ายรูปซ้ำ หลายใบในครั้งเดียว (ยังไม่รันไฟล์ 31 → ไม่มีป้ายรูปซ้ำ แต่ส่วนอื่นใช้ได้)
async function rdsLoadFlags(ids, kind, source) {
  const src = source || (kind === 'receive' ? RDS_SRC.receipt : RDS_SRC.pending);
  const list = [...new Set((ids || []).filter(Boolean))];
  if (!list.length) return;
  let rows = null;
  try { rows = await DB.listSlipPhotoFlagsSupabase(list, kind); } catch (e) { console.warn('rdsLoadFlags', e); rows = null; }
  const byId = {};
  (rows || []).forEach(r => { byId[r.request_id] = r; window._rdsFlags[rdsKey(src, r.request_id)] = r; });
  list.forEach(id => {
    const f = byId[id];
    const cell = document.getElementById('rds-flag-' + rdsDomId(src, id));
    if (cell && f) {
      const late = cell.dataset.late || '';
      const dup = rdsDupBadge(f);
      cell.innerHTML = (late + dup) || '<span class="rds-flag-none">-</span>';
    }
    const eye = document.getElementById('rds-eye-' + rdsDomId(src, id));
    const em = eye && eye.querySelector('em');
    if (em && f && f.photo_count != null) em.textContent = f.photo_count;
    else if (em && em.textContent === '…') em.textContent = rows === null ? '?' : '0';
  });
}

// ── แผงดูรูปด้านข้าง ───────────────────────────────────────
let rdsCur = null; // { source, id, photos: [], at: 0 }

function rdsData(source, id) {
  if (source === RDS_SRC.pending) {
    const items = (window._auditPendingStockLogs || []).filter(x => (x.requestId || x.id) === id);
    if (!items.length) return null;
    const f = items[0];
    return {
      title: { IN: 'รับเข้า', TRANSFER: 'โอนออก', OUT: 'เบิกใช้' }[f.type] || 'ใบสต๊อก',
      date: f.date, createdAt: f.createdAt, branch: (f.branch || '-') + (f.toBranch ? ' → ' + f.toBranch : ''), who: f.createdByName || '-',
      head: f.poNo ? `PO ${f.poNo}${f.supplierName ? ' · ' + f.supplierName : ''}` : '',
      cols: ['รายการ', 'จำนวน', 'หมายเหตุ'],
      rows: items.map(i => [i.productName || i.productCode || '-', `${i.qty} ${i.unit || ''}`, i.note || '-']),
      photos: [...new Set(items.flatMap(i => i.images || []))]
    };
  }
  if (source === RDS_SRC.approved) {
    const g = (window._audApprovedGroups || []).find(x => x.requestId === id);
    if (!g) return null;
    return {
      title: { IN: 'รับเข้า', TRANSFER: 'โอนออก', OUT: 'เบิกใช้' }[g.move_type] || 'ใบสต๊อก',
      date: g.log_date, createdAt: g.created_at, branch: (g.branch_name || '-') + (g.to_branch_name ? ' → ' + g.to_branch_name : ''), who: g.created_by_name || '-' + (g.approved_by_name ? ' · อนุมัติโดย ' + g.approved_by_name : ''),
      head: g.po_no ? `PO ${g.po_no}${g.supplier_name ? ' · ' + g.supplier_name : ''}` : '',
      cols: ['รายการ', 'จำนวน', 'สถานะ ERP'],
      rows: g.items.map(i => [i.product_name || i.product_code || '-', String(i.qty), i.erp_sync_status || '-']),
      photos: null // มาจากไฟล์ 31 (list_slip_photo_flags)
    };
  }
  if (source === RDS_SRC.receipt) {
    const r = (typeof audReceipts !== 'undefined' ? audReceipts : []).find(x => x.request_id === id);
    if (!r) return null;
    return {
      title: 'รับโอน', date: r.receive_date || r.log_date, createdAt: r.received_at, branch: `${r.from_branch || '-'} → ${r.to_branch || '-'}`,
      who: `${r.sent_by || '-'} → ${r.received_by || '-'}`, head: r.note ? 'หมายเหตุผู้รับ: ' + r.note : '',
      cols: ['รายการ', 'ส่ง', 'รับ'],
      rows: r.lines.map(l => [l.product_name || l.product_code || '-', String(l.sent ?? '-'), String(l.received ?? '-')]),
      photos: r.images || []
    };
  }
  return null;
}

async function rdsOpen(source, id) {
  const d = rdsData(source, id);
  if (!d) { Toast.show('ไม่พบใบนี้ — ลองรีเฟรชหน้า', 'error'); return; }
  const f = window._rdsFlags[rdsKey(source, id)];
  let photos = d.photos;
  if (!photos || !photos.length) photos = (f && f.photos) || photos || [];
  rdsCur = { source, id, photos: photos.filter(u => /^data:image\/|^https:\/\/|^storage:/.test(String(u))), at: 0, d, f };
  rdsPaint();
  if (!d.photos && !f) { // ตาราง "ตรวจแล้ว": โหลดรูปจากไฟล์ 31
    await rdsLoadFlags([id], 'slip', source);
    const f2 = window._rdsFlags[rdsKey(source, id)];
    if (rdsCur && rdsCur.id === id) { rdsCur.f = f2; rdsCur.photos = ((f2 && f2.photos) || []).filter(u => /^https:\/\/|^storage:|^data:image\//.test(String(u))); rdsPaint(); }
  }
}

function rdsPaint() {
  const c = rdsCur; if (!c) return;
  const d = c.d;
  let host = document.getElementById('rds-viewer');
  if (!host) {
    host = document.createElement('div');
    host.id = 'rds-viewer'; host.className = 'rds-viewer-wrap';
    host.addEventListener('click', e => { if (e.target === host) rdsClose(); });
    document.body.appendChild(host);
    document.addEventListener('keydown', rdsKey_);
  }
  const main = c.photos[c.at];
  const flags = rdsLateBadge(d.date, d.createdAt) + rdsDupBadge(c.f);
  const btns = c.source === RDS_SRC.pending
    ? `<button class="btn btn-danger" data-write onclick="rdsReject()"><i data-lucide="x"></i> ตีกลับทั้งคำขอ</button>
       <button class="btn btn-success" data-write onclick="rdsApprove()"><i data-lucide="check"></i> อนุมัติทั้งคำขอ</button>
       <button class="btn btn-ghost" onclick="rdsFull()">ดูรายละเอียดเต็ม</button>`
    : c.source === RDS_SRC.receipt
      ? `<button class="btn btn-primary" onclick="rdsReceipt()"><i data-lucide="git-compare"></i> เทียบและตัดสิน</button>`
      : '';
  const dup = c.f && Array.isArray(c.f.dup) && c.f.dup.length
    ? `<div class="rds-dup-list"><b>รูปเหมือนใบก่อน:</b> ${c.f.dup.slice(0, 5).map(x => `${rdsEsc(x.kind_word || x.kind || '')} ${x.at ? new Date(x.at).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok' }) : ''} ${rdsEsc(x.who || '')}`).join(' · ')}</div>` : '';
  host.innerHTML = `<aside class="rds-viewer" role="dialog" aria-label="ดูรูปข้างรายการ">
    <header class="rds-viewer-head"><div><b>${rdsEsc(d.title)}</b> · ${d.date ? formatDate(d.date) : '-'} · ${rdsEsc(d.branch)}<div class="rds-viewer-sub">ผู้บันทึก ${rdsEsc(d.who)}${d.head ? ' · ' + rdsEsc(d.head) : ''}</div></div>
      <button class="btn btn-ghost btn-icon btn-sm" onclick="rdsClose()" title="ปิด"><i data-lucide="x"></i></button></header>
    <div class="rds-viewer-body">
      <section class="rds-viewer-photos">
        <div class="rds-viewer-main">${main ? `<img src="${rdsEsc(main)}" alt="รูปที่ ${c.at + 1}">` : '<div class="rds-viewer-empty">ไม่มีรูป</div>'}</div>
        ${c.photos.length > 1 ? `<div class="rds-viewer-strip">${c.photos.map((u, n) => `<button type="button" class="${n === c.at ? 'on' : ''}" onclick="rdsPick(${n})"><img src="${rdsEsc(u)}" alt="รูปที่ ${n + 1}"></button>`).join('')}</div>` : ''}
        <div class="rds-viewer-count">รูป ${c.photos.length ? c.at + 1 : 0}/${c.photos.length}</div>
      </section>
      <section class="rds-viewer-info">
        ${flags ? `<div class="rds-viewer-flags">${flags}</div>` : ''}${dup}
        <div class="table-wrap"><table><thead><tr>${d.cols.map(h => `<th>${rdsEsc(h)}</th>`).join('')}</tr></thead>
          <tbody>${d.rows.map(r => `<tr>${r.map(v => `<td>${rdsEsc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        <div class="rds-viewer-actions">${btns}</div>
      </section>
    </div></aside>`;
  if (typeof lucide !== 'undefined') lucide.createIcons();
}
function rdsPick(n) { if (rdsCur) { rdsCur.at = n; rdsPaint(); } }
function rdsKey_(e) {
  if (!rdsCur) return;
  if (e.key === 'Escape') rdsClose();
  else if (e.key === 'ArrowRight' && rdsCur.at < rdsCur.photos.length - 1) rdsPick(rdsCur.at + 1);
  else if (e.key === 'ArrowLeft' && rdsCur.at > 0) rdsPick(rdsCur.at - 1);
}
function rdsClose() {
  rdsCur = null;
  document.getElementById('rds-viewer')?.remove();
  document.removeEventListener('keydown', rdsKey_);
}
function rdsApprove() { const id = rdsCur && rdsCur.id; rdsClose(); if (id) audStockRequestAction(id, 'อนุมัติแล้ว'); }
function rdsReject() { const id = rdsCur && rdsCur.id; rdsClose(); if (id) audStockRequestReject(id); }
function rdsFull() { const id = rdsCur && rdsCur.id; rdsClose(); if (id) audOpenStockRequestGroup(id); }
function rdsReceipt() { const id = rdsCur && rdsCur.id; rdsClose(); if (id && typeof audShowReceipt === 'function') audShowReceipt(id); }
