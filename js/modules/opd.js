/**
 * ARANA CLINIC — OPD Module (Phase A — Fixed & Searchable)
 * js/modules/opd.js
 *
 * Fixes in this version:
 * 1. Shared bill upsell — load services from shared bill for upsell
 * 2. Walk-in option in upsell dropdown (oldPrice=0)
 * 3. 'จ่ายเพิ่มจากมัดจำ' payType -> commissionBase = amountPaid directly
 * 4. Editable commission base + HR Note field when manually edited
 * 5. Mandatory OPD photo validation
 * 6. Searchable Select (SS) for Programs and Supplies
 * 7. Cursor-stable inputs and real-time calc from previous fixes
 */

// ── Search-Select (SS) Component ──────────────────────────
(function injectSSStyles() {
  if (document.getElementById('ss-styles')) return;
  const s = document.createElement('style');
  s.id = 'ss-styles';
  s.textContent = `
    .ss-wrap { position:relative; }
    .ss-input { width:100%; }
    .ss-list {
      display:none; position:absolute; z-index:9999; width:100%;
      max-height:360px; overflow-y:auto; background:#fff;
      border:1px solid hsl(220,8%,82%); border-radius:10px;
      box-shadow:0 8px 24px rgba(139,26,58,0.10); margin-top:2px;
    }
    .ss-item {
      padding:8px 12px; cursor:pointer; font-size:0.82rem;
      border-bottom:1px solid hsl(220,8%,96%); line-height:1.4;
    }
    .ss-item:hover, .ss-item.active { background:hsl(345,50%,96%); color:hsl(345,65%,32%); }
    .ss-item-code { color:hsl(220,10%,55%); font-size:0.72rem; margin-right:6px; }
    .ss-item-header { padding:6px 12px; font-size:0.75rem; font-weight:700; color:var(--burgundy-800); background:var(--burgundy-50); pointer-events:none; }
  `;
  document.head.appendChild(s);
})();

function buildSS(uid, items, selectedCode, onPickFn, placeholder) {
  const isProg = uid.toLowerCase().includes('prog');
  const sel = items.find(x => x.code === selectedCode && !x.isHeader);
  let display = '';
  if (sel) {
    if (sel.code === 'walkin' || sel.code === 'manual') display = sel.name;
    else if (sel.code.startsWith('svc:') || sel.code.startsWith('shared:')) display = sel.name;
    else if (isProg) display = sel.name;
    else display = sel.name; // Removed code prefix
  } else if (selectedCode && uid.startsWith('salenp-')) {
    display = String(selectedCode); // (ออม 26/12) โปรที่ขาย พิมพ์ชื่อเองได้ ไม่ต้องเลือกจากรายการ
  }
  
  const opts = items.map(item => {
    if (item.isHeader) {
      return `<div class="ss-item-header">${item.name}</div>`;
    }
    const name = (item.name||'').replace(/"/g,'&quot;');
    const search = (item.code + ' ' + item.name).toLowerCase();
    
    // รหัสแสดงเฉพาะรายการยา/สินค้า — รหัสโปรแกรมเป็นแท็กหลังบ้าน ไม่ให้น้องเห็น (คุณออม 18/10)
    const showCode = uid.startsWith('supprod') && !isProg;
    const codeHtml = showCode ? `<span class="ss-item-code">${item.code}</span>` : '';
    
    return `<div class="ss-item" data-code="${item.code}" data-text="${search}" onmousedown="ssPick(event,'${uid}','${item.code}','${onPickFn}')">${codeHtml}${name}</div>`;
  }).join('');
  return `<div class="ss-wrap" id="sswrap-${uid}">
    <input type="text" class="form-input ss-input" id="ssinput-${uid}" value="${display.replace(/"/g,'&quot;')}" placeholder="${placeholder||'พิมพ์เพื่อค้นหา...'}" autocomplete="off" oninput="ssFilter('${uid}')" onfocus="ssOpen(event,'${uid}')" />
    <input type="hidden" id="ssval-${uid}" value="${selectedCode||''}" />
    <div class="ss-list" id="sslist-${uid}">${opts}</div>
  </div>`;
}

function ssFilter(uid) {
  const inp = document.getElementById('ssinput-' + uid);
  const list = document.getElementById('sslist-' + uid);
  if (!inp || !list) return;
  const q = inp.value.toLowerCase().trim();
  let visible = 0;
  list.querySelectorAll('.ss-item').forEach(el => {
    const match = !q || el.dataset.text.includes(q);
    el.style.display = match ? '' : 'none';
    if (match) visible++;
  });
  list.querySelectorAll('.ss-item-header').forEach(el => {
    el.style.display = q ? 'none' : ''; // Hide headers when searching
  });
  list.style.display = visible ? 'block' : 'none';
}

function ssOpen(e, uid) {
  document.querySelectorAll('.ss-list').forEach(l => { if (l.id !== 'sslist-' + uid) l.style.display = 'none'; });
  ssFilter(uid);
  const list = document.getElementById('sslist-' + uid);
  if (list) list.style.display = 'block';
  e.stopPropagation();
}

function ssPick(e, uid, code, cbName) {
  e.preventDefault();
  let label = code;
  const items = document.querySelectorAll('#sslist-' + uid + ' .ss-item');
  items.forEach(el => {
    if (el.dataset.code === code) {
      const clone = el.cloneNode(true);
      const codeSpan = clone.querySelector('.ss-item-code');
      if (codeSpan) codeSpan.remove();
      const extraSpan = clone.querySelector('span');
      if (extraSpan) extraSpan.remove();
      
      label = clone.textContent.trim();
    }
  });
  const inp = document.getElementById('ssinput-' + uid);
  const val = document.getElementById('ssval-' + uid);
  if (inp) inp.value = label;
  if (val) val.value = code;
  const list = document.getElementById('sslist-' + uid);
  if (list) list.style.display = 'none';
  if (cbName && typeof window[cbName] === 'function') window[cbName](code);
}

// (ออม 26/12) ช่อง "โปรที่ขาย" ของรายการขาย: พิมพ์ชื่อเองได้ (เคสพิเศษ เช่น ยกเลิกโปรเดิมแล้วรวมสองโปร)
// เดิมพิมพ์แล้วไม่ได้แตะเลือกจากรายการ ชื่อจะหาย บันทึกเป็นค่าว่าง · ตอนนี้เก็บข้อความที่พิมพ์ไว้เป็นชื่อ
document.addEventListener('input', function(e) {
  const el = e.target; if (!el || !el.id || el.id.indexOf('ssinput-salenp-') !== 0) return;
  const s = opdState.sales.find(x => x.id === el.id.slice('ssinput-salenp-'.length)); if (!s) return;
  s.newProgram = el.value.trim();
});
// (ออม 26/12 ด่วน) ช่อง "โปรแกรมที่ลูกค้าจองมา/โปรแกรมเดิม": พิมพ์ชื่อเองแล้วบันทึกได้เลย ไม่ต้องแตะเลือกจากรายการ
// ข้อความที่พิมพ์ = โหมด "ระบุใหม่เอง" · ถ้าแตะเลือกจากรายการทีหลัง ใช้ตัวที่เลือกแทนตามปกติ
document.addEventListener('input', function(e) {
  const el = e.target; if (!el || !el.id || el.id.indexOf('ssinput-saleold-') !== 0) return;
  const s = opdState.sales.find(x => x.id === el.id.slice('ssinput-saleold-'.length)); if (!s) return;
  const v = el.value.trim();
  if (v.indexOf('— ระบุใหม่เอง') === 0) return;
  s.oldProgramManual = !!v; s.oldProgram = v;
});

document.addEventListener('click', function(e) {
  if (!e.target.closest('.ss-wrap')) {
    document.querySelectorAll('.ss-list').forEach(l => l.style.display = 'none');
  }
});

// ── State ──────────────────────────────────────────────────
let opdState = {
  billId: null,
  isShared: false,
  sharedBillId: null,
  sharedBillServices: [],
  linkedDepositId: null,
  photos: [],
  services: [],
  sales: [],
  supplies: [],
};
let opdProgramsCache = [];
let opdProductsCache = [];

const COM_PCTS = [0, 0.5, 0.65, 0.75, 1, 1.3, 1.5, 2, 2.5, 3, 5];
// ตัวเลือก % และ % ขายสินค้า มาจากเมนูตั้งค่า (settings.js) — ถ้ายังไม่โหลดใช้ค่าเดิม
const opdComPcts = () => typeof commissionPctList === 'function' ? commissionPctList() : COM_PCTS;
const opdProductPct = () => typeof productCommissionPct === 'function' ? productCommissionPct() : 5;
// ออม 27/12/2569: % ขายสินค้า บอกท้ายตัวเลือกว่าใช้กับสินค้าอะไร (น้ำหอม NALA ไม่ส่งทางฟอร์มนี้)
const PRODUCT_PCT_HINT = { 5: 'ยา/ผลิตภัณฑ์ศัลยกรรม, น้ำหอม Promaya', 10: 'กันแดด Skinnara', 15: 'ครีมฝ้า / เซ็ตฝ้า Skinnara' };
const opdProductPcts = () => typeof productCommissionPcts === 'function' ? productCommissionPcts() : [5];
const PAY_TYPES = ['จ่ายเต็ม', 'มัดจำ', 'แบ่งชำระ', 'จ่ายเพิ่มจากมัดจำ'];
// (คุณออม 25/12) คอนเซาท์ปิดมัดจำทางแชท (มัดจำลงในฟอร์มจองนัดของ ERP แล้ว) ลูกค้ามาจ่ายส่วนที่เหลือ: 1% หรือ 1.5% ตามโปร ของยอดที่จ่ายวันนั้น · ลูกค้าไม่ได้มัดจำ = ครึ่งหนึ่ง · ไม่นับ KPI · Beauty Consult เท่านั้น
const PAY_CHAT_REST = 'จ่ายเพิ่ม (ปิดทางแชท)';
const PAY_CHAT_PCTS = [[1, '1% (หัตถการแพทย์)'], [1.5, '1.5% (เลเซอร์ / ทรีทเม้นท์)'], [0.5, '0.5% (หัตถการแพทย์ ไม่ได้มัดจำ)'], [0.75, '0.75% (เลเซอร์ / ทรีทเม้นท์ ไม่ได้มัดจำ)']];
const opdPayTypes = s => s.type === 'crosssell' && (s.payType === PAY_CHAT_REST || (currentUser && currentUser.position === 'Beauty Consult')) ? [...PAY_TYPES, PAY_CHAT_REST] : PAY_TYPES;
const INSTALLMENTS = [
  { value: '', label: '— เลือกงวด —' },
  { value: '1', label: 'งวดที่ 1' },
  { value: '2', label: 'งวดที่ 2' },
  { value: '3', label: 'งวดที่ 3' },
];

// ── เคสที่พ่วงกัน / ย้อนหลัง / ไม่มีของเบิก (คุณออม 22/12) ──────────
const opdEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// ราคาหลังอัพของรายการขาย (รายการเก่าบางแถวไม่มี new_price: ใช้ยอดจ่ายได้เฉพาะที่จ่ายเต็ม)
function opdChainPrice(s) {
  const price = Number(s.new_price) || 0;
  if (price) return price;
  return !s.pay_type || s.pay_type === 'จ่ายเต็ม' ? Number(s.amount_paid) || 0 : 0;
}
// รายการขายของเคสเดียวกัน เรียงตามเวลา + บอกว่าขั้นไหนมีคนอัพต่อไปแล้ว (used) จะได้ไม่คิดยอดซ้อนกัน
function opdBuildChain(sales) {
  const list = (sales || []).filter(s => ['upsell', 'crosssell'].includes(String(s.sale_type || '').toLowerCase()))
    .map(s => ({ id: s.id, code: s.new_program_code || '', name: s.new_program_name || '', price: opdChainPrice(s), at: s.created_at || '',
      oldCode: s.old_program_code || '', oldName: s.old_program_name || '', oldPrice: Number(s.old_price) || 0,
      type: String(s.sale_type || '').toLowerCase(), by: s.created_by_name || '-' }))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const taken = new Set();
  list.forEach((next, i) => {
    if (next.type !== 'upsell') return;
    for (let k = i - 1; k >= 0; k--) {
      const prev = list[k];
      const sameProgram = prev.code && next.oldCode ? prev.code === next.oldCode : !!prev.name && prev.name === next.oldName;
      if (!taken.has(prev.id) && prev.price > 0 && prev.price === next.oldPrice && sameProgram) { taken.add(prev.id); break; }
    }
  });
  return list.map(x => ({ ...x, used: taken.has(x.id) }));
}
const opdChainOpen = () => (opdState.sharedBillSales || []).filter(x => !x.used && x.name);
const opdIsChain = v => String(v || '').startsWith('chain:');
const opdChainItem = v => (opdState.sharedBillSales || []).find(x => 'chain:' + x.id === v);
// เคสนี้มีคนอัพไว้แล้ว แต่ไม่ได้เลือกต่อจากยอดนั้น → เตือน (ไม่ล็อก เพราะอาจอัพคนละโปรแกรม)
function opdChainWarnText(s) {
  if (s.type !== 'upsell' || opdIsChain(s.oldProgram) || !opdChainOpen().length) return '';
  return 'เคสนี้มีคนอัพไว้แล้ว ถ้าอัพต่อจากยอดนั้น ให้เลือกในหัวข้อ "อัพต่อจากเพื่อน"';
}
function opdSharedCaseHtml(bill) {
  const chain = opdState.sharedBillSales || [];
  return `เลือกเคสของ: ${opdEsc(bill.customerName)} (${opdEsc(bill.hn)}) วันที่ ${formatDate(bill.date)}`
    + (chain.length ? '<br><b>ลำดับที่อัพ/ขายไว้</b>' + chain.map((x, i) =>
      `<br>${i + 1}. ${opdEsc(x.by)}: ${x.type === 'upsell' ? `${formatCurrency(x.oldPrice)} เป็น ` : 'ขายเพิ่ม '}${x.price ? formatCurrency(x.price) : 'ไม่มียอดเต็ม'} (${opdEsc(x.name || '-')})${x.used ? ' · มีคนอัพต่อแล้ว' : ''}`).join('') : '')
    + '<br>ใส่เฉพาะค่ามือ ของที่เบิก และรูป OPD ส่วนของตัวเอง';
}

// บันทึกย้อนหลัง: ต้องใส่สาเหตุ
function opdDaysLate(date, today) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(date || ''))) return 0;
  return Math.max(0, Math.round((Date.parse(today) - Date.parse(String(date).slice(0, 10))) / 86400000));
}
function opdEntryDate() {
  return opdState.isShared ? opdState.sharedBillDate || '' : document.getElementById('opd-date')?.value || '';
}
function opdSyncLate() {
  const box = document.getElementById('opd-late-wrap');
  if (!box) return;
  const days = opdState.editMode ? 0 : opdDaysLate(opdEntryDate(), todayISO());
  const host = opdState.isShared ? document.getElementById('shared-search-wrap') : document.getElementById('customer-body');
  if (opdState.isShared) host?.append(box); else host?.firstElementChild?.after(box);
  box.style.display = days ? '' : 'none';
  document.getElementById('opd-late-days').textContent = days;
}

// ของที่เบิกของแต่ละบริการที่มีค่ามือ: ต้องมีรายการ หรือติ๊กว่าไม่มีของเบิก
const opdHasSupply = code => opdState.supplies.some(s => s.productCode && s.programCode === code);
function opdServicesMissingSupply() {
  return opdState.services.filter(s => s.programCode && Number(s.commission) > 0 && !s.noSupply && !opdHasSupply(s.programCode));
}
function opdNoSupplyCodes() {
  return [...new Set(opdState.services.filter(s => s.programCode && s.noSupply && !opdHasSupply(s.programCode)).map(s => s.programCode))];
}
function opdSetNoSupply(code, on) {
  opdState.services.forEach(s => { if (s.programCode === code) s.noSupply = !!on; });
  if (on) opdState.supplies = opdState.supplies.filter(s => s.programCode !== code || s.productCode);
  opdRenderSupplies();
}

// ── Main Render ────────────────────────────────────────────
async function renderOPD(container) {
  if (window._editingOpdState) {
    opdState = window._editingOpdState;
    window._editingOpdState = null;
  } else {
    opdState = { billId: null, isShared: false, sharedBillId: null, sharedBillServices: [], linkedDepositId: null, photos: [], services: [], sales: [], supplies: [] };
  }

  container.innerHTML = `<div style="padding:24px;text-align:center;color:var(--gray-400);">กำลังโหลดข้อมูล...</div>`;
  [opdProgramsCache, opdProductsCache] = await Promise.all([
    DB.getProgramsSupabase(currentBranch),
    DB.getProductsSupabase()
  ]);

  container.innerHTML = `
  <div class="opd-form" id="opd-form">
    <!-- Bill Mode -->
    <div class="glass-card" style="padding:16px 20px;margin-bottom:0;">
      <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.9rem;font-weight:600;">
          <input type="radio" name="bill-mode" value="new" checked onchange="opdSetMode('new')" style="accent-color:var(--burgundy-600);width:16px;height:16px;" />
          <span>สร้างบิลใหม่</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.9rem;font-weight:600;">
          <input type="radio" name="bill-mode" value="shared" onchange="opdSetMode('shared')" style="accent-color:var(--burgundy-600);width:16px;height:16px;" />
          <span>พ่วง OPD ลูกค้าคนเดิม</span>
        </label>
      </div>

      <!-- Shared Bill Search -->
      <div id="shared-search-wrap" style="display:none;margin-top:14px;">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">ค้นหาบิลที่เปิดอยู่ (HN หรือชื่อลูกค้า)</label>
          <input id="shared-search" class="form-input" placeholder="HN0001 หรือ ชื่อ..." oninput="opdSearchSharedBills(this.value)" />
        </div>
        <div id="shared-results" style="margin-top:8px;"></div>
        <div id="shared-info" style="display:none;margin-top:8px;" class="alert-box alert-info">
          <i data-lucide="info"></i>
          <span id="shared-info-text"></span>
          <button class="btn btn-ghost btn-sm" style="margin-left:auto;white-space:nowrap;" onclick="opdCancelSharedBill()">
            <i data-lucide="x"></i> ยกเลิกการเลือก
          </button>
        </div>
      </div>
    </div>

    <!-- Customer & Date -->
    <div class="opd-section" id="customer-section">
      <div class="opd-section-head" onclick="opdToggleSection('customer-body')">
        <h3><i data-lucide="user-plus"></i>ข้อมูลลูกค้า</h3>
        <i data-lucide="chevron-down"></i>
      </div>
      <div class="opd-section-body" id="customer-body">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">วันที่รับบริการ <span class="required">*</span></label>
            <input id="opd-date" type="date" class="form-input" value="${todayISO()}" max="${todayISO()}" oninput="opdSyncLate()" onchange="opdSyncLate();opdPickRefresh()" />
          </div>
          <div class="form-group">
            <label class="form-label">สาขา</label>
            <input id="opd-branch" class="form-input" value="${currentBranch}" readonly />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">HN <span class="required">*</span></label>
            <input id="opd-hn" class="form-input" placeholder="HN หรือแค่เลข เช่น 755" oninput="opdCheckHn(this.value)" onchange="opdPickRefresh()" />
            <div id="opd-hn-hint" style="font-size:.78rem;margin-top:4px;min-height:1em;"></div>
          </div>
          <div class="form-group">
            <label class="form-label">ชื่อลูกค้า <span class="required">*</span></label>
            <input id="opd-customer" class="form-input" placeholder="ชื่อ-นามสกุล" onchange="opdPickRefresh()" />
          </div>
        </div>
        <div class="form-group opd-deposit-link">
          <label class="form-label">เชื่อมยอดมัดจำเดิม (ถ้ามี)</label>
          <input id="opd-deposit-search" class="form-input" placeholder="ค้นหาด้วยชื่อลูกค้า เบอร์โทร HN หรือเลขมัดจำ" oninput="opdSearchDeposits(this.value)" onfocus="if(!this.value.trim())opdAutoDeposits()" />
          <div id="opd-deposit-results" style="margin-top:8px;"></div>
          <div id="opd-deposit-info" class="alert-box alert-success" style="display:none;margin-top:8px;"></div>
        </div>
        <div class="form-group opd-source">
          <label class="form-label">ลูกค้ามาจาก <span class="required">*</span></label>
          <select id="opd-source" class="form-select" onchange="opdSourceChanged()">${opdSourceOptions('')}</select>
        </div>
      </div>
    </div>

    <div id="opd-late-wrap" class="opd-late" style="display:none;">
      <label class="form-label" for="opd-late-reason">⚠ ส่งย้อนหลัง <span id="opd-late-days">0</span> วัน ระบุเหตุผล <span class="required">*</span></label>
      <input id="opd-late-reason" class="form-input" maxlength="300" placeholder="เช่น ลืมบันทึก / อินเทอร์เน็ตใช้ไม่ได้" />
      <div class="opd-late-note">กติกาคือส่งภายในวันที่ทำ ส่งย้อนหลังได้ แต่ข้อความในกลุ่มจะขึ้นว่า "ส่งย้อนหลัง" พร้อมเหตุผล และแจ้งคุณออม</div>
    </div>

    <!-- Section 1: Services (ค่ามือ) -->
    <div class="opd-section" id="services-section">
      <div class="opd-section-head" onclick="opdToggleSection('services-body')">
        <h3><i data-lucide="sparkles"></i>ค่ามือ (รายการบริการที่ทำ)</h3>
        <span class="opd-section-count" id="services-count">0</span>
        <i data-lucide="chevron-down"></i>
      </div>
      <div class="opd-section-body" id="services-body">
        <div id="services-list"></div>
        <button class="btn btn-primary btn-sm" onclick="opdAddService()">
          <i data-lucide="plus"></i> เพิ่มรายการบริการ
        </button>
      </div>
    </div>

    <!-- Section 3: Supplies -->
    <div class="opd-section" id="supplies-section">
      <div class="opd-section-head" onclick="opdToggleSection('supplies-body')">
        <h3><i data-lucide="pill"></i>เบิกยา/วัสดุ/อุปกรณ์ <span id="supply-required-badge" style="display:none;background:var(--red-500);color:white;font-size:0.68rem;padding:2px 7px;border-radius:999px;margin-left:6px;font-weight:700;">จำเป็น</span></h3>
        <span class="opd-section-count" id="supplies-count">0</span>
        <i data-lucide="chevron-down"></i>
      </div>
      <div class="opd-section-body" id="supplies-body">
        <p class="opd-hint">เพิ่มของที่เบิกใต้โปรแกรมที่ทำ</p>
        <div id="supplies-list"></div>
      </div>
    </div>

    <!-- Section 2: Sales/Commission -->
    <div class="opd-section" id="sales-section">
      <div class="opd-section-head" onclick="opdToggleSection('sales-body')">
        <h3><i data-lucide="trending-up"></i>ค่าคอมมิชชั่น (ขาย/อัพเซลส์)</h3>
        <span class="opd-section-count" id="sales-count">0</span>
        <i data-lucide="chevron-down"></i>
      </div>
      <div class="opd-section-body" id="sales-body">
        <div id="sales-list"></div>
        <div id="sale-type-picker" style="display:none;">
          <p style="font-size:0.8rem;font-weight:600;color:var(--gray-600);margin-bottom:8px;">เลือกประเภทรายการ:</p>
          <div class="sale-type-selector">
            <button class="sale-type-btn upsell" onclick="opdAddSale('upsell')">
              <i data-lucide="arrow-up-right"></i>อัพเซลส์
            </button>
            <button class="sale-type-btn crosssell" onclick="opdAddSale('crosssell')">
              <i data-lucide="shuffle"></i>ขายเพิ่ม
            </button>
            <button class="sale-type-btn product" onclick="opdAddSale('product')">
              <i data-lucide="package"></i>ขายสินค้า
            </button>
          </div>
          <button class="btn btn-ghost btn-sm" style="margin-top:8px;" onclick="opdHideTypePicker()">ยกเลิก</button>
        </div>
        <div id="sale-add-btn-wrap">
          <button class="btn btn-primary btn-sm" onclick="opdShowTypePicker()">
            <i data-lucide="plus"></i> เพิ่มรายการขาย
          </button>
        </div>
      </div>
    </div>

    <!-- Section 4: Photos -->
    <div class="opd-section" id="photos-section">
      <div class="opd-section-head" onclick="opdToggleSection('photos-body')">
        <h3 style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; white-space:nowrap;"><i data-lucide="camera"></i>ภาพ OPD <span style="color:var(--red-500);font-size:0.75rem;font-weight:400;">(บังคับแนบอย่างน้อย 1 รูป)</span></h3>
        <span class="opd-section-count" id="photos-count">0</span>
        <i data-lucide="chevron-down"></i>
      </div>
      <div class="opd-section-body" id="photos-body">
        <div class="photo-upload-area" id="photo-upload-area" onclick="document.getElementById('photo-input').click()">
          <i data-lucide="upload-cloud"></i>
          <p>คลิกเพื่ออัปโหลดรูป OPD<br><span style="font-size:0.75rem;">รองรับ JPG, PNG — บนมือถือเปิดกล้องถ่ายได้เลย</span></p>
        </div>
        <input id="photo-input" type="file" multiple accept="image/*" capture="environment" style="display:none;" onchange="opdHandlePhotos(event)" />
        <div class="photo-thumbnails" id="photo-thumbs"></div>
      </div>
    </div>

    <!-- Submit -->
    <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;padding-bottom:20px;">
      <button class="btn btn-ghost" onclick="opdReset()"><i data-lucide="rotate-ccw"></i> ล้างฟอร์ม</button>
      <button class="btn btn-primary" onclick="opdSubmit()" id="opd-submit-btn">
        <i data-lucide="save"></i> บันทึก OPD
      </button>
    </div>
  </div>`;
  lucide.createIcons();
}

// ── Mode & Shared Bill ─────────────────────────────────────
function opdSetMode(mode) {
  const sw = document.getElementById('shared-search-wrap');
  const cs = document.getElementById('customer-section');
  if (mode === 'shared') {
    sw.style.display = 'block';
    cs.style.display = 'none';
    opdState.isShared = true;
  } else {
    sw.style.display = 'none';
    cs.style.display = 'block';
    opdState.isShared = false;
    opdState.sharedBillId = null;
    opdClearSharedParts();
    document.getElementById('shared-info').style.display = 'none';
    opdRenderSales(); // refresh dropdowns
    opdRenderSupplies();
  }
  opdSyncLate();
}
// เปลี่ยน/ยกเลิกเคสที่พ่วง → ล้างสิ่งที่อ้างถึงเคสเดิม ไม่ให้ราคาเดิมค้างไปเคสใหม่
function opdClearSharedParts() {
  opdState.sharedBillServices = [];
  opdState.sharedBillSales = [];
  opdState.sharedBillSupplies = [];
  opdState.sharedBillDate = '';
  opdState.sales.forEach(s => {
    if (!opdIsChain(s.oldProgram) && !String(s.oldProgram || '').startsWith('shared:')) return;
    s.oldProgram = ''; s.oldPrice = 0;
    if (!s.commissionBaseManual) opdCalcSale(s);
  });
}

let opdSharedSearchTimer = null;
function opdSearchSharedBills(q) {
  const res = document.getElementById('shared-results');
  if (!q.trim()) { res.innerHTML = ''; return; }
  clearTimeout(opdSharedSearchTimer);
  res.innerHTML = '<p style="font-size:0.82rem;color:var(--gray-400);padding:8px 0;">กำลังค้นหา...</p>';
  opdSharedSearchTimer = setTimeout(() => opdRunSharedSearch(q), 250);
}

async function opdRunSharedSearch(q) {
  const res = document.getElementById('shared-results');
  const bills = await DB.searchOpenOpdBillsSupabase(q, currentBranch);
  if (!bills.length) {
    res.innerHTML = '<p style="font-size:0.82rem;color:var(--gray-400);padding:8px 0;">ไม่พบบิลที่เปิดอยู่</p>';
    return;
  }
  res.innerHTML = bills.slice(0, 5).map(b => `
    <div class="count-row" style="cursor:pointer;" onclick="opdSelectSharedBill('${b.id}')">
      <div class="count-row-info">
        <div class="count-row-code">${b.hn || '-'} | ${formatDate(b.date)} | ${b.branch}</div>
        <div class="count-row-name">${b.customerName}</div>
      </div>
      <span class="badge badge-pending">เปิดอยู่</span>
    </div>`).join('');
}

async function opdSelectSharedBill(billId) {
  const detail = await DB.getBillDetailSupabase(billId);
  const raw = detail?.bill;
  const bill = raw ? { id: raw.id, hn: raw.hn, customerName: raw.customer_name, date: raw.bill_date, branch: raw.branch_name } : null;
  if (!bill) return;
  opdClearSharedParts();
  opdState.sharedBillId = billId;
  opdState.sharedBillDate = String(bill.date || '').slice(0, 10);
  opdState.sharedBillSales = opdBuildChain(detail.sales);
  opdState.sharedBillSupplies = (detail.supplies || []).map(x => ({ programCode: x.program_code || '', name: x.product_name, qty: Number(x.qty) || 0, unit: x.unit || '', by: x.created_by_name || '-' }));

  // Load services from shared bill
  opdState.sharedBillServices = (detail.services || []).map(sv => ({ programCode: sv.program_code, programName: sv.program_name, price: sv.price }));

  document.getElementById('shared-results').innerHTML = '';
  document.getElementById('shared-search').value = `${bill.hn} — ${bill.customerName}`;
  const info = document.getElementById('shared-info');
  info.style.display = 'flex';
  document.getElementById('shared-info-text').innerHTML = opdSharedCaseHtml(bill);

  opdRenderSales(); // Refresh sales to update upsell dropdowns
  opdRenderSupplies();
  opdSyncLate();
}

function opdCancelSharedBill() {
  opdState.sharedBillId = null;
  opdClearSharedParts();
  document.getElementById('shared-search').value = '';
  document.getElementById('shared-results').innerHTML = '';
  document.getElementById('shared-info').style.display = 'none';
  opdRenderSales();
  opdRenderSupplies();
  opdSyncLate();
}

let opdDepositSearchTimer = null;
// มัดจำค้างของลูกค้า (คุณออม 18/10): ทุกสาขา ทั้งที่ยืนยันแล้วและ "รอบัญชียืนยัน" — เชื่อมได้ทั้งหมด
function opdRenderDeposits(rows, heading) {
  const res = document.getElementById('opd-deposit-results');
  if (!res) return;
  window._opdDepositResults = rows;
  if (!rows.length) { res.innerHTML = heading ? '' : '<p style="font-size:0.82rem;color:var(--gray-400);padding:8px 0;">ไม่พบยอดมัดจำที่ยังไม่ได้เชื่อม</p>'; return; }
  res.innerHTML = (heading ? `<div class="alert-box alert-warning" style="margin-bottom:6px;"><i data-lucide="wallet"></i><span>${heading}</span></div>` : '')
    + rows.map(d => `<div class="count-row" style="cursor:pointer;" onclick="opdSelectDeposit('${d.id}')"><div class="count-row-info"><div class="count-row-code">${d.deposit_no} | ${formatDate(d.deposit_date)} | ฿${formatCurrency(d.deposit_amount)}${d.branch_name && d.branch_name !== currentBranch ? ` | <span style="color:var(--purple-600,#7c3aed);">รับมัดจำที่สาขา${d.branch_name}</span>` : ''}</div><div class="count-row-name">${d.customer_name} — ${d.program_name || '-'}${d.hn ? ' · ' + d.hn : ''}</div></div>${d.payment_status === 'รอตรวจสอบ' ? '<span class="badge badge-pending">รอบัญชียืนยัน</span>' : '<span class="badge badge-approved">เงินเข้าแล้ว</span>'}</div>`).join('');
  lucide.createIcons();
}
function opdSearchDeposits(q) {
  const res = document.getElementById('opd-deposit-results');
  if (!res) return;
  clearTimeout(opdDepositSearchTimer);
  if (!q.trim()) { opdAutoDeposits(); return; }
  res.innerHTML = '<p style="font-size:0.82rem;color:var(--gray-400);padding:8px 0;">กำลังค้นหา...</p>';
  opdDepositSearchTimer = setTimeout(async () => {
    opdRenderDeposits(await DB.listCustomerDepositsSupabase({ query: q, branch: currentBranch }), '');
  }, 250);
}
// เลือก HN / กดช่องมัดจำ → หามัดจำของลูกค้าคนนี้ให้เอง
async function opdAutoDeposits() {
  if (opdState.linkedDepositId) return;
  const hn = document.getElementById('opd-hn')?.value.trim(), name = document.getElementById('opd-customer')?.value.trim();
  const search = document.getElementById('opd-deposit-search');
  if ((!hn && !name) || (search && search.value.trim())) return;
  const rows = await DB.listCustomerDepositsSupabase({ hn, name, branch: currentBranch });
  if (search && search.value.trim()) return;
  opdRenderDeposits(rows, rows.length ? `ลูกค้านี้มีมัดจำค้างอยู่ ${rows.length} รายการ — กดเพื่อเชื่อม` : '');
}

// ข้อ 31: ทุกบิลมีป้าย "ลูกค้ามาจาก" — เชื่อมมัดจำแล้วตั้งให้เองตามคนรับมัดจำ (แอดมินออนไลน์ / หน้าร้าน) แก้ได้
// (คุณออม 27/12) ลูกค้าที่หน้าร้านแนะนำไว้แล้วมัดจำ กลับมาจ่ายเพิ่ม
const SRC_STORE_REST = 'จ่ายเพิ่ม - แนะนำไว้ (หน้าร้าน)';
const OPD_SOURCES = ['Walk in', 'ปิดจากแอดมิน', 'แนะนำไว้ (หน้าร้าน)', SRC_STORE_REST, PAY_CHAT_REST, 'โทรเข้าเบอร์บริษัท', 'โทร CRM', 'ลูกค้าเดิมมาใช้คอร์ส'];
function opdSourceOptions(selected) {
  const list = OPD_SOURCES.includes(selected) || !selected ? OPD_SOURCES : [selected, ...OPD_SOURCES];
  return `<option value="" ${selected ? '' : 'selected'}>เลือก</option>` + list.map(v => `<option value="${v.replace(/"/g, '&quot;')}" ${v === selected ? 'selected' : ''}>${v.replace(/</g, '&lt;')}</option>`).join('');
}
function opdSetSource(value) {
  const sel = document.getElementById('opd-source');
  if (sel) { sel.innerHTML = opdSourceOptions(value); sel.value = value || ''; }
  opdSourceChanged();
}

// ── ใบมัดจำ/นัดของลูกค้าใน ERP ให้กดเลือกบนการ์ดรายการขาย (คุณออม 27/12) ──────────
// ช่องทางที่บอกว่าลูกค้ามีมัดจำ/จองไว้ก่อน → ระบบหาใบมัดจำที่ยังไม่ใช้ + นัดแอดมินของวันนั้นมาให้เลือก
// เลือกแล้วเติมชื่อโปร + ยอดมัดจำให้ · พิมพ์เอง/แก้เองได้เสมอ ไม่กั้นการบันทึก
const OPD_PICK_SOURCES = [SRC_STORE_REST, PAY_CHAT_REST, 'ปิดจากแอดมิน', 'โทร CRM'];
const opdPickSource = v => OPD_PICK_SOURCES.find(x => String(v || '').startsWith(x)) || '';
let opdPickState = { key: '', rows: null };
function opdPickContext() {
  if (opdState.editMode || opdState.isShared) return null;
  const val = id => String((document.getElementById(id) || {}).value || '').trim();
  const hn = val('opd-hn'), name = val('opd-customer'), date = val('opd-date'), src = opdPickSource(val('opd-source'));
  if (!src || !hn || !name) return null;
  return { hn, name, date, src, key: [hn, name, date, currentBranch].join('|') };
}
// ลูกค้า/วันที่เปลี่ยน: ใบที่เลือกไว้เป็นของลูกค้าคนก่อน → เอาออกพร้อมชื่อโปร/ยอดที่เติมให้ (ที่พิมพ์ทับเองแล้วไม่แตะ)
function opdPickDrop() {
  (opdState.sales || []).forEach(s => { if (opdSalePick(s)) { s.oldProgram = ''; s.oldProgramManual = false; if (s.type !== 'upsell') s.oldPrice = 0; } if (s.pick) s.pick = null; });
}
// หาใบมัดจำ/นัดของลูกค้า (เมื่อ HN + ชื่อ + ช่องทางครบ) · หาไม่ได้/ระบบล่ม = ไม่แสดงอะไร ใช้งานได้ตามเดิม
async function opdPickRefresh() {
  const c = opdPickContext();
  if (!c) { if (opdPickState.key) opdPickDrop(); opdPickState = { key: '', rows: null }; if (opdState.sales.length) opdRenderSales(); return; }
  if (opdPickState.key === c.key) { if (opdPickState.rows && opdState.sales.length) opdRenderSales(); return; }
  opdPickDrop();
  opdPickState = { key: c.key, rows: null };
  let rows = null;
  try { const r = await DB.depositPickSupabase(c.hn, c.name, c.date, currentBranch); rows = (r && r.rows) || []; }
  catch (e) { console.error('deposit pick', e); }
  if (opdPickState.key !== c.key) return; // ระหว่างรอ พนักงานเปลี่ยนลูกค้าไปแล้ว
  opdPickState.rows = rows;
  if (opdState.sales.length) opdRenderSales();
}
// "ลูกค้ามาจาก" เปลี่ยน: ตั้งรูปแบบการชำระของรายการขายแรกตามช่องทาง (ถ้ายังไม่ได้กรอกอะไร) แล้วหาใบมัดจำ
// (คุณออม 27/12) ช่องทาง "แนะนำไว้ (หน้าร้าน)" ทั้งสองแบบ และ "ปิดจากแอดมิน" = มีโปรที่แนะนำ/จองไว้แล้ว → ช่องโปรที่จองมาเลือก Walk-in ไม่ได้
function opdNeedsBooked(src) {
  return /แนะนำไว้|ปิดจากแอดมิน/.test(String(src === undefined ? ((document.getElementById('opd-source') || {}).value || '') : src));
}
// (คุณออม 27/12) ลูกค้ามาจ่ายงวด/จ่ายเพิ่มของโปรเดิม ไม่ได้ซื้อใหม่: ใส่โปรช่องเดียว (โปรที่จองมา) ช่อง "โปรแกรมใหม่ที่ขาย" เว้นว่างได้
// อัพเซลส์แบบแบ่งชำระไม่เข้าเงื่อนไข เพราะสูตรหักราคาโปรเดิมออก
function opdCanSkipNew(s) {
  return s.payType === 'จ่ายเพิ่มจากมัดจำ' ? s.type !== 'product' : s.type === 'crosssell' && (s.payType === 'แบ่งชำระ' || s.payType === PAY_CHAT_REST);
}
const opdRestOnly = s => opdCanSkipNew(s) && !s.newProgram && !!(String(s.oldProgram || '').trim() || Number(s.amountPaid));
const opdSaleFilled = s => !!(s.newProgram || Number(s.newPrice) || opdRestOnly(s));
function opdSourceChanged() {
  if (!opdState.editMode && opdState.sales.length) {
    if (opdNeedsBooked()) opdState.sales.forEach(x => { if (x.oldProgram === 'walkin') { x.oldProgram = ''; x.oldPrice = 0; opdCalcSale(x); } });
    opdRenderSales();
  }
  const s = opdState.sales[0];
  if (s && !opdState.editMode && !s.payTouched && !s.newProgram && !Number(s.newPrice) && !Number(s.amountPaid)) {
    const pt = opdDefaultPayType(s.type);
    if (pt !== s.payType) { s.payType = pt; if (pt === PAY_CHAT_REST && !PAY_CHAT_PCTS.some(x => x[0] === Number(s.commissionPct))) s.commissionPct = 1; opdCalcSale(s); opdRenderSales(); }
  }
  opdPickRefresh();
}
// รูปแบบการชำระตั้งต้นตามช่องทาง (เปลี่ยนได้): ช่องทาง "จ่ายเพิ่ม…" = จ่ายเพิ่มจากมัดจำ
// Beauty Consult ที่ปิดทางแชท ใช้รูปแบบ "จ่ายเพิ่ม (ปิดทางแชท)" ของตัวเองตามกติกา 25/12
function opdDefaultPayType(type) {
  const src = String((document.getElementById('opd-source') || {}).value || '');
  if (opdState.isShared || type !== 'crosssell') return 'จ่ายเต็ม'; // อัพเซลส์คงจ่ายเต็ม (สูตร = ยอดชำระ − ราคาโปรเดิม) ไม่เปลี่ยนเองตามช่องทาง
  if (src.startsWith(PAY_CHAT_REST)) return type === 'crosssell' && currentUser && currentUser.position === 'Beauty Consult' ? PAY_CHAT_REST : 'จ่ายเพิ่มจากมัดจำ';
  if (src.startsWith(SRC_STORE_REST)) return 'จ่ายเพิ่มจากมัดจำ';
  return 'จ่ายเต็ม';
}
const opdPickDm = d => { const t = String(d || '').slice(0, 10); return t.length === 10 ? t.slice(8, 10) + '/' + t.slice(5, 7) : ''; };
function opdPickWho(r) {
  const g = r.group === 'admin' ? 'แอดมิน' : r.group === 'crm' ? 'CRM' : r.group === 'store' ? (r.channel === 'store' ? 'หน้าร้านแนะนำไว้' : r.channel === 'online' ? 'หน้าร้านทางแชท' : 'หน้าร้าน') : '';
  return [g, r.closer].filter(Boolean).join(' ');
}
// ข้อความ 1 บรรทัดของแต่ละใบ
function opdPickRowText(r) {
  const amt = formatCurrency(Number(r.amount) || 0);
  if (r.kind === 'consult') return 'จองปรึกษา (ยังไม่เลือกโปร) · มัดจำตามกติกา ' + amt;
  if (r.kind === 'nodep') return opdPickStoredText(r) + ' · มัดจำตามกติกา ' + amt;
  return [opdPickStoredText(r), 'มัดจำไว้ ' + amt, r.received ? 'รับ ' + opdPickDm(r.received) : '', opdPickWho(r), r.appt ? 'นัด ' + opdPickDm(r.appt) : ''].filter(Boolean).join(' · ');
}
// ข้อความที่เก็บในช่อง "โปรแกรมที่ลูกค้าจองมา" ของบิล
function opdPickStoredText(r) {
  if (r.kind === 'consult') return 'จองปรึกษา (ยังไม่เลือกโปร)';
  // ช่องโปรในใบมัดจำของ ERP มักพ่วงรายการของแถมต่อท้าย → เก็บเฉพาะชื่อโปร (ถ้าตัดแล้วไม่เหลืออะไร ใช้ข้อความเดิม)
  const full = String(r.program || '').trim();
  const prog = full.replace(/\s*(ราคา\s*)?ของแถม.*$/, '').trim() || full || 'ไม่ระบุโปร';
  if (r.kind === 'nodep') return 'นัด' + (r.group === 'crm' ? ' CRM' : r.group === 'store' ? 'หน้าร้าน' : 'แอดมิน') + ' (ไม่สะดวกโอนจอง) - ' + prog;
  return 'มัดจำ - ' + prog;
}
// ใบที่รายการขายนี้เลือกไว้ และยังไม่ได้พิมพ์ชื่อทับเอง (พิมพ์ทับ = ไม่ถือว่าเลือกใบนั้นแล้ว)
function opdSalePick(s) {
  return s && s.pick && s.oldProgramManual && s.oldProgram === s.pick.text ? s.pick : null;
}
function opdPickBlockHtml(s) {
  if (s.type === 'product') return '';
  const c = opdPickContext();
  if (!c || opdPickState.key !== c.key || !Array.isArray(opdPickState.rows)) return '';
  if (!opdPickState.rows.length) return '<div class="opd-pick-none">ไม่พบใบมัดจำ/นัดของลูกค้าคนนี้ใน ERP — พิมพ์เองได้</div>';
  const cur = opdSalePick(s);
  return '<div class="opd-pick"><div class="opd-pick-head">ใบมัดจำ/นัดของลูกค้าใน ERP — แตะเพื่อเลือก</div>'
    + opdPickState.rows.map((r, i) => `<button type="button" class="opd-pick-row${cur && cur.id === r.id ? ' on' : ''}" onclick="opdPickRow('${s.id}',${i})">${opdEsc(opdPickRowText(r))}</button>`).join('') + '</div>';
}
// กดเลือกใบ → เติมชื่อโปร + ยอด (กดใบเดิมซ้ำ = เอาออก) · แก้ต่อด้วยมือได้ทุกช่อง
// ขายเพิ่ม: ช่องยอดเป็น "มัดจำไว้" = ยอดมัดจำ (ไม่อยู่ในสูตรค่าคอม) · อัพเซลส์: ช่องยอดยังเป็นราคาเต็มของโปรเดิม (สูตร = ยอดชำระ − ราคาโปรเดิม) จึงเติมราคาเต็มจากใบมัดจำ ไม่เติมยอดมัดจำ
function opdPickRow(id, i) {
  const s = opdState.sales.find(x => x.id === id), r = (opdPickState.rows || [])[i];
  if (!s || !r) return;
  const cur = opdSalePick(s);
  if (cur && cur.id === r.id) { s.pick = null; s.oldProgram = ''; s.oldProgramManual = false; if (s.type !== 'upsell') s.oldPrice = 0; }
  else {
    const text = opdPickStoredText(r);
    s.oldProgramManual = true; s.oldProgram = text;
    s.pick = { id: r.id, kind: r.kind, group: r.group || '', channel: r.channel || '', text, label: opdPickRowText(r), amount: Number(r.amount) || 0 };
    if (s.type !== 'upsell') s.oldPrice = Number(r.amount) || 0; // อัพเซลส์: ราคาโปรเดิมอยู่ในสูตรค่าคอม ให้พนักงานใส่เอง ไม่เติมจาก ERP
  }
  if (!s.commissionBaseManual) opdCalcSale(s);
  opdRenderSales();
}
// ช่องทางที่ควรเป็นของใบที่เลือก ('' = บอกไม่ได้ ไม่เตือน)
function opdPickExpectedSource(p) {
  if (p.kind === 'consult' || p.group === 'admin') return 'ปิดจากแอดมิน';
  if (p.group === 'crm') return 'โทร CRM';
  if (p.group === 'store') return p.kind !== 'deposit' || p.channel === 'online' ? PAY_CHAT_REST : p.channel === 'store' ? SRC_STORE_REST : '';
  return '';
}
// รายการขายที่เลือกใบมัดจำ/นัดไว้ แต่ "ลูกค้ามาจาก" ไม่ตรงกับคนปิดของใบนั้น
function opdPickMismatches(sales, source) {
  return (sales || []).map(s => { const p = opdSalePick(s); return p ? { pick: p, expected: opdPickExpectedSource(p) } : null; })
    .filter(x => x && x.expected && !String(source || '').startsWith(x.expected));
}
function opdSourceFromDeposit(d) {
  return (d.created_by_role === 'OnlineSales' ? 'ปิดจากแอดมิน' : PAY_CHAT_REST) + (d.channel ? ' · ' + d.channel : '');
}

function opdSelectDeposit(depositId) {
  const d = (window._opdDepositResults || []).find(x => x.id === depositId);
  if (!d) return;
  opdState.linkedDepositId = d.id;
  opdSetSource(opdSourceFromDeposit(d));
  const hnEl = document.getElementById('opd-hn'), nameEl = document.getElementById('opd-customer');
  if (!hnEl.value.trim() && d.hn) hnEl.value = d.hn;
  if (!nameEl.value.trim()) nameEl.value = d.customer_name;
  document.getElementById('opd-deposit-search').value = `${d.deposit_no} — ${d.customer_name}`;
  document.getElementById('opd-deposit-results').innerHTML = '';
  const info = document.getElementById('opd-deposit-info');
  info.style.display = 'flex';
  const pending = d.payment_status === 'รอตรวจสอบ';
  info.className = 'alert-box ' + (pending ? 'alert-warning' : 'alert-success');
  info.innerHTML = `<i data-lucide="${pending ? 'clock' : 'check-circle'}"></i><span>เชื่อมยอดมัดจำ ฿${formatCurrency(d.deposit_amount)}${d.branch_name && d.branch_name !== currentBranch ? ' (รับที่สาขา' + d.branch_name + ')' : ''} แล้ว${pending ? ' — <b>รอบัญชียืนยันเงินเข้า</b>' : ''} — ค่าคอมยอดนี้ได้รับสิทธิ์ไปแล้ว กรุณาอย่ากรอกค่าคอมก้อนเดิมซ้ำใน OPD</span><button type="button" class="btn btn-ghost btn-sm" style="margin-left:auto;" onclick="opdClearDeposit()">ยกเลิก</button>`;
  lucide.createIcons();
}

function opdClearDeposit() {
  opdState.linkedDepositId = null;
  if (/^(จ่ายเพิ่ม \(ปิดทางแชท|ปิดจากแอดมิน)/.test(document.getElementById('opd-source')?.value || '')) opdSetSource('');
  if (document.getElementById('opd-deposit-search')) document.getElementById('opd-deposit-search').value = '';
  if (document.getElementById('opd-deposit-results')) document.getElementById('opd-deposit-results').innerHTML = '';
  if (document.getElementById('opd-deposit-info')) document.getElementById('opd-deposit-info').style.display = 'none';
}

function opdToggleSection(id) {
  const el = document.getElementById(id);
  if (el) el.classList.toggle('collapsed');
}

// ช่อง HN: ค้นรายชื่อลูกค้าจาก ERP (คุณออม 18/10) — โชว์ชื่อให้เห็นว่าตรงคน / เตือนถ้าไม่พบ (ยังบันทึกได้)
// ชื่อที่ระบบเติมให้จาก HN ก่อนหน้า — ถ้า HN เปลี่ยนและน้องยังไม่ได้แก้ชื่อเอง ให้ล้างชื่อเดิมออก (กันชื่อไม่ตรงกับ HN)
let _opdHnTimer = null;
let _opdHnAutoName = '';
function opdCheckHn(value) {
  clearTimeout(_opdHnTimer);
  const hint = document.getElementById('opd-hn-hint');
  if (!hint) return;
  const nameEl = document.getElementById('opd-customer');
  if (nameEl && _opdHnAutoName && nameEl.value === _opdHnAutoName) nameEl.value = '';
  _opdHnAutoName = '';
  const hn = String(value || '').trim();
  if (!hn) { hint.innerHTML = ''; return; }
  hint.innerHTML = '<span style="color:var(--gray-400);">กำลังค้น HN ใน ERP...</span>';
  _opdHnTimer = setTimeout(async () => {
    let r;
    try { r = await DB.lookupErpCustomerSupabase(hn); } catch (e) { hint.innerHTML = ''; return; }
    if (document.getElementById('opd-hn')?.value.trim() !== hn) return;
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    if (!r || !r.loaded) { hint.innerHTML = ''; return; }
    const m = r.matches || [];
    if (!m.length) {
      hint.innerHTML = '<span style="color:var(--orange-600,#c2410c);">⚠️ ไม่พบ HN นี้ใน ERP — ตรวจว่าพิมพ์ตรงกับ ERP (บันทึกต่อได้)</span>';
      return;
    }
    window._opdHnMatches = m;
    const label = x => '<b>' + esc(x.hn) + '</b> ' + esc(x.full_name || '-') + (x.nickname ? ' (' + esc(x.nickname) + ')' : '') + ' · ' + esc(x.branch || '') + (x.active === false ? ' <b style="color:var(--orange-600,#c2410c);">[' + esc(x.status || 'ระงับ') + ']</b>' : '');
    // คนเดียวในสาขาที่บันทึก → ใส่ HN ตัวจริงตาม ERP + ชื่อให้เลย (พิมพ์แค่เลขก็ได้ เช่น 755 → HN0755)
    const own = m.filter(x => x.branch === currentBranch && x.active !== false);
    if (own.length === 1) {
      opdApplyHn(own[0]);
      const others = m.filter(x => x !== own[0]);
      // รายชื่ออื่นขึ้นทีละบรรทัด กดง่ายในมือถือ (คุณออม 22/10)
      if (others.length) hint.innerHTML += '<div class="hn-others"><span>ไม่ใช่คนนี้? เลือก:</span>' + others.map(x => `<button type="button" class="hn-pick" onclick="opdPickHn(${m.indexOf(x)})">${label(x)}${x.branch === currentBranch ? '' : ' <small>(ลูกค้าสาขาอื่น)</small>'}</button>`).join('') + '</div>';
      return;
    }
    // หลายคน หรือเป็นลูกค้าสาขาอื่น (มาใช้บริการต่างสาขา) → ให้น้องกดเลือกให้ตรงคน
    hint.innerHTML = '<div style="color:var(--gray-700);margin-bottom:2px;">พบ ' + m.length + ' คน — กดเลือกให้ตรงกับลูกค้า:</div>'
      + m.map((x, i) => `<button type="button" class="hn-pick" onclick="opdPickHn(${i})">${label(x)}${x.branch === currentBranch ? '' : ' <small>(ลูกค้าสาขาอื่น)</small>'}</button>`).join('');
  }, 500);
}
// ใส่ HN ตัวจริงตาม ERP + ชื่อ ลงฟอร์ม (ชื่อที่น้องพิมพ์เองไม่ทับ เว้นแต่น้องกดเลือกเอง)
function opdApplyHn(x, chosen) {
  const hnEl = document.getElementById('opd-hn'), nameEl = document.getElementById('opd-customer'), hint = document.getElementById('opd-hn-hint');
  if (!hnEl || !x) return;
  hnEl.value = x.hn;
  if (nameEl && x.full_name && (chosen || !nameEl.value.trim() || nameEl.value === _opdHnAutoName)) { nameEl.value = x.full_name; _opdHnAutoName = x.full_name; }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  if (hint) hint.innerHTML = '<span style="color:var(--green-600,#16a34a);">✓ ERP: <b>' + esc(x.hn) + '</b> ' + esc(x.full_name || '-') + (x.nickname ? ' (' + esc(x.nickname) + ')' : '') + ' · ' + esc(x.branch || '')
    + (x.branch !== currentBranch ? ' <span style="color:var(--gray-500);">(ลูกค้าสาขาอื่น มาใช้บริการที่สาขานี้)</span>' : '')
    + (x.active === false ? ' <b style="color:var(--orange-600,#c2410c);">[' + esc(x.status || 'ระงับ') + ']</b>' : '') + '</span>';
  opdAutoDeposits();
  opdPickRefresh();
}
function opdPickHn(i) { opdApplyHn((window._opdHnMatches || [])[i], true); }

function opdShowTypePicker() {
  document.getElementById('sale-type-picker').style.display = 'block';
  document.getElementById('sale-add-btn-wrap').style.display = 'none';
}
function opdHideTypePicker() {
  document.getElementById('sale-type-picker').style.display = 'none';
  document.getElementById('sale-add-btn-wrap').style.display = 'block';
}

// ── Services ───────────────────────────────────────────────
function opdAddService() {
  const id = 'svc_' + Date.now();
  opdState.services.push({ id, programCode: '', programName: '', price: 0, commission: 0 });
  opdRenderServices();
  opdCheckSupplyRequired();
}

function opdRenderServices() {
  const container = document.getElementById('services-list');
  if (!container) return;
  const programs = opdProgramsCache.map(p => ({ code: p.code, name: p.name, extra: '฿' + formatCurrency(p.price) }));
  
  opdScheduleSupplyRefresh();
  container.innerHTML = opdState.services.map((s) => {
    const uid = 'svcprog-' + s.id;
    window['ssSvcProg_' + s.id] = function(code) { opdSvcProgram(s.id, code); };
    return `
    <div class="service-row" id="svcrow-${s.id}" style="position:relative; padding-top:20px;">
      <button class="btn btn-ghost btn-icon btn-sm" style="position:absolute; top:4px; right:4px; color:var(--red-500); z-index:10;" onclick="opdRemoveService('${s.id}')" title="ลบรายการ">
        <i data-lucide="trash-2"></i>
      </button>
      <div style="padding-right:24px;">
        <label class="form-label">โปรแกรม/บริการ</label>
        ${buildSS(uid, programs, s.programCode, 'ssSvcProg_' + s.id, 'พิมพ์ค้นหาโปรแกรม...')}
      </div>
      <div>
        <label class="form-label">ราคา (฿)</label>
        <input type="number" class="form-input" id="svc-price-${s.id}" style="width:110px;"
          value="${s.price || ''}" placeholder="0"
          oninput="opdSvcPriceInput('${s.id}', this.value)" />
      </div>
      <div>
        <label class="form-label">ค่ามือ (฿)</label>
        <input type="number" class="form-input" id="svc-comm-${s.id}" style="width:110px;"
          value="${s.commission || ''}" placeholder="0"
          oninput="opdSvcCommInput('${s.id}', this.value)" />
      </div>
    </div>`;
  }).join('');
  document.getElementById('services-count').textContent = opdState.services.length;
  lucide.createIcons();
  opdCheckSupplyRequired();
}

function opdSvcPriceInput(id, val) {
  const s = opdState.services.find(x => x.id === id);
  if (s) s.price = parseFloat(val) || 0;
}
function opdSvcCommInput(id, val) {
  const s = opdState.services.find(x => x.id === id);
  if (s) s.commission = parseFloat(val) || 0;
  opdCheckSupplyRequired();
}
function opdSvcProgram(id, code) {
  const s = opdState.services.find(x => x.id === id);
  if (!s) return;
  const p = opdProgramsCache.find(x => x.code === code);
  s.programCode = code;
  s.programName = p ? p.name : '';
  s.price = p ? p.price : 0;
  const priceEl = document.getElementById('svc-price-' + id);
  if (priceEl) priceEl.value = s.price || '';
  opdRenderSales(); // update upsell dropdowns
}
function opdRemoveService(id) {
  opdState.services = opdState.services.filter(s => s.id !== id);
  opdRenderServices();
  opdRenderSales();
}

function opdCheckSupplyRequired() {
  const badge = document.getElementById('supply-required-badge');
  if (!badge) return;
  const hasCommission = opdState.services.some(s => (s.commission || 0) > 0);
  badge.style.display = hasCommission ? 'inline-block' : 'none';
}

// ── Sales ──────────────────────────────────────────────────
function opdAddSale(type) {
  const id = 'sale_' + Date.now();
  opdState.sales.push({
    id, type,
    oldProgram: '', oldProgramManual: false, oldPrice: 0,
    newProgram: '', newPrice: 0,
    payType: opdState.sales.length ? 'จ่ายเต็ม' : opdDefaultPayType(type), installmentNo: '',
    amountPaid: 0, commissionBase: 0, commissionBaseManual: false, commissionNote: '',
    commissionPct: 1, commissionAmt: 0
  });
  // เคสที่พ่วงมียอดอัพค้างอยู่ยอดเดียว → ตั้ง "อัพต่อจาก" ให้เลย (เปลี่ยนได้)
  const open = opdChainOpen();
  if (type === 'upsell' && open.length === 1) {
    const s = opdState.sales[opdState.sales.length - 1];
    s.oldProgram = 'chain:' + open[0].id; s.oldPrice = open[0].price;
  }
  opdHideTypePicker();
  opdRenderSales();
  opdPickRefresh();
}

function opdRenderSales() {
  const container = document.getElementById('sales-list');
  if (!container) return;
  opdScheduleSupplyRefresh();
  container.innerHTML = opdState.sales.map(s => opdBuildSaleCard(s)).join('');
  document.getElementById('sales-count').textContent = opdState.sales.length;
  lucide.createIcons();
}

function opdBuildSaleCard(s) {
  const isProduct = s.type === 'product';
  const isUpsell  = s.type === 'upsell';
  const labels    = { upsell:'อัพเซลส์', crosssell:'ขายเพิ่ม (Cross-sell)', product:'ขายสินค้า' };
  const badgeColor = { upsell:'hsl(270,55%,42%)', crosssell:'hsl(145,55%,35%)', product:'hsl(38,80%,40%)' };
  const programs  = opdProgramsCache.map(p => ({ code: p.code, name: p.name, extra: '฿' + formatCurrency(p.price) }));
  const needInstallment = (s.payType === 'แบ่งชำระ');
  const needAmount = (s.payType !== 'จ่ายเต็ม');

  // Build old-program options for upsell using buildSS array format
  const oldProgItems = [];
  if (!opdNeedsBooked() || s.oldProgram === 'walkin') oldProgItems.push({ code: 'walkin', name: '🚶 Walk-in (ไม่มีโปรฯเดิม)' });
  
  const chainOpen = opdChainOpen();
  if (isUpsell && chainOpen.length) {
    oldProgItems.push({ isHeader: true, name: '★ อัพต่อจากเพื่อน' });
    chainOpen.forEach(x => oldProgItems.push({ code: 'chain:' + x.id, name: opdEsc(`${x.name} ${x.price ? formatCurrency(x.price) : ''} (${x.by} อัพไว้)`) }));
  }

  const ownSvcs = opdState.services.filter(sv => sv.programCode);
  if (ownSvcs.length) {
    oldProgItems.push({ isHeader: true, name: '★ บริการของฉันวันนี้' });
    ownSvcs.forEach(sv => {
      oldProgItems.push({ code: 'svc:' + sv.programCode, name: sv.programName || sv.programCode, extra: '฿' + formatCurrency(sv.price) });
    });
  }
  
  if (opdState.sharedBillServices && opdState.sharedBillServices.length) {
    oldProgItems.push({ isHeader: true, name: '★ บริการจากบิลเพื่อน' });
    opdState.sharedBillServices.forEach(sv => {
      const key = 'shared:' + (sv.programCode || sv.id);
      oldProgItems.push({ code: key, name: sv.programName || sv.programCode || '-', extra: '฿' + formatCurrency(sv.price || 0) });
    });
  }
  
  oldProgItems.push({ isHeader: true, name: 'โปรแกรมทั้งหมด' });
  oldProgItems.push({ code: 'manual', name: '— ระบุใหม่เอง —' });
  opdProgramsCache.forEach(p => {
    oldProgItems.push({ code: p.code, name: p.name });
  });

  const oldProgUID = 'saleold-' + s.id;
  window['ssSaleOldProg_' + s.id] = function(code) { opdUpsellOldSelect(s.id, code); };

  const newProgUID = 'salenp-' + s.id;
  window['ssSaleNewProg_' + s.id] = function(code) { opdSaleNewProgram(s.id, code); };
  
  const currentOldValue = s.oldProgramManual ? 'manual' : s.oldProgram;

  return `
  <div class="sale-card ${s.type}" id="salecard-${s.id}" style="margin-bottom:14px;position:relative;padding-top:36px;border-radius:var(--radius-lg);border:1.5px solid var(--glass-border);background:var(--glass-bg);">
    <div style="position:absolute;top:0;left:0;background:${badgeColor[s.type]};color:white;font-size:0.7rem;font-weight:700;padding:4px 12px;border-radius:var(--radius-lg) 0 var(--radius-md) 0;letter-spacing:0.03em;">
      ${labels[s.type]}
    </div>
    <button class="btn btn-ghost btn-icon btn-sm" style="position:absolute;top:4px;right:6px;color:var(--red-500);" onclick="opdRemoveSale('${s.id}')">
      <i data-lucide="trash-2"></i>
    </button>

    <div style="padding:0 16px 16px;">
      ${true ? `
      ${opdPickBlockHtml(s)}
      <div class="form-row" style="margin-bottom:10px;">
        <div class="form-group">
          <label class="form-label">${isUpsell ? 'โปรแกรมเดิมที่ลูกค้ามี' : 'โปรแกรมที่ลูกค้าจองมา'} <span class="required">*</span></label>
          ${buildSS(oldProgUID, oldProgItems, currentOldValue, 'ssSaleOldProg_' + s.id, 'พิมพ์ค้นหาโปรแกรมเดิม...')}
        </div>
        <div class="form-group">
          <label class="form-label">${!isUpsell && opdSalePick(s) ? 'มัดจำไว้ (฿)' : (isUpsell ? 'ราคาโปรแกรมเดิม (฿)' : 'ราคาโปรที่จองมา (฿)') + ' <span style="font-weight:400;color:var(--gray-500);font-size:0.78em;">ราคาเต็มของโปร ไม่ใช่ยอดมัดจำ</span>'}</label>
          <input type="number" class="form-input" id="upsell-oldprice-${s.id}"
            value="${s.oldPrice||''}" placeholder="0" ${opdIsChain(s.oldProgram) && (opdChainItem(s.oldProgram) || {}).price ? 'readonly style="background:var(--gray-50);"' : ''}
            oninput="opdSaleNumInput('${s.id}','oldPrice',this.value)" />
        </div>
      </div>
      ${opdChainWarnText(s) ? `<div class="opd-chain-warn">${opdChainWarnText(s)}</div>` : ''}
      ${s.oldProgramManual ? `
      <div class="form-group" style="margin-bottom:10px;">
        <label class="form-label">ระบุชื่อโปรแกรมเดิม</label>
        <input type="text" class="form-input" id="upsell-oldmanual-${s.id}"
          value="${s.oldProgram||''}" placeholder="ชื่อโปรแกรมเดิม"
          oninput="opdSaleTextInput('${s.id}','oldProgram',this.value)" />
      </div>` : ''}
      ` : ''}

      <div class="form-row" style="margin-bottom:10px;">
        <div class="form-group">
          ${isProduct
            // ขายสินค้า: พิมพ์ชื่อเองไปก่อน จนกว่าจะตั้งหมวดสินค้าขายหน้าร้านใน ERP (คุณออม 18/10)
            ? `<label class="form-label">สินค้าที่ขาย <span class="required">*</span></label>
               <input type="text" class="form-input" value="${(s.newProgram || '').replace(/"/g, '&quot;')}" placeholder="พิมพ์ชื่อสินค้า"
                 oninput="opdSaleTextInput('${s.id}','newProgram',this.value)" />`
            : `<label class="form-label">โปรแกรมใหม่ที่ขาย ${opdCanSkipNew(s) ? '<span style="font-weight:400;color:var(--gray-500);font-size:0.78em;">จ่ายเพิ่มของโปรเดิม เว้นว่างได้</span>' : '<span class="required">*</span>'}</label>
               ${buildSS(newProgUID, programs, s.newProgram, 'ssSaleNewProg_' + s.id, 'พิมพ์ค้นหาโปรแกรม...')}`}
        </div>
        <div class="form-group">
          <label class="form-label">${isProduct ? 'ราคาสินค้า (฿)' : 'ราคาโปรแกรมใหม่ (฿)'}</label>
          <input type="number" class="form-input" id="sale-newprice-${s.id}"
            value="${s.newPrice||''}" placeholder="0"
            oninput="opdSaleNumInput('${s.id}','newPrice',this.value)" />
        </div>
      </div>

      <div class="form-row" style="margin-bottom:10px;">
        <div class="form-group">
          <label class="form-label">รูปแบบการชำระ</label>
          <select class="form-select" onchange="opdSalePayType('${s.id}',this.value)">
            ${opdPayTypes(s).map(pt => `<option value="${pt}" ${s.payType===pt?'selected':''}>${pt}</option>`).join('')}
          </select>
        </div>
        ${needAmount ? `
        <div class="form-group">
          <label class="form-label">ยอดที่ชำระวันนี้ (฿)</label>
          <input type="number" class="form-input" id="sale-amount-${s.id}"
            value="${s.amountPaid||''}" placeholder="0"
            oninput="opdSaleNumInput('${s.id}','amountPaid',this.value)" />
        </div>` : '<div></div>'}
      </div>

      ${needInstallment ? `
      <div class="form-group" style="margin-bottom:10px;">
        <label class="form-label">งวดที่ชำระ</label>
        <select class="form-select" id="sale-inst-${s.id}" onchange="opdSaleTextInput('${s.id}','installmentNo',this.value)">
          ${INSTALLMENTS.map(inst => `<option value="${inst.value}" ${s.installmentNo===inst.value?'selected':''}>${inst.label}</option>`).join('')}
        </select>
      </div>` : ''}

      <div class="form-row" style="margin-bottom:6px;">
        <div class="form-group">
          <label class="form-label" style="display:flex;align-items:center;gap:6px;">
            ฐานคิดค่าคอม (฿)
            ${s.commissionBaseManual ? '<span style="color:var(--amber-600);font-size:0.72rem;font-weight:700;">✏ แก้มือแล้ว</span>' : '<span style="color:var(--gray-400);font-size:0.73rem;">(อัตโนมัติ)</span>'}
          </label>
          <input type="number" class="form-input" id="sale-base-${s.id}" value="${s.commissionBase}"
            style="font-weight:700;color:var(--burgundy-700);${s.commissionBaseManual ? 'background:hsl(38,100%,97%);border-color:hsl(38,80%,60%);' : 'background:var(--gray-50);'}"
            oninput="opdSaleBaseManual('${s.id}',this.value)" />
          <div id="sale-basewarn-${s.id}" class="opd-base-warn" style="color:var(--red-600,#dc2626);font-size:0.76rem;font-weight:700;margin-top:4px;${opdBaseWarnText(s) ? '' : 'display:none;'}">${opdBaseWarnText(s)}</div>
        </div>
        <div class="form-group">
          <label class="form-label">% ค่าคอม</label>
          ${s.payType === PAY_CHAT_REST ? `<select class="form-select" onchange="opdSaleCommPct('${s.id}',this.value)">${PAY_CHAT_PCTS.map(([v, t]) => `<option value="${v}" ${Number(s.commissionPct) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>` : isProduct && opdProductPcts().length < 2
            ? `<input type="text" class="form-input" value="${opdProductPct()}%" readonly style="background:var(--gray-50);" />`
            : `<select class="form-select" onchange="opdSaleCommPct('${s.id}',this.value)">
                ${(isProduct ? opdProductPcts() : opdComPcts()).map(p => `<option value="${p}" ${s.commissionPct==p?'selected':''}>${p}%${isProduct && PRODUCT_PCT_HINT[p] ? ' · ' + PRODUCT_PCT_HINT[p] : ''}</option>`).join('')}
               </select>`
          }
        </div>
      </div>

      ${s.commissionBaseManual || opdBaseWarnText(s) ? `
      <div class="form-group" style="margin-bottom:10px;">
        <label class="form-label" style="color:var(--amber-700);">หมายเหตุถึง HR (เหตุผลที่แก้ฐานคิดค่าคอม) <span class="required">*</span></label>
        <input type="text" class="form-input" id="sale-note-${s.id}"
          value="${s.commissionNote||''}" placeholder="ระบุเหตุผล..."
          oninput="opdSaleTextInput('${s.id}','commissionNote',this.value)"
          style="border-color:var(--amber-400);" />
      </div>` : ''}

      <div style="background:var(--burgundy-50);border:1px solid var(--burgundy-100);border-radius:var(--radius-md);padding:10px 14px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:0.84rem;font-weight:600;color:var(--burgundy-800);">ค่าคอมมิชชั่นที่ได้</span>
        <span id="sale-result-${s.id}" style="font-size:1.1rem;font-weight:800;color:var(--burgundy-700);">฿${formatCurrency(s.commissionAmt)}</span>
      </div>
    </div>
  </div>`;
}

// ── Sale Handlers ──────────────────────────────────────────
function opdSaleNumInput(id, key, val) {
  const s = opdState.sales.find(x => x.id === id);
  if (!s) return;
  s[key] = parseFloat(val) || 0;
  if (key === 'newPrice' && s.payType === 'จ่ายเต็ม') s.amountPaid = s.newPrice;
  if (!s.commissionBaseManual) opdCalcSale(s);
  opdUpdateSaleResult(s);
}

function opdSaleTextInput(id, key, val) {
  const s = opdState.sales.find(x => x.id === id);
  if (s) s[key] = val;
}

function opdSaleNewProgram(id, code) {
  const s = opdState.sales.find(x => x.id === id);
  if (!s) return;
  const p = opdProgramsCache.find(x => x.code === code);
  s.newProgram = code;
  s.newPrice = p ? p.price : 0;
  if (s.payType === 'จ่ายเต็ม') s.amountPaid = s.newPrice;
  if (!s.commissionBaseManual) opdCalcSale(s);
  opdRenderSales();
}

function opdUpsellOldSelect(id, val) {
  const s = opdState.sales.find(x => x.id === id);
  if (!s) return;
  s.pick = null;
  
  if (val === 'manual') {
    s.oldProgramManual = true; s.oldProgram = ''; s.oldPrice = 0;
  } else if (val === 'walkin') {
    s.oldProgramManual = false; s.oldProgram = 'walkin'; s.oldPrice = 0;
  } else if (opdIsChain(val)) {
    const x = opdChainItem(val);
    s.oldProgramManual = false; s.oldProgram = val; s.oldPrice = x ? x.price : 0;
  } else if (val.startsWith('svc:')) {
    const code = val.replace('svc:', '');
    const svc = opdState.services.find(sv => sv.programCode === code);
    s.oldProgramManual = false; s.oldProgram = code; s.oldPrice = svc ? svc.price : 0;
  } else if (val.startsWith('shared:')) {
    const key = val.replace('shared:', '');
    const svc = opdState.sharedBillServices.find(sv => (sv.programCode || sv.id) === key);
    s.oldProgramManual = false; s.oldProgram = val; s.oldPrice = svc ? (svc.price || 0) : 0;
  } else {
    s.oldProgramManual = false; s.oldProgram = val;
    const p = opdProgramsCache.find(x => x.code === val);
    s.oldPrice = p ? p.price : 0;
  }

  const oldPriceEl = document.getElementById('upsell-oldprice-' + id);
  if (oldPriceEl) oldPriceEl.value = s.oldPrice || '';
  if (!s.commissionBaseManual) opdCalcSale(s);
  opdRenderSales();
}

function opdSalePayType(id, val) {
  const s = opdState.sales.find(x => x.id === id);
  if (!s) return;
  s.payType = val; s.payTouched = true;
  if (val === 'จ่ายเต็ม') { s.amountPaid = s.newPrice; s.installmentNo = ''; }
  else if (val !== 'แบ่งชำระ') { s.installmentNo = ''; }
  if (val === PAY_CHAT_REST) { if (!PAY_CHAT_PCTS.some(x => x[0] === Number(s.commissionPct))) s.commissionPct = 1; opdSetSource(PAY_CHAT_REST); }
  if (!s.commissionBaseManual) opdCalcSale(s);
  opdRenderSales();
}

function opdSaleCommPct(id, val) {
  const s = opdState.sales.find(x => x.id === id);
  if (!s) return;
  s.commissionPct = parseFloat(val) || 0;
  opdCalcSale(s);
  opdUpdateSaleResult(s);
}

function opdSaleBaseManual(id, val) {
  const s = opdState.sales.find(x => x.id === id);
  if (!s) return;
  s.commissionBase = parseFloat(val) || 0;
  const wasManual = s.commissionBaseManual;
  s.commissionBaseManual = true;
  s.commissionAmt = (s.commissionBase * s.commissionPct) / 100;
  
  if (!wasManual) {
    opdRenderSales(); // Re-render to show Note input
  } else {
    opdUpdateSaleResult(s); // Update text
  }
}

function opdCalcSale(s) {
  if (s.commissionBaseManual) {
    s.commissionAmt = roundCommission(s.commissionBase, s.commissionPct);
    return;
  }
  
  if (s.type === 'product') {
    // ขายสินค้า: เลือก % จากตัวเลือกที่ตั้งไว้ (ไม่อยู่ในรายการ → ใช้ค่าเริ่มต้น)
    if (!opdProductPcts().includes(Number(s.commissionPct))) s.commissionPct = opdProductPct();
    s.commissionBase = s.amountPaid;
  } else if (s.type === 'upsell') {
    if (s.payType === 'จ่ายเพิ่มจากมัดจำ') {
      s.commissionBase = s.amountPaid;
    } else {
      s.commissionBase = Math.max(0, s.amountPaid - (s.oldPrice || 0));
    }
  } else {
    if (s.payType === 'จ่ายเพิ่มจากมัดจำ') {
      s.commissionBase = s.amountPaid;
    } else {
      s.commissionBase = s.amountPaid;
    }
  }
  s.commissionAmt = roundCommission(s.commissionBase, s.commissionPct);
}

function opdUpdateSaleResult(s) {
  const baseEl   = document.getElementById(`sale-base-${s.id}`);
  const resultEl = document.getElementById(`sale-result-${s.id}`);
  if (baseEl && !s.commissionBaseManual) baseEl.value = s.commissionBase;
  if (resultEl) resultEl.textContent = `฿${formatCurrency(s.commissionAmt)}`;
  opdPaintBaseWarn(s);
}

// ยอดที่ได้ไม่ตรงสูตร (คุณออม 14/11): ยอดที่พนักงานยืนยันคือยอดที่เก็บและแสดงทุกที่ (ไม่คำนวณใหม่)
// แต่ถ้าต่างจากที่ระบบคิด → ข้อความสีแดงใต้ช่อง + ต้องใส่หมายเหตุถึง HR ก่อนบันทึก
function opdBaseWarnText(s) {
  return (typeof CommissionCheck !== 'undefined' && s) ? CommissionCheck.fieldText(s) : '';
}
function opdPaintBaseWarn(s) {
  const el = document.getElementById(`sale-basewarn-${s.id}`);
  if (!el) return;
  const t = opdBaseWarnText(s);
  el.textContent = t;
  el.style.display = t ? '' : 'none';
}
// รายการขายที่ยอดที่ได้ไม่ตรงสูตรแต่ยังไม่ใส่เหตุผล (ใช้ตอนกดบันทึก ทั้งบิลใหม่และแก้ไขบิล)
function opdSalesMissingReason(sales) {
  return (sales || []).filter(s => opdBaseWarnText(s) && !String(s.commissionNote || '').trim());
}

function opdRemoveSale(id) {
  opdState.sales = opdState.sales.filter(s => s.id !== id);
  opdRenderSales();
}

// ── Supplies (ผูกกับโปรแกรมที่ให้บริการ) ────────────────────
let _opdSupplyRefreshTimer = null;
function opdScheduleSupplyRefresh() {
  clearTimeout(_opdSupplyRefreshTimer);
  _opdSupplyRefreshTimer = setTimeout(() => {
    if (document.getElementById('supplies-list')) opdRenderSupplies();
  }, 0);
}
// รวมรายชื่อโปรแกรมจากค่ามือ + รายการขาย/คอมมิชชั่น + บิลที่พ่วง
function opdSupplyPrograms() {
  const list = [];
  const push = (key, name, tag) => {
    if (!key) return;
    if (list.some(p => p.key === key)) return;
    list.push({ key, name: name || key, tag });
  };
  (opdState.services || []).forEach(sv => push(sv.programCode, sv.programName || sv.programCode, 'ค่ามือ'));
  (opdState.sharedBillServices || []).forEach(sv => push(sv.programCode, sv.programName || sv.programCode, 'บิลพ่วง'));
  (opdState.sales || []).forEach(s => {
    if (!s.newProgram) return;
    const p = opdProgramsCache.find(x => x.code === s.newProgram);
    push(s.newProgram, p ? p.name : s.newProgram, 'รายการขาย');
  });
  return list;
}

function opdAddSupply(programKey) {
  const id = 'sup_' + Date.now() + Math.floor(Math.random() * 1000);
  const prog = opdSupplyPrograms().find(p => p.key === programKey);
  opdState.supplies.push({
    id,
    programCode: programKey || '',
    programName: prog ? prog.name : '',
    productCode: '', productName: '', qty: 1, unit: ''
  });
  opdRenderSupplies();
}

function opdRenderSupplies() {
  const container = document.getElementById('supplies-list');
  if (!container) return;
  const products = opdProductsCache.map(p => ({ code: p.code, name: p.name, extra: p.unit }));
  const programs = opdSupplyPrograms();

  const rowHtml = (s) => {
    const uid = 'supprod-' + s.id;
    window['ssSupprod_' + s.id] = function (code) { opdSupplyProduct(s.id, code); };
    return `
    <div class="supply-row" id="suprow-${s.id}">
      <div class="supply-item">${buildSS(uid, products, s.productCode, 'ssSupprod_' + s.id, 'พิมพ์ชื่อหรือรหัสยา/วัสดุ...')}</div>
      <input type="number" class="form-input supply-qty" value="${s.qty}" min="0" step="any" inputmode="decimal" aria-label="จำนวน"
        oninput="opdSupplyQtyInput('${s.id}',this.value)" />
      <span class="supply-unit" id="sup-unit-${s.id}">${s.unit || '-'}</span>
      <button type="button" class="btn btn-ghost btn-icon btn-sm supply-del" aria-label="ลบรายการ" onclick="opdRemoveSupply('${s.id}')">
        <i data-lucide="trash-2"></i>
      </button>
    </div>`;
  };

  // หัวข้อโปรแกรม 1 บรรทัด → รายการของที่เบิก → ปุ่มเพิ่มจุดเดียว (คุณออม 18/10)
  // เคสที่พ่วง: ของที่คนอื่นใส่ไปแล้ว โชว์ให้เห็น จะได้ไม่ใส่ซ้ำ
  const othersHtml = key => {
    const list = (opdState.sharedBillSupplies || []).filter(x => x.programCode === key);
    return list.length ? `<div class="supply-others">เพื่อนใส่แล้ว: ${list.map(x => `${opdEsc(x.name)} ${x.qty} ${opdEsc(x.unit)} (${opdEsc(x.by)})`).join(' · ')}</div>` : '';
  };
  const own = key => key ? opdState.services.filter(s => s.programCode === key) : [];
  const isNone = key => own(key).some(s => s.noSupply) && !opdHasSupply(key);
  const noneHtml = key => own(key).length && !opdHasSupply(key)
    ? `<label class="supply-none"><input type="checkbox" ${isNone(key) ? 'checked' : ''} onchange="opdSetNoSupply('${key}',this.checked)" /> บริการนี้ไม่มีของเบิก</label>` : '';

  const groupHtml = (key, name, rows) => `
    <div class="supply-group">
      <div class="supply-group-head"><i data-lucide="clipboard-list"></i><strong>${name}</strong><span>${rows.length} รายการ</span></div>
      ${rows.length ? `<div class="supply-cols"><span>ยา/วัสดุ</span><span>จำนวน</span><span>หน่วย</span><span></span></div>` : ''}
      ${rows.map(rowHtml).join('')}
      ${othersHtml(key)}
      ${isNone(key) ? '' : `<button type="button" class="btn btn-ghost btn-sm supply-add" onclick="opdAddSupply('${key}')"><i data-lucide="plus"></i> เพิ่มของที่เบิก</button>`}
      ${noneHtml(key)}
    </div>`;

  let html = '';
  if (!programs.length) {
    html += `<div class="empty-state" style="padding:14px;margin-bottom:10px;">
      <i data-lucide="info"></i>
      <h4 style="font-size:0.85rem;">เลือกโปรแกรมในส่วนค่ามือก่อน แล้วเพิ่มของที่เบิกใต้โปรแกรมนั้น</h4>
    </div>`;
  }
  programs.forEach(p => {
    html += groupHtml(p.key, p.name, opdState.supplies.filter(s => s.programCode === p.key));
  });

  const orphans = opdState.supplies.filter(s => !s.programCode || !programs.some(p => p.key === s.programCode));
  if (orphans.length) html += groupHtml('', 'ไม่ระบุโปรแกรม / ใช้ร่วม', orphans);
  else html += `<button type="button" class="supply-orphan-link" onclick="opdAddSupply('')">+ เบิกแบบไม่ระบุโปรแกรม (ของใช้ร่วม)</button>`;

  container.innerHTML = html;
  document.getElementById('supplies-count').textContent = opdState.supplies.length;
  lucide.createIcons();
}

function opdSupplyProduct(id, code) {
  const s = opdState.supplies.find(x => x.id === id);
  if (!s) return;
  const p = opdProductsCache.find(x => x.code === code);
  s.productCode = code;
  s.productName = p ? p.name : '';
  s.unit = p ? p.unit : '';
  opdState.services.forEach(sv => { if (sv.programCode === s.programCode) sv.noSupply = false; });
  const unitEl = document.getElementById('sup-unit-' + id);
  if (unitEl) unitEl.textContent = s.unit || '-';
  opdScheduleSupplyRefresh(); // ช่อง "ไม่มีของเบิก" หายไปเมื่อมีของแล้ว
}

function opdSupplyQtyInput(id, val) {
  const s = opdState.supplies.find(x => x.id === id);
  if (s) s.qty = parseQty(val) ?? s.qty;
}

function opdRemoveSupply(id) {
  opdState.supplies = opdState.supplies.filter(s => s.id !== id);
  opdRenderSupplies();
}


// ── Photos ─────────────────────────────────────────────────
// ออม 27/12/2569: รูป OPD ต้องขยายอ่านได้ → ด้านยาว 1600 จุด คุณภาพ 80% · กดหมุนรูปให้ตรงก่อนบันทึกได้
const OPD_PHOTO_MAX = 1600;
const OPD_PHOTO_Q = 0.8;
// หมุนรูปทีละ 90 องศาตามเข็ม: หมุนจากรูปตั้งต้น (p.src) ทุกครั้ง รูปจึงไม่แตกเพิ่มเมื่อกดหลายรอบ
function opdRotatePhoto(id) {
  const p = opdState.photos.find(x => x.id === id);
  if (!p || !String(p.data || '').startsWith('data:image') || p.busy) return;
  p.busy = true;
  if (!p.src) p.src = p.data;
  const rot = ((p.rot || 0) + 1) % 4;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    const side = rot % 2 === 1;
    c.width = side ? img.height : img.width;
    c.height = side ? img.width : img.height;
    const ctx = c.getContext('2d');
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(rot * Math.PI / 2);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    p.data = rot === 0 ? p.src : c.toDataURL('image/jpeg', 0.9);
    p.rot = rot; p.busy = false;
    opdRenderPhotos();
  };
  img.onerror = () => { p.busy = false; };
  img.src = p.src;
}
async function opdHandlePhotos(e) {
  const files = Array.from(e.target.files);
  for (const f of files) {
    if (!f.type.startsWith('image/')) {
      const b64 = await fileToBase64(f);
      opdState.photos.push({ name: f.name, data: b64, id: 'ph_' + Date.now() + Math.random() });
      continue;
    }
    // Compress image
    const b64 = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          const max_size = OPD_PHOTO_MAX; // ออม 27/12/2569: เดิม 1000 จุด คุณภาพ 60% ขยายแล้วเบลอ อ่านลายมือไม่ออก
          if (width > height) {
            if (width > max_size) { height *= max_size / width; width = max_size; }
          } else {
            if (height > max_size) { width *= max_size / height; height = max_size; }
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', OPD_PHOTO_Q));
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(f);
    });
    opdState.photos.push({ name: f.name, data: b64, id: 'ph_' + Date.now() + Math.random() });
  }
  opdRenderPhotos();
  e.target.value = '';
}

function opdRenderPhotos() {
  const wrap = document.getElementById('photo-thumbs');
  const area = document.getElementById('photo-upload-area');
  if (area) area.className = 'photo-upload-area' + (opdState.photos.length ? ' has-files' : '');
  if (!wrap) return;
  wrap.innerHTML = opdState.photos.map(p => `
    <div class="photo-thumb-wrap">
      ${p.data.startsWith('data:image')
        ? `<img src="${p.data}" class="photo-thumb" style="width:80px;height:80px;object-fit:cover;border-radius:var(--radius-md);border:2px solid var(--gray-200);" />`
        : `<div style="width:80px;height:80px;background:var(--gray-100);border-radius:var(--radius-md);display:flex;align-items:center;justify-content:center;font-size:0.7rem;color:var(--gray-500);text-align:center;padding:4px;">${p.name}</div>`
      }
      <button class="photo-thumb-del" onclick="opdRemovePhoto('${p.id}')">×</button>
      ${p.data.startsWith('data:image') ? `<button type="button" class="photo-thumb-rot" title="หมุนรูป" aria-label="หมุนรูป" onclick="opdRotatePhoto('${p.id}')">⟳ หมุน</button>` : ''}
    </div>`).join('');
  document.getElementById('photos-count').textContent = opdState.photos.length;
}

function opdRemovePhoto(id) {
  opdState.photos = opdState.photos.filter(p => p.id !== id);
  opdRenderPhotos();
}

// ออม 26/12: รายการขายที่บอกโปรที่จองมาแล้ว (ไม่ใช่ Walk-in) แต่ราคาที่จองไว้ยังเป็น 0
function opdBookedPriceMissing(s) {
  const p = String((s && s.oldProgram) || '').trim();
  return !!p && p !== 'walkin' && !(Number(s.oldPrice) > 0);
}
// ── Submit ─────────────────────────────────────────────────
// ตรวจมัดจำออนไลน์ของ Beauty Consult (ออม 26/12): คืน null = ผ่าน · false = หยุดไว้ก่อน · {kind,note} = ส่งได้แต่ขึ้นให้ผู้ตรวจดู
async function opdDepositCheck(hn, date, source) {
  let r;
  try { r = await DB.onlineDepositCheckSupabase(hn, date); } catch (e) { console.error('online deposit check', e); return null; } // ตรวจไม่ได้ ไม่กั้นการบันทึก
  const deps = (r && r.deposits) || [], books = (r && r.bookings) || [];
  const isChat = String(source || '').startsWith(PAY_CHAT_REST);
  const ask = (msg) => { const t = window.prompt(msg); if (t === null) return null; if (!t.trim()) { Toast.show('กรุณาใส่เหตุผล', 'error'); return null; } return t.trim(); };
  if (isChat && !deps.length && !books.length) {
    const why = ask('ไม่พบมัดจำออนไลน์ที่คุณปิดของลูกค้า HN นี้ใน ERP\nถ้ายืนยันว่าเป็น "' + PAY_CHAT_REST + '" กรุณาใส่เหตุผล (รายการนี้จะขึ้นให้ผู้ตรวจดู)');
    return why ? { kind: 'no_deposit', note: why } : false;
  }
  if (!isChat && deps.length) {
    const d = deps[0];
    const info = (d.program || 'มัดจำ') + ' · มัดจำ ' + formatCurrency(d.amount) + ' · ยอดที่เหลือ ' + formatCurrency(d.remaining);
    if (!opdState.isShared && window.confirm('ลูกค้าคนนี้มีมัดจำออนไลน์ที่คุณปิดไว้ใน ERP\n' + info + '\n\nยอดที่ส่งครั้งนี้เป็นยอดจ่ายเพิ่มของมัดจำนั้นใช่ไหม?\n\nตกลง = ใช่ (ระบบจะเปลี่ยน "ลูกค้ามาจาก" เป็น ' + PAY_CHAT_REST + ' ให้)\nยกเลิก = ไม่ใช่ (ต้องใส่เหตุผล)')) {
      opdSetSource(PAY_CHAT_REST);
      Toast.show('เปลี่ยน "ลูกค้ามาจาก" เป็น ' + PAY_CHAT_REST + ' แล้ว ตรวจรายการแล้วกดบันทึกอีกครั้ง', 'info', 6000);
      return false;
    }
    const why = ask('ลูกค้ามีมัดจำออนไลน์ที่คุณปิดไว้ (' + info + ')\nกรุณาใส่เหตุผลที่ยอดนี้ไม่ใช่ยอดจ่ายเพิ่มของมัดจำนั้น (รายการนี้จะขึ้นให้ผู้ตรวจดู)');
    return why ? { kind: 'other_channel', note: why } : false;
  }
  return null;
}

// ตรวจ Walk-in (ออม 26/12): เลือก Walk-in แต่ลูกค้ามีมัดจำออนไลน์ หรือมีนัดวันนี้ที่จองไว้ก่อน → ต้องใส่เหตุผล
// คืน null = ผ่าน · false = หยุดไว้ก่อน · ข้อความ = เหตุผลที่พนักงานใส่
// shared = พ่วงใบของคนอื่น (แก้ "ลูกค้ามาจาก" ของใบนั้นเองไม่ได้ → ข้อความบอกให้แจ้งเจ้าของใบ)
async function opdWalkinCheck(hn, name, date, branch, source, shared) {
  if (!/^walk/i.test(String(source || '').trim())) return null;
  let r;
  try { r = await DB.walkinCheckSupabase(hn, name, date, branch); } catch (e) { console.error('walk-in check', e); return null; } // ตรวจไม่ได้ ไม่กั้นการบันทึก
  const hits = (r && r.hits) || [];
  if (!hits.length) return null;
  const list = hits.slice(0, 4).map(h => '• ' + h).join('\n') + (hits.length > 4 ? '\n• และอีก ' + (hits.length - 4) + ' รายการ' : '');
  const t = window.prompt(shared
    ? 'OPD ใบนี้ลง "ลูกค้ามาจาก" เป็น Walk-in แต่ใน ERP พบว่าลูกค้าคนนี้\n' + list + '\n\nถ้าลูกค้าจองผ่านแอดมิน/แชทมาก่อน กด ยกเลิก แล้วแจ้งพนักงานเจ้าของใบให้แก้ "ลูกค้ามาจาก" ก่อน\nถ้ายืนยันว่าเป็น Walk-in จริง กรุณาใส่เหตุผล (รายการนี้จะขึ้นให้ผู้ตรวจดู)'
    : 'คุณเลือก "ลูกค้ามาจาก" เป็น Walk-in แต่ใน ERP พบว่าลูกค้าคนนี้\n' + list + '\n\nถ้าลูกค้าจองผ่านแอดมิน/แชทมาก่อน กด ยกเลิก แล้วเปลี่ยน "ลูกค้ามาจาก" ให้ถูก\nถ้ายืนยันว่าเป็น Walk-in จริง กรุณาใส่เหตุผล (รายการนี้จะขึ้นให้ผู้ตรวจดู)');
  if (t === null) {
    Toast.show(shared ? 'ยังไม่ได้บันทึก — ใส่เหตุผล Walk-in หรือแจ้งพนักงานเจ้าของใบให้แก้ "ลูกค้ามาจาก" แล้วกดบันทึกอีกครั้ง (ถ้าไม่มีช่องให้พิมพ์ขึ้นมา ให้รีเฟรชหน้า)'
      : 'ยังไม่ได้บันทึก — ใส่เหตุผล Walk-in หรือเปลี่ยน "ลูกค้ามาจาก" แล้วกดบันทึกอีกครั้ง (ถ้าไม่มีช่องให้พิมพ์ขึ้นมา ให้รีเฟรชหน้า)', 'info', 7000);
    return false;
  }
  if (!t.trim()) { Toast.show('กรุณาใส่เหตุผลที่เลือก Walk-in', 'error'); return false; }
  return t.trim();
}

// "ลูกค้ามาจาก" ที่การบันทึกครั้งนี้ตั้ง/คงไว้ (ใช้ตรวจ Walk-in) — คืน '' = ครั้งนี้ไม่ได้แตะช่องทางของใบ ไม่ต้องตรวจ
// ใบใหม่ = ช่องที่เลือก · แก้ใบเดิม = เฉพาะเจ้าของใบและส่วนค่ามือ/ค่าคอมถูกแก้ (ระบบเขียนช่องทางเฉพาะกรณีนี้) · พ่วง = ช่องทางของใบเดิม
function opdWalkinSource(hn, customerName, date, sharedDetail) {
  const picked = document.getElementById('opd-source')?.value || '';
  const em = opdState.editMode;
  if (em) {
    if (!em.isOwner || !em.snapshot) return '';
    if (opdEditSnapshot(hn, customerName, date).commission === em.snapshot.commission) return '';
    // ถามเฉพาะเมื่อเพิ่งเปลี่ยนเป็น Walk-in หรือแก้ HN/วันที่ของใบ (เหตุผลเดิมตอนเปิดใบยังใช้ได้ ไม่ถามซ้ำทุกครั้งที่แก้ยอด)
    const h = em.header || {}, was = h.customerSource || '', now = picked || was, isWalk = v => /^walk/i.test(String(v || '').trim());
    const moved = String(hn || '').trim() !== String(h.hn || '').trim() || String(date || '').slice(0, 10) !== String(h.date || '').slice(0, 10);
    return isWalk(now) && (!isWalk(was) || moved) ? now : '';
  }
  if (opdState.isShared) return (sharedDetail && sharedDetail.bill && sharedDetail.bill.customer_source) || '';
  return picked;
}

// (คุณออม 26/12) เตือนเมื่อลูกค้าคนเดิม วันเดียวกัน มีคนลงเบิกของตัวเดียวกันไปแล้ว (กันลงซ้ำสองใบ) — เตือนอย่างเดียว ไม่กั้น
const opdDupKey = v => String(v || '').replace(/\s+/g, '').toLowerCase();
function opdDupHits(mine, details) {
  const codes = new Set(mine.map(s => s.productCode)), out = [];
  (details || []).forEach(d => ((d && d.supplies) || []).forEach(x => {
    if (codes.has(x.product_code)) out.push(`${x.product_name || x.product_code} ${Number(x.qty) || 0} ${x.unit || ''} (${x.created_by_name || '-'})`.replace(/\s+/g, ' '));
  }));
  return out;
}
async function opdDupSupplyCheck(hn, name, date) {
  const mine = opdState.supplies.filter(s => s.productCode);
  if (!mine.length) return true;
  try {
    const day = String(date || '').slice(0, 10), found = new Map();
    for (const q of [hn, name]) {
      if (!String(q || '').trim()) continue;
      (await DB.searchOpenOpdBillsSupabase(String(q).trim(), currentBranch)).forEach(b => {
        if (String(b.date || '').slice(0, 10) === day && (opdDupKey(b.hn) === opdDupKey(hn) || opdDupKey(b.customerName) === opdDupKey(name))) found.set(b.id, b);
      });
    }
    if (!found.size) return true;
    const details = await Promise.all([...found.keys()].slice(0, 6).map(id => DB.getBillDetailSupabase(id)));
    const hits = opdDupHits(mine, details);
    if (!hits.length) return true;
    const list = hits.slice(0, 6).map(h => '• ' + h).join('\n') + (hits.length > 6 ? '\n• และอีก ' + (hits.length - 6) + ' รายการ' : '');
    const ok = window.confirm('ลูกค้าคนนี้วันนี้มีการลงเบิกของตัวเดียวกันไปแล้ว\n' + list + '\n\nถ้าเป็นของชุดเดียวกัน กด ยกเลิก แล้วลบรายการเบิกที่ซ้ำออกก่อน\nถ้าใช้เพิ่มจริง กด ตกลง เพื่อบันทึกต่อ');
    if (!ok) Toast.show('ยังไม่ได้บันทึก — ลบรายการเบิกที่ซ้ำออก แล้วกดบันทึกอีกครั้ง', 'error', 6000);
    return ok;
  } catch (e) { console.error('dup supply check', e); return true; } // ตรวจไม่ได้ ไม่กั้นการบันทึก
}

async function opdSubmit() {
  const btn = document.getElementById('opd-submit-btn');

  if (opdState.isShared && !opdState.sharedBillId) { Toast.show('กรุณาเลือก OPD ที่ต้องการพ่วง', 'error'); return; }
  const sharedDetail = opdState.isShared ? await DB.getBillDetailSupabase(opdState.sharedBillId) : null;
  const hn           = opdState.isShared ? sharedDetail?.bill?.hn : document.getElementById('opd-hn').value.trim();
  const customerName = opdState.isShared ? sharedDetail?.bill?.customer_name : document.getElementById('opd-customer').value.trim();
  const date         = opdState.isShared ? sharedDetail?.bill?.bill_date : document.getElementById('opd-date').value;
  const branch       = opdState.isShared ? sharedDetail?.bill?.branch_name : currentBranch;
  if (!hn)           { Toast.show('กรุณากรอก HN', 'error'); return; }
  if (!customerName) { Toast.show('กรุณากรอกชื่อลูกค้า', 'error'); return; }
  if (!date)         { Toast.show('กรุณาเลือกวันที่', 'error'); return; }

  // Validate what will actually be sent, not the raw rows: blank rows are dropped below.
  const serviceRows = opdState.services.filter(s => s.programCode || Number(s.price) || Number(s.commission));
  if (serviceRows.some(s => !s.programCode)) {
    Toast.show('มีรายการค่ามือที่ยังไม่ได้เลือกโปรแกรม — กรุณาเลือกโปรแกรมหรือลบแถวนั้น', 'error', 5000); return;
  }
  const saleRows = opdState.sales.filter(opdSaleFilled);
  if (!opdState.editMode && !opdState.isShared && !document.getElementById('opd-source')?.value && !document.getElementById('opd-source')?.disabled) {
    Toast.show('กรุณาเลือก "ลูกค้ามาจาก"', 'error'); document.getElementById('opd-source')?.focus(); return;
  }
  // ออม 26/12: ทุกรายการขายต้องบอกว่าลูกค้าจองโปรอะไรมา (ไม่ได้จอง = เลือก Walk-in) กันลงขายเพิ่มทั้งที่เป็นโปรที่จองกับแอดมินมาแล้ว
  const noBooked = opdState.editMode ? null : saleRows.find(s => !String(s.oldProgram || '').trim());
  if (noBooked) {
    // ออม 26/12: บอกให้ชัดว่ารายการไหน แล้วเลื่อนไปที่ช่องนั้น (เดิมบอกรวมๆ พนักงานหาไม่เจอว่าช่องไหนว่าง)
    const no = opdState.sales.indexOf(noBooked) + 1;
    const label = noBooked.newProgram ? (opdSaleProgramFields(noBooked).new_program || '') : '';
    Toast.show('รายการขายที่ ' + no + (label ? ' (' + label + ')' : '') + (noBooked.oldProgramManual ? ' เลือก "พิมพ์ชื่อเอง" ไว้ แต่ยังไม่ได้พิมพ์ชื่อโปรแกรมที่จองมา' : ' ยังไม่ได้เลือก "โปรแกรมที่ลูกค้าจองมา" — แตะช่องแล้วเลือกจากรายการ (ไม่ได้จองมา เลือก Walk-in)'), 'error', 8000);
    const card = document.getElementById('salecard-' + noBooked.id);
    if (card) { if (card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'start' }); if (card.style) { card.style.outline = '2px solid #DC2626'; setTimeout(() => { card.style.outline = ''; }, 6000); } }
    return;
  }
  // จ่ายงวด/จ่ายเพิ่มที่เว้นช่องโปรใหม่ไว้ ต้องรู้ว่าจ่ายของโปรไหน
  const restNo = saleRows.find(s => opdRestOnly(s) && /^\s*(walk.*)?$/i.test(String(s.oldProgram || '')));
  if (restNo) {
    Toast.show('รายการขายที่ ' + (opdState.sales.indexOf(restNo) + 1) + ' ลูกค้ามาจ่ายเพิ่มของโปรไหน ให้เลือกโปรเดิมในช่อง "' + (restNo.type === 'upsell' ? 'โปรแกรมเดิมที่ลูกค้ามี' : 'โปรแกรมที่ลูกค้าจองมา') + '" (ถ้าขายโปรใหม่ ให้เลือกในช่อง "โปรแกรมใหม่ที่ขาย")', 'error', 7000);
    const card = document.getElementById('salecard-' + restNo.id); if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  // คุณออม 27/12: ลูกค้าแนะนำไว้ (หน้าร้าน) / ปิดจากแอดมิน ต้องบอกโปรที่แนะนำหรือจองไว้ เลือก Walk-in ไม่ได้ (แก้ใบเดิม: ตรวจเฉพาะเมื่อแก้ส่วนค่ามือ/ค่าคอม)
  const em0 = opdState.editMode;
  const srcNow = document.getElementById('opd-source')?.value || (em0 ? (em0.header || {}).customerSource : sharedDetail?.bill?.customer_source) || '';
  const badWalk = opdNeedsBooked(srcNow) && (!em0 || !em0.snapshot || opdEditSnapshot(hn, customerName, date).commission !== em0.snapshot.commission)
    ? saleRows.find(s => /^\s*walk/i.test(String(s.oldProgram || ''))) : null;
  if (badWalk) {
    const admin = /ปิดจากแอดมิน/.test(srcNow);
    Toast.show('ลูกค้ามาจาก "' + srcNow + '" เลือก Walk-in ไม่ได้ — รายการขายที่ ' + (opdState.sales.indexOf(badWalk) + 1) + (admin ? ' ให้เลือกหรือพิมพ์โปรแกรมที่จองกับแอดมิน (นัดมาปรึกษา ยังไม่เลือกโปร ให้พิมพ์ "จองปรึกษา")' : ' ให้เลือกหรือพิมพ์โปรแกรมที่แนะนำไว้') + ' ถ้าลูกค้าเดินเข้ามาเองจริง ให้เปลี่ยน "ลูกค้ามาจาก" เป็น Walk in', 'error', 9000);
    const card = document.getElementById('salecard-' + badWalk.id); if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  // ออม 26/12: เลือกโปรที่จองมาแล้วแต่ราคาที่จองไว้เป็น 0 (ไม่ใช่ Walk-in) → เตือนให้ยืนยันว่า 0 จริง
  if (!opdState.editMode && saleRows.some(s => opdBookedPriceMissing(s))
      && !window.confirm('ราคาโปรที่ลูกค้าจองมายังเป็น 0 บาท\n\nถ้าลูกค้าจองมาแบบมีราคา กด "ยกเลิก" แล้วกลับไปใส่ "ราคาโปรที่จองมา" ให้ถูก (ราคาเต็มของโปร ไม่ใช่ยอดมัดจำ)\nถ้าเป็นของแถม/ฟรี 0 บาทจริง กด "ตกลง" เพื่อบันทึกต่อ')) return;
  // 27/12: รูปแบบชำระที่ไม่ใช่จ่ายเต็ม ระบบไม่เติมยอดให้ → ยอดที่ชำระวันนี้ยัง 0 = ค่าคอม 0 ให้ถามก่อน
  const noPaid = opdState.editMode ? null : saleRows.find(s => s.payType !== 'จ่ายเต็ม' && (Number(s.newPrice) > 0 || opdRestOnly(s)) && !Number(s.amountPaid));
  if (noPaid && !window.confirm('รายการขายที่ ' + (opdState.sales.indexOf(noPaid) + 1) + ' ยังไม่ได้ใส่ "ยอดที่ชำระวันนี้" (0 บาท)\nค่าคอมของรายการนี้จะเป็น 0\n\nกด ยกเลิก เพื่อกลับไปใส่ยอด · กด ตกลง ถ้าวันนี้ไม่ได้รับเงินจริง')) return;
  if (serviceRows.length === 0 && saleRows.length === 0) {
    Toast.show('กรุณาเพิ่มอย่างน้อย 1 รายการ (ค่ามือหรือรายการขาย)', 'error'); return;
  }

  const lateDays = opdState.editMode ? 0 : opdDaysLate(date, todayISO());
  const lateReason = lateDays ? (document.getElementById('opd-late-reason')?.value || '').trim() : '';
  if (lateDays && !lateReason) {
    if (opdState.isShared) opdState.sharedBillDate = String(date).slice(0, 10);
    opdSyncLate();
    Toast.show(`รายการนี้ย้อนหลัง ${lateDays} วัน กรุณาใส่สาเหตุก่อนบันทึก`, 'error', 5000);
    document.getElementById('opd-late-reason')?.focus();
    return;
  }

  // ระหว่างที่กรอก อาจมีคนอื่นอัพต่อจากยอดเดียวกันไปแล้ว → ให้เลือกใหม่ ไม่ให้คิดยอดซ้อน
  if (opdState.isShared && saleRows.some(s => opdIsChain(s.oldProgram))) {
    const now = opdBuildChain(sharedDetail.sales);
    if (saleRows.some(s => opdIsChain(s.oldProgram) && !now.some(x => 'chain:' + x.id === s.oldProgram && !x.used))) {
      await opdSelectSharedBill(opdState.sharedBillId);
      Toast.show('มีคนอัพต่อจากยอดนี้ไปแล้ว กรุณาเลือกโปรแกรมเดิมอีกครั้ง', 'error', 6000);
      return;
    }
  }
  const chainUsed = saleRows.map(s => s.oldProgram).filter(opdIsChain);
  if (new Set(chainUsed).size !== chainUsed.length) {
    Toast.show('มีรายการอัพเซล 2 แถวที่ต่อจากยอดเดียวกัน กรุณาแก้ให้เหลือแถวเดียว', 'error', 6000); return;
  }

  if (!opdState.editMode && opdState.photos.length === 0) {
    Toast.show(opdState.isShared ? '⚠️ กรุณาถ่ายรูป OPD ส่วนของคุณอย่างน้อย 1 รูปก่อนบันทึก' : '⚠️ กรุณาแนบรูป OPD อย่างน้อย 1 รูปก่อนบันทึก', 'error', 5000);
    const photosBody = document.getElementById('photos-body');
    if (photosBody) photosBody.classList.remove('collapsed');
    return;
  }

  const missingSupply = opdServicesMissingSupply();
  if (missingSupply.length) {
    Toast.show(`⚠️ ${missingSupply[0].programName || 'รายการค่ามือ'} — กรุณาใส่ของที่เบิก หรือติ๊ก "บริการนี้ไม่มีของเบิก"`, 'error', 6000);
    opdRenderSupplies();
    const suppliesBody = document.getElementById('supplies-body');
    if (suppliesBody) suppliesBody.classList.remove('collapsed');
    return;
  }

  // ยอดที่ได้ไม่ตรงสูตร → ต้องมีเหตุผลในหมายเหตุถึง HR (คุณออม 14/11)
  const noReason = opdSalesMissingReason(saleRows);
  if (noReason.length) {
    Toast.show('ยอดที่ได้ไม่ตรงกับที่ระบบคำนวณ — กรุณาใส่เหตุผลในหมายเหตุถึง HR ก่อนบันทึก', 'error', 6000);
    const salesBody = document.getElementById('sales-body');
    if (salesBody) salesBody.classList.remove('collapsed');
    const note = document.getElementById('sale-note-' + noReason[0].id);
    if (note) note.focus();
    return;
  }

  const unlinked = opdState.supplies.filter(s => s.productCode && !s.programCode);
  if (unlinked.length) {
    Toast.show('⚠️ มีรายการเบิกที่ยังไม่ได้ผูกกับโปรแกรม — กรุณาย้ายไปอยู่ใต้โปรแกรมที่ให้บริการ', 'error', 5000);
    const suppliesBody = document.getElementById('supplies-body');
    if (suppliesBody) suppliesBody.classList.remove('collapsed');
    return;
  }

  // ออม 26/12: Beauty Consult ที่ปิดจองทางแชท — ตรวจกับมัดจำออนไลน์ใน ERP ก่อนส่ง
  let depCheck = null;
  if (!opdState.editMode && saleRows.length && currentUser && currentUser.position === 'Beauty Consult') {
    depCheck = await opdDepositCheck(hn, date, document.getElementById('opd-source')?.value || sharedDetail?.bill?.customer_source || '');
    if (depCheck === false) return;
  }
  let walkinReason = null;
  // ตรวจทั้งใบใหม่ แก้ใบเดิม และพ่วงใบคนอื่น (ออม 26/12) — ตรวจไม่ได้ ไม่กั้นการบันทึก
  const walkinSource = opdWalkinSource(hn, customerName, date, sharedDetail);
  // เหตุผลที่ใส่ไปแล้วในการแก้ครั้งนี้ ใช้ต่อ ไม่ถามซ้ำ (เช่น กดยกเลิกช่องเหตุผลการแก้ไข แล้วกดบันทึกใหม่)
  const walkinKey = [hn, String(date || '').slice(0, 10), walkinSource].join('|');
  const walkinKept = opdState.editMode && opdState.editMode.walkinKept;
  if (walkinSource && saleRows.length && !(depCheck && depCheck.kind)) {
    if (walkinKept && walkinKept.key === walkinKey) walkinReason = walkinKept.reason;
    else {
      btn.disabled = true; // กันกดซ้ำระหว่างรอผลตรวจ
      try { walkinReason = await opdWalkinCheck(hn, customerName, date, branch, walkinSource, opdState.isShared && !opdState.editMode); }
      catch (e) { console.error('walk-in check', e); walkinReason = null; }
      finally { btn.disabled = false; }
      if (walkinReason === false) return;
      if (walkinReason && opdState.editMode) opdState.editMode.walkinKept = { key: walkinKey, reason: walkinReason };
    }
  }

  // ออม 27/12: ใบมัดจำ/นัดที่เลือก ต้องสอดคล้องกับ "ลูกค้ามาจาก" — ไม่ตรง = เตือน (บันทึกต่อได้ แล้วขึ้นให้ผู้ตรวจดู)
  // ข้ามเมื่อคำถามมัดจำออนไลน์/Walk-in ข้างบนถามและเก็บเหตุผลเรื่องช่องทางไปแล้ว (ไม่ถามซ้ำเรื่องเดียวกัน)
  let pickNote = null;
  if (!opdState.editMode && !opdState.isShared && !(depCheck && depCheck.kind) && !walkinReason) {
    const src = document.getElementById('opd-source')?.value || '';
    const bad = opdPickMismatches(saleRows, src);
    if (bad.length) {
      const list = bad.map(x => '• ' + x.pick.label + '\n   ช่องทางของใบนี้คือ "' + x.expected + '"').join('\n');
      if (!window.confirm('"ลูกค้ามาจาก" ที่เลือกคือ "' + src + '"\nแต่ใบมัดจำ/นัดที่เลือกไว้ไม่ตรงกัน\n' + list + '\n\nกด ยกเลิก เพื่อกลับไปแก้ "ลูกค้ามาจาก" ให้ตรง\nกด ตกลง เพื่อบันทึกตามนี้ (รายการนี้จะขึ้นให้ผู้ตรวจดู)')) {
        Toast.show('ยังไม่ได้บันทึก — แก้ "ลูกค้ามาจาก" ให้ตรงกับใบมัดจำ/นัดที่เลือก แล้วกดบันทึกอีกครั้ง', 'info', 6000);
        return;
      }
      pickNote = 'เลือกช่องทาง "' + src + '" แต่ใบที่เลือก: ' + bad.map(x => x.pick.label + ' (ช่องทางของใบ: ' + x.expected + ')').join(' / ');
    }
  }

  if (!opdState.editMode) {
    btn.disabled = true; // กันกดซ้ำระหว่างรอผลตรวจ
    let dupOk = true;
    try { dupOk = await opdDupSupplyCheck(hn, customerName, date); } finally { btn.disabled = false; }
    if (!dupOk) return;
  }

  btn.classList.add('loading'); btn.disabled = true;

  const payload = {
    hn, customer_name: customerName, date, branch_name: branch, created_by: currentUser.id,
    linked_deposit_id: opdState.isShared ? null : opdState.linkedDepositId,
    customer_source: document.getElementById('opd-source')?.value || '',
    ...opdLinesPayload(),
    late_reason: lateReason || null,
    walkin_reason: walkinReason || null,
    no_supply_programs: opdNoSupplyCodes(),
    images: opdState.photos.map(p => ({ data: p.data, name: p.name }))
  };

  try {
    if (opdState.editMode) { await opdSubmitEdit(payload); return; }
    let newBill = null;
    if (opdState.isShared) { await DB.appendOpdBillSupabase(opdState.sharedBillId, payload); newBill = opdState.sharedBillId; }
    else newBill = await DB.createOpdBillSupabase(payload);
    const billId = typeof newBill === 'string' ? newBill : (newBill && (newBill.id || newBill.bill_id));
    if (depCheck && depCheck.kind && billId) { try { await DB.depositCheckNoteSupabase(billId, depCheck.kind, depCheck.note); } catch (e) { console.error('deposit check note', e); } }
    if (pickNote && billId) { try { await DB.pickMismatchNoteSupabase(billId, pickNote); } catch (e) { console.error('pick mismatch note', e); } }
    Toast.show(opdState.isShared ? 'พ่วงรายการกับ OPD เดิมเรียบร้อย ✓' : 'บันทึก OPD เรียบร้อย ✓ — รออนุมัติ', 'success', 4000);
    opdReset();
  } catch (e) {
    console.error(e);
    Toast.show('เกิดข้อผิดพลาดขณะบันทึก: ' + DB.stockErrorText(e), 'error', 6000);
  } finally {
    btn.classList.remove('loading'); btn.disabled = false;
  }
}

// The lines exactly as they are sent (blank rows dropped, numbers normalised) — also used to detect what was edited.
function opdLinesPayload() {
  const num = v => Number(v) || 0;
  return {
    services: opdState.services
      .filter(s => s.programCode || num(s.price) || num(s.commission))
      .map(s => ({ program_code: s.programCode, price: num(s.price), commission: num(s.commission) })),
    sales: opdState.sales
      .filter(opdSaleFilled)
      .map(s => ({
        type: s.type, ...opdSaleProgramFields(s), old_price: num(s.oldPrice), new_price: num(s.newPrice) || (opdRestOnly(s) && !opdSalePick(s) ? num(s.oldPrice) : 0),
        pay_type: s.payType || '', installment_no: s.installmentNo || null,
        commission_base_manual: !!s.commissionBaseManual, commission_note: s.commissionNote || '',
        amount_paid: num(s.amountPaid), commission_base: num(s.commissionBase), commission_pct: num(s.commissionPct), commission_amt: num(s.commissionAmt)
      })),
    supplies: opdState.supplies
      .filter(s => s.productCode)
      .map(s => ({ product_code: s.productCode, qty: num(s.qty), program_code: s.programCode || null }))
  };
}

// ข้อ 7: รายการขายเก็บ "ชื่อโปรแกรม" ไว้แสดง และเก็บรหัสโปรแกรมแยกไว้ข้างหลัง (พนักงานไม่เห็นรหัส)
function opdSaleProgramFields(s) {
  const known = code => {
    const all = [...opdProgramsCache, ...opdState.services, ...(opdState.sharedBillServices || [])];
    const p = all.find(x => (x.code || x.programCode) === code);
    return p ? (p.name || p.programName || '') : '';
  };
  const pick = (value, isFreeText) => {
    const v = String(value || '');
    if (!v || isFreeText || v === 'walkin') return { name: v, code: '' };
    const code = v.replace(/^(shared|svc):/, '');
    const name = known(code);
    return name ? { name, code } : { name: v, code: '' };
  };
  const nw = pick(s.newProgram, s.type === 'product');
  const chain = opdIsChain(s.oldProgram) ? opdChainItem(s.oldProgram) : null;
  const old = chain ? { name: chain.name, code: chain.code } : pick(s.oldProgram, s.oldProgramManual);
  if (opdRestOnly(s)) return { old_program: old.name, old_program_code: old.code, new_program: old.name, new_program_code: old.code };
  return { old_program: old.name, old_program_code: old.code, new_program: nw.name, new_program_code: nw.code };
}

function opdEditSnapshot(hn, customerName, date) {
  const lines = opdLinesPayload();
  const source = document.getElementById('opd-source')?.value || '';
  return { commission: JSON.stringify([hn, customerName, date, source, lines.services, lines.sales]), supplies: JSON.stringify(lines.supplies) };
}

// Edit: each part (ค่ามือ/ค่าคอม, รายการเบิก) is sent only if it changed; the server puts that part back to "รอตรวจสอบ".
// ข้อ 29: ทุกการแก้ไขต้องใส่เหตุผล → มีผลทันที (รายงานรายวันใช้ยอดใหม่) แล้วรอคุณออมอนุมัติ
async function opdSubmitEdit(payload) {
  const em = opdState.editMode;
  const now = opdEditSnapshot(payload.hn, payload.customer_name, payload.date);
  const editCommission = now.commission !== em.snapshot.commission;
  const editSupplies = now.supplies !== em.snapshot.supplies;
  if (!editCommission && !editSupplies && !payload.images.length) { Toast.show('ยังไม่ได้แก้ไขอะไร', 'warning'); return; }
  if (editCommission && em.requestStatus === 'รออนุมัติ') { Toast.show('ค่ามือ/ค่าคอมของใบนี้รอคุณออมอนุมัติอยู่ ตอนนี้แก้ได้เฉพาะรายการเบิกกับเพิ่มรูป', 'error', 6000); return; }
  const full = { ...payload, edit_commission: editCommission, edit_supplies: editSupplies };
  if (em.useRequestFlow !== false) { opdAskEditReason(full); return; }
  const locked = (editCommission && em.commissionLocked) || (editSupplies && em.suppliesLocked);
  if (locked && em.requestStatus !== 'อนุมัติแล้ว') {
    Toast.show('ส่วนที่อนุมัติแล้วต้องกด "ขอแก้ไข" จากหน้าสรุปยอดของฉัน และรอแอดมิน/บัญชีอนุมัติก่อน', 'error', 6000);
    return;
  }
  await DB.editOpdBillSupabase(em.billId, { ...payload, edit_commission: editCommission, edit_supplies: editSupplies });
  const parts = [editCommission ? 'ค่ามือ/ค่าคอม' : '', editSupplies ? 'รายการเบิก' : ''].filter(Boolean).join(' และ ');
  Toast.show(parts ? `บันทึกการแก้ไขแล้ว ✓ — ${parts} กลับเข้าคิวรอตรวจ` : 'เพิ่มรูปแล้ว ✓', 'success', 5000);
  opdState.editMode = null;
  navigate('history');
}

function opdAskEditReason(payload) {
  window._opdPendingEdit = payload;
  openModal(`<div class="modal" style="max-width:460px;"><div class="modal-header"><h3 class="modal-title"><i data-lucide="pencil"></i>เหตุผลที่แก้ไข</h3></div>
    <div class="modal-body">
      <p style="margin:0 0 10px;font-size:.85rem;color:var(--gray-600);">${payload.edit_commission ? 'การแก้ไขมีผลทันที แล้วส่งค่ามือ/ค่าคอมให้คุณออมอนุมัติ — ถ้าไม่อนุมัติ ระบบจะคืนยอดเดิมให้' + (payload.edit_supplies ? ' · รายการเบิกไม่ต้องรออนุมัติ ส่งให้บัญชีตรวจเลย' : '') : 'มีผลทันที ไม่ต้องรออนุมัติ บัญชีจะตรวจรายการเบิกต่อ'}</p>
      <textarea id="opd-edit-reason" class="form-input" rows="3" placeholder="เช่น ใส่ราคาผิด / เลือกโปรแกรมผิด"></textarea>
    </div>
    <div class="modal-footer"><button class="btn btn-ghost" onclick="closeModalDirect()">ยกเลิก</button>
      <button class="btn btn-primary" id="opd-edit-send" onclick="opdSendEdit()"><i data-lucide="send"></i> บันทึกการแก้ไข</button></div></div>`);
  setTimeout(() => document.getElementById('opd-edit-reason')?.focus(), 50);
}

async function opdSendEdit() {
  const reason = (document.getElementById('opd-edit-reason')?.value || '').trim();
  if (!reason) { Toast.show('กรุณาระบุเหตุผลที่แก้ไข', 'error'); return; }
  const em = opdState.editMode, payload = window._opdPendingEdit;
  if (!em || !payload) return;
  const btn = document.getElementById('opd-edit-send');
  if (btn) btn.disabled = true;
  let saved = null;
  try {
    saved = await DB.submitBillEditSupabase(em.billId, payload, reason);
  } catch (e) {
    if (btn) btn.disabled = false;
    if (e && (e.code === 'PGRST202' || /Could not find the function/i.test(e.message || ''))) {
      // ยังไม่ได้ติดตั้ง SQL ไฟล์ 18 → ใช้วิธีแก้แบบเดิม
      closeModalDirect(); em.useRequestFlow = false; await opdSubmitEdit(payload); return;
    }
    const map = { PERIOD_CLOSED: 'รอบค่าคอมนี้ปิดแล้ว แก้ไขไม่ได้', REQUEST_ALREADY_OPEN: 'ค่ามือ/ค่าคอมของใบนี้รอคุณออมอนุมัติอยู่ ตอนนี้แก้ได้เฉพาะรายการเบิกกับเพิ่มรูป' };
    const code = Object.keys(map).find(k => (e.message || '').includes(k));
    Toast.show('บันทึกไม่สำเร็จ: ' + (code ? map[code] : DB.stockErrorText(e)), 'error', 6000);
    return;
  }
  closeModalDirect();
  window._opdPendingEdit = null;
  const wait = !saved || !saved.state || saved.state.request_status === 'รออนุมัติ';
  Toast.show(wait ? 'บันทึกการแก้ไขแล้ว ✓ — รอคุณออมอนุมัติ' : 'บันทึกการแก้ไขแล้ว ✓', 'success', 5000);
  opdState.editMode = null;
  navigate('history');
}

function opdSaveDraft() {
  const btn = document.getElementById('opd-draft-btn');
  let billId, hn, customerName, date, branch;

  if (opdState.isShared) {
    if (!opdState.sharedBillId) { Toast.show('กรุณาเลือกบิลที่ต้องการลงร่วม', 'error'); return; }
    const oldBill = DB.getBillById(opdState.sharedBillId);
    hn = oldBill.hn; customerName = oldBill.customerName; date = oldBill.date; branch = oldBill.branch;
  } else {
    hn           = document.getElementById('opd-hn').value.trim();
    customerName = document.getElementById('opd-customer').value.trim();
    date         = document.getElementById('opd-date').value;
    branch       = currentBranch;
    // For draft, we don't strictly require all fields, but we need at least something to identify it.
    if (!hn && !customerName) { Toast.show('กรุณากรอก HN หรือ ชื่อลูกค้า อย่างน้อย 1 อย่างเพื่อบันทึกร่าง', 'error'); return; }
    if (!date) date = todayISO();
  }

  btn.classList.add('loading'); btn.disabled = true;

  setTimeout(() => {
    if (opdState.billId && !opdState.isShared) {
      // Editing an existing bill (could be an existing draft)
      const b = DB.getBillById(opdState.billId);
      if (b) {
        b.hn = hn;
        b.customerName = customerName;
        b.date = date;
        b.status = 'ฉบับร่าง'; // Set to draft
        b.auditNote = '';
        DB.saveBill(b);
      }
      billId = opdState.billId;

      // Mark old records as superseded
      DB.getBillServices(billId).filter(s => !s.is_superseded).forEach(s => { s.is_superseded = true; DB.saveBillService(s); });
      DB.getBillSales(billId).filter(s => !s.is_superseded).forEach(s => { s.is_superseded = true; DB.saveBillSale(s); });
      DB.getBillSupplies(billId).filter(s => !s.is_superseded).forEach(s => { s.is_superseded = true; DB.saveBillSupply(s); });
      
      // Remove old images
      if (DB.getBillImages && DB.deleteBillImage) {
        const oldImgs = DB.getBillImages(billId);
        oldImgs.forEach(img => DB.deleteBillImage(img.id));
      }

      // Remove old stock logs tied to this bill (Draft shouldn't have stock logs, but just in case)
      if (DB._get && DB._set) {
        let slogs = DB._get('stock_logs') || [];
        slogs = slogs.filter(l => l.opdBillId !== billId);
        DB._set('stock_logs', slogs);
      }
    } else {
      // Create new draft
      const payload = { hn, customerName, date, branch, createdBy: currentUser.id, status: 'ฉบับร่าง' };
      if (opdState.isShared) payload.parentBillId = opdState.sharedBillId;
      const bill = DB.saveBill(payload);
      billId = bill.id;
    }

    opdState.services.forEach(s => {
      if (!s.programCode && !s.price) return;
      DB.saveBillService({ billId, programCode: s.programCode, programName: s.programName, price: s.price, commission: s.commission, createdBy: currentUser.id, is_superseded: false });
    });

    opdState.sales.forEach(s => {
      if (!s.newProgram && !s.newPrice) return;
      DB.saveBillSale({ 
        billId, type: s.type, 
        oldProgram: s.oldProgram, oldPrice: s.oldPrice, 
        newProgram: s.newProgram, newPrice: s.newPrice, 
        payType: s.payType, installmentNo: s.installmentNo, amountPaid: s.amountPaid, 
        commissionBase: s.commissionBase, commissionBaseManual: s.commissionBaseManual, commissionNote: s.commissionNote,
        commissionPct: s.commissionPct, commissionAmt: s.commissionAmt, 
        createdBy: currentUser.id, is_superseded: false 
      });
    });

    opdState.supplies.forEach(s => {
      if (!s.productCode) return;
      DB.saveBillSupply({ billId, productCode: s.productCode, productName: s.productName, qty: s.qty, unit: s.unit, createdBy: currentUser.id, is_superseded: false });
      // Note: We DO NOT auto-create stock logs for drafts. Stock logs are only created upon actual submission.
    });

    opdState.photos.forEach(p => {
      DB.saveBillImage({ billId, name: p.name, data: p.data });
    });

    btn.classList.remove('loading'); btn.disabled = false;
    Toast.show('บันทึกร่างเรียบร้อย สามารถเรียกดูและทำรายการต่อได้ที่หน้า "ประวัติบิลของฉัน"', 'success', 4000);
    opdReset();
    
    // Redirect to history tab to show the draft
    if (typeof navigate === 'function') navigate('history');
  }, 400);
}

function opdReset() {
  opdPickState = { key: '', rows: null };
  opdState = { billId: null, isShared: false, sharedBillId: null, sharedBillServices: [], linkedDepositId: null, photos: [], services: [], sales: [], supplies: [] };
  renderOPD(document.getElementById('page-content'));
}

// ── Edit Bill Mode ──────────────────────────────────────────
// Open a saved bill in the OPD form. Only the viewer's own lines are loaded; the server enforces the same rule.
async function opdEditBill(billId) {
  const detail = await DB.getBillDetailSupabase(billId);
  if (!detail || !detail.bill) { Toast.show('โหลดบิลไม่สำเร็จ กรุณาลองใหม่', 'error'); return; }
  const mine = x => !x.created_by || x.created_by === currentUser.id;
  const listed = ((typeof historyRemote !== 'undefined' && historyRemote && historyRemote.bills) || []).find(b => b.id === billId) || {};
  const es = listed.editState || {};
  const uid = p => p + Date.now() + Math.random().toString(36).slice(2, 7);
  const services = (detail.services || []).filter(mine).map(s => ({ id: uid('s_'), programCode: s.program_code || '', programName: s.program_name || '', price: Number(s.price) || 0, commission: Number(s.commission) || 0 }));
  // บริการเดิมที่ไม่มีของเบิกอยู่แล้ว แก้บิลได้โดยไม่ต้องใส่ของเพิ่ม
  const ownSupplies = (detail.supplies || []).filter(mine);
  services.forEach(s => { s.noSupply = !ownSupplies.some(x => (x.program_code || (services[0] || {}).programCode) === s.programCode); });
  const firstProgram = services[0] ? services[0].programCode : '';
  window._editingOpdState = {
    billId: null, isShared: false, sharedBillId: null, linkedDepositId: null, photos: [],
    // Programs recorded by others on this bill can still be chosen for supplies.
    sharedBillServices: (detail.services || []).filter(s => !mine(s)).map(s => ({ programCode: s.program_code, programName: s.program_name, price: s.price })),
    services,
    sales: (detail.sales || []).filter(mine).map(s => ({
      id: uid('sale_'), type: String(s.sale_type || '').toLowerCase(), oldProgram: s.old_program_code || s.old_program_name || '', oldProgramManual: false, oldPrice: Number(s.old_price) || 0,
      newProgram: s.new_program_code || s.new_program_name || '', newPrice: Number(s.new_price) || 0, payType: s.pay_type || 'จ่ายเต็ม', installmentNo: s.installment_no || '',
      amountPaid: Number(s.amount_paid) || 0, commissionBase: Number(s.commission_base) || 0, commissionBaseManual: !!s.commission_base_manual,
      commissionNote: s.commission_note || '', commissionPct: Number(s.commission_pct) || 0, commissionAmt: Number(s.commission_amt) || 0 })),
    supplies: (detail.supplies || []).filter(mine).map(s => ({ id: uid('sup_'), programCode: s.program_code || firstProgram, programName: s.program_name || '',
      productCode: s.product_code, productName: s.product_name, qty: Number(s.qty) || 0, unit: s.unit || '' })),
    editMode: { billId, isOwner: detail.bill.created_by === currentUser.id, commissionLocked: !!es.commission_locked, suppliesLocked: !!es.supplies_locked,
      requestStatus: es.request_status || null, existingPhotos: (detail.images || []).length,
      header: { hn: detail.bill.hn || '', customerName: detail.bill.customer_name || '', date: String(detail.bill.bill_date || '').slice(0, 10),
        customerSource: detail.bill.customer_source || '' } }
  };
  navigate('opd');
}

// Called at the end of rendering the OPD page when a bill is being edited.
function opdApplyEditMode() {
  const em = opdState.editMode; if (!em) return;
  const set = (id, v) => { const el = document.getElementById(id); if (el) { el.value = v; if (!em.isOwner) el.disabled = true; } };
  set('opd-hn', em.header.hn); set('opd-customer', em.header.customerName); set('opd-date', em.header.date);
  // ระบบไม่ได้ส่ง "ลูกค้ามาจาก" ของเดิมกลับมา: ไม่เลือกใหม่ = คงของเดิม (เดิมถูกทับเป็น Walk-in)
  if (em.header.customerSource) opdSetSource(em.header.customerSource);
  else document.getElementById('opd-source')?.insertAdjacentHTML('afterbegin', '<option value="" selected>ไม่เปลี่ยน (ตามที่ส่งไว้)</option>');
  // รายการขายเดิมเก็บเป็นชื่อโปรแกรม → จับคู่กลับเป็นรหัสให้ช่องเลือกแสดงถูก
  const codeOf = v => { const p = opdProgramsCache.find(x => x.code === v) || opdProgramsCache.find(x => x.name === v); return p ? p.code : ''; };
  opdState.sales.forEach(s => {
    if (s.type !== 'product') s.newProgram = codeOf(s.newProgram) || s.newProgram;
    if (s.oldProgram && s.oldProgram !== 'walkin') { const c = codeOf(s.oldProgram); if (c) s.oldProgram = c; else s.oldProgramManual = true; }
  });
  const src = document.getElementById('opd-source'); if (src && !em.isOwner) src.disabled = true;
  document.querySelectorAll('input[name="bill-mode"]').forEach(r => { r.disabled = true; r.closest('label')?.style.setProperty('display', 'none'); });
  document.getElementById('opd-draft-btn')?.remove();
  const btn = document.getElementById('opd-submit-btn'); if (btn) btn.innerHTML = '<i data-lucide="save"></i> บันทึกการแก้ไข';
  const partText = (locked) => locked
    ? (em.requestStatus === 'อนุมัติแล้ว' ? '<b style="color:var(--green-600);">อนุมัติแล้ว — ได้รับอนุญาตให้แก้</b>' : '<b>อนุมัติแล้ว — ต้องขอแก้ไขก่อน</b>')
    : 'ยังไม่อนุมัติ — แก้ได้เลย';
  const banner = document.createElement('div');
  banner.className = 'alert-box alert-warning'; banner.style.marginBottom = '16px';
  banner.innerHTML = `<i data-lucide="pencil"></i><span>กำลังแก้ไขบิล <strong>${em.header.hn}</strong> — ${em.header.customerName}<br>
    ${em.useRequestFlow === false ? `ค่ามือ/ค่าคอม: ${partText(em.commissionLocked)} · รายการเบิก: ${partText(em.suppliesLocked)}<br>`
      : (em.requestStatus === 'รออนุมัติ' ? 'ค่ามือ/ค่าคอมรอคุณออมอนุมัติอยู่ ตอนนี้แก้ได้เฉพาะรายการเบิกกับเพิ่มรูป<br>' : 'แก้แล้วกดบันทึก ระบบจะถามเหตุผล — ข้อมูลใหม่มีผลทันที · แก้ค่ามือ/ค่าคอมต้องรอคุณออมอนุมัติ แก้รายการเบิกหรือเพิ่มรูปไม่ต้องรอ<br>')}
    ส่วนที่แก้จะกลับไปรอตรวจใหม่ ส่วนที่ไม่แก้คงสถานะเดิม · รูปเดิม ${em.existingPhotos} รูปยังอยู่ ถ่ายเพิ่มได้
    <br><button class="btn btn-ghost btn-sm" data-view-ok style="margin-top:6px;" onclick="opdReset();navigate('history')">ยกเลิกการแก้ไข</button></span>`;
  const form = document.getElementById('opd-form'); if (form) form.insertBefore(banner, form.firstChild);
  ['services', 'sales', 'supplies'].forEach(id => document.getElementById(id + '-body')?.classList.remove('collapsed'));
  opdRenderServices(); opdRenderSales(); opdRenderSupplies(); // ของเดิมต้องขึ้นให้แก้ ไม่งั้นพนักงานกรอกซ้ำ
  em.snapshot = opdEditSnapshot(em.header.hn, em.header.customerName, em.header.date);
  lucide.createIcons();
}

