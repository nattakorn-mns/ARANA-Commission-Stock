/**
 * ARANA CLINIC — Stock Card Module
 * js/modules/stockcard.js
 */

let scTab = 'stockcard';
let wcCounted = {};
let wcCategory = 'ทั้งหมด';

function renderStockCardShell(container) {
  container.innerHTML = `
  <div>
    <div id="sc-body"></div>
  </div>`;
}

function renderStockCard(container) {
  scTab = 'stockcard';
  renderStockCardShell(container);
  scRender();
  lucide.createIcons();
}

function scSwitch(tab) {
  scTab = tab;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  const el = document.getElementById(`sc-tab-${tab}`);
  if (el) el.classList.add('active');
  scRender();
}

function renderWeeklyCount(container) {
  scTab = 'weekly';
  renderStockCardShell(container);
  scRender();
  lucide.createIcons();
}

function renderBalance(container) {
  scTab = 'balance';
  renderStockCardShell(container);
  scRender();
  lucide.createIcons();
}

function scRender() {
  const body = document.getElementById('sc-body');
  if (!body) return;
  if (scTab === 'stockcard') scRenderStockCard(body);
  else if (scTab === 'weekly') scRenderWeekly(body);
  else scRenderBalance(body);
}

// ── TAB 1: Stock Card ─────────────────────────────────────
function scRenderStockCard(body) {
  const canExport = currentUser.role !== 'Frontdesk';
  const canSeeBalance = currentUser.role !== 'Frontdesk';

  body.innerHTML = `
  <div class="filter-bar" style="position:relative;">
    ${canExport ? `<div class="filter-actions"><button class="btn btn-ghost btn-sm" onclick="scExportCSV()"><i data-lucide="download"></i> ดาวน์โหลด Excel</button></div>` : ''}
    <div class="filter-group" style="grid-column: 1 / -1;">
      <label class="filter-label">ค้นหา</label>
      <input type="text" class="filter-input" id="sc-search" placeholder="รหัส / ชื่อสินค้า..." oninput="scRenderTable()" style="width:100%;" />
    </div>
    <div class="filter-group">
      <label class="filter-label">จากวันที่</label>
      <input type="date" class="filter-input" id="sc-from" onchange="scRenderTable()" />
    </div>
    <div class="filter-group">
      <label class="filter-label">ถึงวันที่</label>
      <input type="date" class="filter-input" id="sc-to" onchange="scRenderTable()" />
    </div>
    <div class="filter-group">
      <label class="filter-label">ประเภท</label>
      <select class="filter-select" id="sc-type" onchange="scRenderTable()">
        <option value="">ทั้งหมด</option>
        <option value="IN">รับเข้า</option>
        <option value="OUT">เบิกออก</option>
        <option value="TRANSFER">โอนสาขา</option>
      </select>
    </div>
  </div>
  <div class="glass-card" style="padding:0;overflow:hidden;">
    <div class="table-wrap" style="border:none;border-radius:0;" id="sc-table-wrap">
      <div class="loading-placeholder"><div class="spinner"></div></div>
    </div>
  </div>`;

  scCache.key = null;
  setTimeout(() => scRenderTable(), 100);
}

// Movements are fetched once per branch + date range; search and type filters work on the cached rows.
let scCache = { key: null, rows: [] };
let scShown = [];

async function scRenderTable() {
  const search = document.getElementById('sc-search')?.value.toLowerCase() || '';
  const dateFrom = document.getElementById('sc-from')?.value || '';
  const dateTo = document.getElementById('sc-to')?.value || '';
  const type = document.getElementById('sc-type')?.value || '';
  const canSeeBalance = currentUser.role !== 'Frontdesk';

  const wrap = document.getElementById('sc-table-wrap');
  if (!wrap) return;

  const key = currentBranch + '|' + dateFrom + '|' + dateTo;
  if (scCache.key !== key) {
    wrap.innerHTML = `<div class="loading-placeholder"><div class="spinner"></div></div>`;
    scCache = { key, rows: await DB.getStockMovementSupabase(currentBranch, { from: dateFrom, to: dateTo }) };
    scFillRunningBalance(scCache.rows);
  }
  let logs = scCache.rows;
  if (dateFrom) logs = logs.filter(l => l.date >= dateFrom);
  if (dateTo) logs = logs.filter(l => l.date <= dateTo);
  if (type) logs = logs.filter(l => l.type === type);
  if (search) logs = logs.filter(l => l.productCode?.toLowerCase().includes(search) || l.productName?.toLowerCase().includes(search));
  scShown = logs;

  const banner = `<div class="sc-opening-note"><i data-lucide="info"></i>
    <span>ยอดตั้งต้นของทุกรายการ <b>ตั้งตาม ERP วันที่ ${SC_OPENING_LABEL}</b> — ค้นหาสินค้า 1 รายการเพื่อดูบรรทัด "ยอดยกมา"</span></div>`;

  if (!logs.length) {
    const filtered = search || type || dateFrom || dateTo;
    wrap.innerHTML = banner + `<div class="empty-state"><i data-lucide="database"></i>
      <h4>${filtered ? 'ไม่พบรายการตามที่ค้นหา' : 'ยังไม่มีการรับเข้า เบิกออก หรือโอน ที่สาขานี้'}</h4>
      <p>${filtered ? 'ลองเปลี่ยนคำค้นหา ช่วงวันที่ หรือประเภท' : 'เมื่อมีการบันทึก รายการจะแสดงที่นี่'}${canSeeBalance ? ' · ยอดคงเหลือปัจจุบันดูได้ที่เมนู "สต๊อกคงเหลือ"' : ''}</p></div>`;
    lucide.createIcons(); return;
  }

  // One product on screen → show its opening balance as the last (oldest) row.
  const codes = new Set(logs.map(l => l.productCode));
  const opening = canSeeBalance && codes.size === 1 ? scOpeningBalance(scCache.rows, [...codes][0]) : null;
  const openingRow = opening == null ? '' : `<tr class="sc-opening-row">
      <td class="nowrap">${dateFrom ? formatDate(dateFrom) : SC_OPENING_LABEL}</td>
      <td colspan="5">${dateFrom ? 'ยอดยกมา' : `ยอดยกมา (ตั้งตาม ERP ${SC_OPENING_LABEL})`}</td>
      <td class="num stock-bal">${opening}</td><td colspan="3"></td></tr>`;

  wrap.innerHTML = banner + `
  <table>
    <thead>
      <tr>
        <th>วันที่</th>
        <th>ประเภท</th>
        <th>รหัส</th>
        <th>รายการ</th>
        <th class="num">รับเข้า</th>
        <th class="num">เบิกออก</th>
        ${canSeeBalance ? '<th class="num">คงเหลือ</th>' : ''}
        <th>สถานะ</th>
        <th>ผู้บันทึก</th>
        <th>แหล่งที่มา</th>
      </tr>
    </thead>
    <tbody>
      ${logs.map(l => {
        const isIn = l.direction === 'IN';
        const bal = l.balanceAfter;
        const sourceColor = { 'ห้องตรวจ': 'blue', 'ห้องทรีทเมนท์': 'purple', 'ทั่วไป': 'gray' }[l.source] || 'gray';
        const where = l.type === 'TRANSFER' && l.otherBranch ? (l.isIncoming ? 'รับโอนจาก ' : 'โอนไป ') + l.otherBranch : l.source;
        const balCell = l.appliesToBalance
          ? `<td class="num stock-bal ${bal<=0?'zero':bal<=5?'low':''}">${bal}</td>`
          : `<td class="num" style="color:var(--gray-400);" title="ยังไม่ตัดสต็อก — จะตัดเมื่อบัญชีอนุมัติ">—</td>`;
        return `<tr>
          <td class="nowrap">${formatDate(l.date)}</td>
          <td>${typeBadge(l.type)}</td>
          <td><code style="font-size:0.75rem;background:var(--gray-100);padding:2px 5px;border-radius:4px;">${l.productCode||'-'}</code></td>
          <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${l.productName||''}">${l.productName||'-'}</td>
          <td class="num stock-in">${isIn ? l.qty : '-'}</td>
          <td class="num stock-out">${!isIn ? l.qty : '-'}</td>
          ${canSeeBalance ? balCell : ''}
          <td>${statusBadge(l.auditStatus||'รอตรวจสอบ')}</td>
          <td style="font-size:0.78rem;">${l.createdByName||'-'}</td>
          <td>${where ? `<span class="badge" style="background:var(--${sourceColor}-50);color:var(--${sourceColor}-700);font-size:0.72rem;">${where}</span>` : '-'}</td>
        </tr>`;
      }).join('')}
      ${openingRow}
    </tbody>
  </table>`;
  lucide.createIcons();
}

// Stock was set to the ERP balance on 18/10/2569 before staff started recording.
const SC_OPENING_LABEL = '18/10/2569';

// Balance before the oldest applied movement of one product (rows are newest first).
function scOpeningBalance(rows, code) {
  const applied = rows.filter(l => l.productCode === code && l.appliesToBalance && l.balanceAfter != null);
  if (!applied.length) return null;
  const oldest = applied[applied.length - 1];
  return Math.round((oldest.balanceAfter - (oldest.direction === 'IN' ? 1 : -1) * (Number(oldest.qty) || 0)) * 1000) / 1000;
}

// The new server sends the balance after each row. The old one does not, so walk forward from the oldest row.
function scFillRunningBalance(rows) {
  if (!rows.length || rows.some(l => l.balanceAfter !== undefined)) return;
  const byDate = (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  const run = {};
  [...rows].reverse().sort(byDate).forEach(l => {
    run[l.productCode] = (run[l.productCode] || 0) + (l.direction === 'IN' ? 1 : -1) * (Number(l.qty) || 0);
    l.balanceAfter = Math.round(run[l.productCode] * 1000) / 1000;
    l.appliesToBalance = true;
  });
}

// Exports exactly what is on screen (same filters).
function scExportCSV() {
  const canSeeBalance = currentUser.role !== 'Frontdesk';
  const rows = [['วันที่','ประเภท','รหัส','รายการ','รับเข้า','เบิกออก', ...(canSeeBalance ? ['คงเหลือ'] : []), 'แหล่งที่มา','สถานะ','ผู้บันทึก']];
  scShown.forEach(l => rows.push([l.date, l.type, l.productCode, l.productName, l.direction === 'IN' ? l.qty : '', l.direction !== 'IN' ? l.qty : '',
    ...(canSeeBalance ? [l.appliesToBalance ? l.balanceAfter : 'ยังไม่ตัด'] : []),
    l.type === 'TRANSFER' && l.otherBranch ? (l.isIncoming ? 'รับโอนจาก ' : 'โอนไป ') + l.otherBranch : (l.source || ''), l.auditStatus, l.createdByName]));
  const csv = rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g,'""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = 'data:text/csv;charset=utf-8,﻿' + encodeURIComponent(csv);
  a.download = `stock_card_${currentBranch}_${todayISO()}.csv`;
  a.click();
}

// ── TAB 2: Weekly Count ───────────────────────────────────
// wcItems comes from the central database; null means the server is not upgraded yet (on-device fallback).
let wcItems = null;

function scRenderWeekly(body) {
  const weekStart = getWeekStart();
  wcCounted = {};
  const catOptions = ['ทั้งหมด','ยา','วัสดุ','อุปกรณ์','สำนักงาน'];

  body.innerHTML = `
  <div class="glass-card" style="margin-bottom:16px;">
    <div class="wc-toolbar">
      <div class="form-group">
        <label class="form-label">สัปดาห์ที่นับ</label>
        <input type="date" class="filter-input" id="wc-week" value="${weekStart}" onchange="wcLoad()" />
      </div>
      <div class="form-group">
        <label class="form-label">หมวดหมู่</label>
        <select class="filter-select" id="wc-cat" onchange="wcCategory=this.value;wcPage=1;scRenderWeeklyTable()">
          ${catOptions.map(c => `<option value="${c}" ${c===wcCategory?'selected':''}>${c}</option>`).join('')}
        </select>
      </div>
      <div class="form-group" style="flex:1;">
        <label class="form-label">ค้นหา</label>
        <input type="text" class="filter-input" id="wc-search" placeholder="รหัส / ชื่อสินค้า..." oninput="wcPage=1;scRenderWeeklyTable()" style="width:100%;" />
      </div>
      <button class="btn btn-primary" id="wc-save-btn" onclick="wcSaveAll()">
        <i data-lucide="check-circle"></i> บันทึก <span id="wc-pending-count"></span>
      </button>
    </div>
    <div id="weekly-table-wrap"></div>
  </div>
  <div id="wc-result-wrap"></div>`;

  wcLoad();
}

async function wcLoad() {
  const week = document.getElementById('wc-week')?.value || getWeekStart();
  wcCounted = {};
  wcEditing = new Set();
  wcPage = 1;
  const wrap = document.getElementById('weekly-table-wrap');
  if (wrap) wrap.innerHTML = `<div class="loading-placeholder"><div class="spinner"></div></div>`;
  try {
    const res = await DB.getWeeklyCountSupabase(currentBranch, week);
    wcItems = res ? res.items || [] : null;
  } catch (e) {
    wcItems = null;
    Toast.show('โหลดรายการเช็คสต๊อกไม่สำเร็จ: ' + DB.stockErrorText(e), 'error', 5000);
  }
  scRenderWeeklyTable();
}

function wcProducts() {
  if (!wcItems) return DB.getProducts();
  return wcItems.map(i => ({ code: i.product_code, name: i.product_name, unit: i.unit, category: i.category,
    saved: i.counted_qty == null ? undefined : Number(i.counted_qty) }));
}

function scRenderWeeklyTable() {
  const wrap = document.getElementById('weekly-table-wrap');
  if (!wrap) return;
  const search = document.getElementById('wc-search')?.value.toLowerCase() || '';
  const cat = wcCategory;

  let products = wcProducts();
  if (cat !== 'ทั้งหมด') products = products.filter(p => p.category === cat);
  if (search) products = products.filter(p => p.name?.toLowerCase().includes(search) || p.code?.toLowerCase().includes(search));

  // Not-counted items first, then counted ones; 20 rows per page across both groups.
  const notCounted = products.filter(p => p.saved === undefined);
  const counted = products.filter(p => p.saved !== undefined);
  const all = [...notCounted, ...counted];
  const pages = Math.max(1, Math.ceil(all.length / WC_PAGE_SIZE));
  wcPage = Math.min(Math.max(1, wcPage), pages);
  const shown = all.slice((wcPage - 1) * WC_PAGE_SIZE, wcPage * WC_PAGE_SIZE);

  const input = p => `<input type="number" class="count-input" id="wc-input-${p.code}" placeholder="นับได้" min="0" step="any" inputmode="decimal"
      value="${wcCounted[p.code] ?? (wcEditing.has(p.code) ? p.saved : '')}" oninput="wcSetCount('${p.code}',this.value)" />`;
  const row = p => {
    const isSaved = p.saved !== undefined;
    const editing = !isSaved || wcEditing.has(p.code);
    return `
        <div class="count-row" id="count-row-${p.code}">
          <div class="count-row-info">
            <div class="count-row-code">${p.code}</div>
            <div class="count-row-name" style="display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">${p.name}</div>
          </div>
          ${editing ? input(p) : `<span class="count-result-badge count-match">นับแล้ว: ${p.saved}</span>
            <button class="btn btn-ghost btn-sm" onclick="wcEdit('${p.code}')"><i data-lucide="pencil"></i> แก้ไข</button>`}
          <span class="count-unit">${p.unit||''}</span>
        </div>`;
  };
  const header = (isCounted, n) => `<div class="count-section-header ${isCounted?'counted':'not-counted'}">
        <i data-lucide="${isCounted?'check-circle':'clock'}"></i> ${isCounted?'นับแล้ว':'ยังไม่นับ'} (${n} รายการ)</div>`;

  const firstCounted = shown.findIndex(p => p.saved !== undefined);
  let html = '<div class="count-section">';
  if (!shown.length) html += `<p style="font-size:0.82rem;color:var(--gray-400);padding:8px 12px;">ไม่มีรายการ</p>`;
  shown.forEach((p, i) => {
    if (i === 0 && p.saved === undefined) html += header(false, notCounted.length);
    if (i === firstCounted) html += header(true, counted.length);
    html += row(p);
  });
  html += '</div>';
  if (pages > 1) html += `<div class="wc-pager">
      <button class="btn btn-ghost btn-sm" ${wcPage<=1?'disabled':''} onclick="wcGo(${wcPage-1})"><i data-lucide="chevron-left"></i> ก่อนหน้า</button>
      <span>หน้า ${wcPage} / ${pages} · ทั้งหมด ${all.length} รายการ</span>
      <button class="btn btn-ghost btn-sm" ${wcPage>=pages?'disabled':''} onclick="wcGo(${wcPage+1})">ถัดไป <i data-lucide="chevron-right"></i></button>
    </div>`;
  wrap.innerHTML = html;
  wcUpdatePending();
  lucide.createIcons();
}

const WC_PAGE_SIZE = 20;
let wcPage = 1;
let wcEditing = new Set();

function wcGo(page) {
  wcPage = page;
  scRenderWeeklyTable();
  document.querySelector('.wc-toolbar')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function wcEdit(code) {
  wcEditing.add(code);
  scRenderWeeklyTable();
  document.getElementById('wc-input-' + code)?.focus();
}

function wcUpdatePending() {
  const n = Object.keys(wcCounted).length;
  const el = document.getElementById('wc-pending-count');
  if (el) el.textContent = n ? `(${n} รายการ)` : '';
}

function wcSetCount(code, val) {
  const raw = String(val ?? '').trim();
  const n = Number(raw);
  // 0 is a real count (item fully used up); fractions are allowed for ซีซี/ยูนิต.
  if (raw !== '' && Number.isFinite(n) && n >= 0) wcCounted[code] = Math.round(n * 1000) / 1000;
  else delete wcCounted[code];
  wcUpdatePending();
}

async function wcSaveAll() {
  const week = document.getElementById('wc-week')?.value || getWeekStart();
  const codes = Object.keys(wcCounted);
  if (!codes.length) { Toast.show('กรุณานับสต๊อกอย่างน้อย 1 รายการ', 'warning'); return; }

  const btn = document.getElementById('wc-save-btn');
  if (btn) btn.disabled = true;
  let res;
  try {
    res = await DB.saveWeeklyCountSupabase(currentBranch, week, codes.map(code => ({ product_code: code, counted_qty: wcCounted[code] })));
  } catch (e) {
    Toast.show('บันทึกไม่สำเร็จ: ' + DB.stockErrorText(e), 'error', 6000);
    return;
  } finally {
    if (btn) btn.disabled = false;
  }

  let results;
  if (res === null) {
    // Server not upgraded yet: keep the old on-device save so the count is not lost.
    const balMap = DB.getStockBalance(currentBranch);
    codes.forEach(code => DB.saveWeeklyCount({ weekStart: week, branch: currentBranch, productCode: code, counted: wcCounted[code], countedBy: currentUser.id, countedAt: new Date().toISOString() }));
    results = codes.map(code => {
      const p = DB.getProductByCode(code);
      return { code, name: p?.name || code, unit: p?.unit || '', counted: wcCounted[code], system: balMap[code] || 0, isMatch: wcCounted[code] === (balMap[code] || 0) };
    });
    Toast.show(`บันทึกผลการนับ ${codes.length} รายการ (เก็บในเครื่องนี้ชั่วคราว รอติดตั้งฐานข้อมูลกลาง)`, 'warning', 6000);
  } else {
    wcItems = (res && res.items) || wcItems;
    const saved = new Set(codes);
    results = (wcItems || []).filter(i => saved.has(i.product_code)).map(i => ({
      code: i.product_code, name: i.product_name, unit: i.unit || '', counted: Number(i.counted_qty),
      system: i.system_qty == null ? null : Number(i.system_qty), isMatch: i.is_match !== false }));
    Toast.show(`บันทึกผลการนับ ${codes.length} รายการเข้าระบบกลางเรียบร้อย`, 'success');
  }
  wcCounted = {};
  wcEditing = new Set();
  wcRenderResult(results);
  scRenderWeeklyTable();
}

function wcRenderResult(results) {
  const resultWrap = document.getElementById('wc-result-wrap');
  if (!resultWrap) return;
  const canSeeBalance = currentUser.role !== 'Frontdesk';
  // พนักงานหน้าร้านนับแบบไม่เห็นยอด: ไม่บอก ตรง/ไม่ตรง — ผู้ตรวจเป็นคนเทียบกับยอดในระบบ (คุณออม 14/11)
  if (!canSeeBalance) {
    resultWrap.innerHTML = `<div class="glass-card"><div class="alert-box alert-success"><i data-lucide="check-circle"></i><span>บันทึกผลการนับ ${results.length} รายการแล้ว — ผู้ตรวจจะเทียบกับยอดในระบบเอง</span></div></div>`;
    lucide.createIcons();
    return;
  }
  const mismatches = results.filter(r => !r.isMatch);
  const matches = results.length - mismatches.length;

  let html = `<div class="glass-card">
    <div class="section-header" style="margin-bottom:12px;"><span class="section-title">ผลการเช็คสต๊อก</span></div>`;
  if (mismatches.length === 0) {
    html += `<div class="alert-box alert-success"><i data-lucide="check-circle"></i><span>สต๊อกตรงทั้งหมด ${results.length} รายการ ✓</span></div>`;
  } else {
    html += `<div class="alert-box alert-warning" style="margin-bottom:12px;"><i data-lucide="alert-triangle"></i><span>พบสต๊อกไม่ตรง ${mismatches.length} รายการ</span></div>`;
    mismatches.forEach(r => {
      const diff = r.system == null ? null : Math.round((r.counted - r.system) * 1000) / 1000;
      html += `
        <div class="count-row" style="border:1px solid var(--red-100);background:var(--red-100);">
          <div class="count-row-info">
            <div class="count-row-code">${r.code}</div>
            <div class="count-row-name">${r.name}</div>
          </div>
          ${canSeeBalance && diff != null ? `
          <span style="font-size:0.82rem;color:var(--gray-500);">ระบบ: ${r.system} | นับได้: ${r.counted}</span>
          <span class="count-result-badge ${diff>0?'count-match':'count-mismatch'}">${diff>0?'+':''}${diff} ${r.unit}</span>
          ` : `<span class="count-result-badge count-mismatch">ไม่ตรง</span>`}
        </div>`;
    });
    if (matches) html += `<p style="margin-top:10px;font-size:0.8rem;color:var(--green-600);">✓ ตรงอีก ${matches} รายการ</p>`;
  }
  html += `</div>`;
  resultWrap.innerHTML = html;
  lucide.createIcons();
}

// ── TAB 3: Balance (Audit/Admin) ─────────────────────────
function scRenderBalance(body) {
  body.innerHTML = `
  <div class="filter-bar" style="position:relative;">
    <div class="filter-actions"><button class="btn btn-ghost btn-sm" onclick="balExport()"><i data-lucide="download"></i> ดาวน์โหลด Excel</button></div>
    <div class="filter-group" style="grid-column: 1 / -1;">
      <label class="filter-label">ค้นหา</label>
      <input type="text" class="filter-input" id="bal-search" placeholder="รหัส / ชื่อ..." oninput="balRender()" style="width:100%;" />
    </div>
    <div class="filter-group">
      <label class="filter-label">หมวดหมู่</label>
      <select class="filter-select" id="bal-cat" onchange="balRender()">
        <option value="">ทั้งหมด</option>
        <option value="ยา">ยา</option>
        <option value="วัสดุ">วัสดุ</option>
        <option value="อุปกรณ์">อุปกรณ์</option>
        <option value="สำนักงาน">สำนักงาน</option>
      </select>
    </div>
    <div class="filter-group">
      <label class="filter-label">สาขา</label>
      <select class="filter-select" id="bal-branch" onchange="balRender()">
        <option value="ALL">ทุกสาขา</option>
        <option value="พิษณุโลก">พิษณุโลก</option>
        <option value="กำแพงเพชร">กำแพงเพชร</option>
        <option value="แม่สอด">แม่สอด</option>
        <option value="นครสวรรค์">นครสวรรค์</option>
      </select>
    </div>
  </div>
  <div class="card" style="padding:0;overflow:hidden;">
    <div class="table-wrap" style="border:none;border-radius:0;box-shadow:none;" id="bal-table-wrap">
      <div class="loading-placeholder"><div class="spinner"></div></div>
    </div>
  </div>`;

  // Set default branch to ALL
  document.getElementById('bal-branch').value = 'ALL';

  setTimeout(() => balRender(), 100);
}

async function balRender() {
  const search = document.getElementById('bal-search')?.value.toLowerCase() || '';
  const cat = document.getElementById('bal-cat')?.value || '';
  const branch = document.getElementById('bal-branch')?.value || 'ALL';
  const wrap = document.getElementById('bal-table-wrap');
  if (!wrap) return;
  wrap.innerHTML = `<div class="loading-placeholder"><div class="spinner"></div></div>`;

  const isAll = branch === 'ALL';
  const allBalances = await DB.getAllBranchBalancesSupabase();

  // จัดกลุ่มข้อมูลตามสินค้า
  const productMap = {};
  allBalances.forEach(r => {
    if (!productMap[r.product_code]) {
      productMap[r.product_code] = { code: r.product_code, name: r.product_name, category: r.category, unit: r.unit, byBranch: {} };
    }
    productMap[r.product_code].byBranch[r.branch_name] = r.qty_on_hand;
  });
  let products = Object.values(productMap);

  if (cat) products = products.filter(p => p.category === cat);
  if (search) products = products.filter(p => p.code?.toLowerCase().includes(search) || p.name?.toLowerCase().includes(search));

  const branchList = ['พิษณุโลก','กำแพงเพชร','แม่สอด','นครสวรรค์'];

  wrap.innerHTML = `
  <table>
    <thead>
      <tr>
        <th>รหัส</th>
        <th>รายการ</th>
        <th>หมวดหมู่</th>
        <th>หน่วย</th>
        ${isAll ? branchList.map(b => `<th class="num">${b}</th>`).join('') + '<th class="num">รวมทั้งหมด</th>' : `
        <th class="num">คงเหลือ</th>
        <th>สถานะ</th>
        `}
      </tr>
    </thead>
    <tbody>
      ${products.map(p => {
        if (isAll) {
          const vals = branchList.map(b => p.byBranch[b] || 0);
          const total = vals.reduce((a,b) => a+b, 0);
          return `<tr>
            <td><code style="font-size:0.75rem;background:rgba(0,0,0,0.06);padding:2px 6px;border-radius:4px;">${p.code}</code></td>
            <td style="font-weight:600;">${p.name}</td>
            <td>${p.category||'-'}</td>
            <td>${p.unit||'-'}</td>
            ${vals.map(v => `<td class="num ${v < 0 ? 'bal-neg' : v === 0 ? 'bal-zero' : 'bal-has'}">${v}</td>`).join('')}
            <td class="num" style="font-weight:700;">${total}</td>
          </tr>`;
        } else {
          const bal = p.byBranch[branch] || 0;
          const isLow = bal > 0 && bal <= 10;
          const isZero = bal <= 0;
          return `<tr style="${isZero?'background:var(--red-50);':isLow?'background:var(--amber-50);':''}">
            <td><code style="font-size:0.75rem;background:rgba(0,0,0,0.06);padding:2px 6px;border-radius:4px;">${p.code}</code></td>
            <td style="font-weight:600;">${p.name}</td>
            <td>${p.category||'-'}</td>
            <td>${p.unit||'-'}</td>
            <td class="num stock-bal ${isZero?'zero':isLow?'low':''}">${bal}</td>
            <td>${isZero?'<span class="badge badge-rejected">หมด</span>':isLow?'<span class="badge badge-waiting">ใกล้หมด</span>':'<span class="badge badge-approved">ปกติ</span>'}</td>
          </tr>`;
        }
      }).join('')}
    </tbody>
  </table>`;
  window._balProductsCache = products;
  lucide.createIcons();
}

function balExport() {
  const branch = document.getElementById('bal-branch')?.value || 'ALL';
  const isAll = branch === 'ALL';
  const branchList = ['พิษณุโลก','กำแพงเพชร','แม่สอด','นครสวรรค์'];
  const products = window._balProductsCache || [];
  let rows = [];

  if (isAll) {
    rows.push(['รหัส','รายการ','หมวดหมู่','หน่วย', ...branchList, 'รวมทั้งหมด']);
    products.forEach(p => {
      const vals = branchList.map(b => p.byBranch[b] || 0);
      const total = vals.reduce((a,b) => a+b, 0);
      rows.push([p.code, p.name, p.category, p.unit, ...vals, total]);
    });
  } else {
    rows.push(['รหัส','รายการ','หมวดหมู่','หน่วย','คงเหลือ']);
    products.forEach(p => rows.push([p.code, p.name, p.category, p.unit, p.byBranch[branch] || 0]));
  }

  const csv = rows.map(r => r.map(c => `"${String(c??'').replace(/"/g,'""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = 'data:text/csv;charset=utf-8,\uFEFF' + encodeURIComponent(csv);
  a.download = `stock_balance_${branch}_${todayISO()}.csv`;
  a.click();
}
