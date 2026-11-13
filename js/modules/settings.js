/**
 * ARANA Staff — เมนูตั้งค่า (ผู้ดูแลระบบ + บัญชี) — ข้อ 11, 12, 30 และปิดรอบค่าคอม (ข้อ 29)
 * ค่าที่ตั้งไว้โหลดครั้งเดียวตอนเข้าระบบ แล้วฟอร์ม OPD / มัดจำ อ่านจาก appSettings
 */

const APP_SETTINGS_DEFAULT = {
  // crm (คุณออม 14/11, SQL ไฟล์ 32): CRM ปิดคอร์สทางโทรศัพท์ — ค่าเดียว ได้ 2 รอบ (ตอนมัดจำ + ตอนจ่ายส่วนที่เหลือ)
  commission_pcts: { frontdesk: [0, 0.5, 0.65, 0.75, 1, 1.3, 1.5, 2, 2.5, 3, 5], admin: [0, 0.5, 0.65, 0.75, 1, 1.3, 1.5, 2, 2.5, 3, 5], product_pct: 5, product_pcts: [5], crm: [1.5] },
  channels: ['หน้าร้าน', 'LINE', 'Facebook', 'Instagram', 'TikTok', 'Live สด', 'โทรศัพท์', 'อื่นๆ'],
  // ข้อ 32: กติกาค่าคอมปิดจากแชท
  chat_commission: { tiers: [{ max: 500, amount: 199 }, { max: 999.99, amount: 499 }, { max: null, amount: 1000 }], surgery_amount: 1999,
    admin_pct: 3, admin_live_pct: 1, admin_appt_pct: 1, store_deposit_pct: 1, store_rest_pct: 1, store_appt_pct: 0.5 },
  notify_admin_tag: '',
  notify_templates: {}, // รูปแบบข้อความที่ตั้งเอง (SQL ไฟล์ 23) — ว่าง = ใช้ค่าเดิม
  // แจ้งสต๊อกเข้ากลุ่ม LINE (คุณออม 14/11, SQL ไฟล์ 31)
  //   mode_a = ระบบส่งเอง: ข้อความสั้นตามเวลาที่ตั้ง (เฉพาะใบใหม่ตั้งแต่รอบก่อน) + สรุปรายละเอียด 23:30
  //   mode_b = พนักงานกดแชร์ทีละใบหลังบันทึก (แบบเดิม)
  //   one_message = รวมทุกสาขาเป็นข้อความเดียวต่อกลุ่ม (ประหยัดโควต้า LINE)
  stock_line_notice: { mode_a: true, times: ['12:00', '17:00'], mode_b: true, one_message: false }
};
// แบบ B (ปุ่มแชร์ทีละใบ) เปิดอยู่ไหม — ฟอร์มสต๊อกเรียกก่อนเปิดปุ่มแชร์
function stockNoticeModeB() {
  const s = (typeof appSettings !== 'undefined' && appSettings && appSettings.stock_line_notice) || APP_SETTINGS_DEFAULT.stock_line_notice;
  return s.mode_b !== false;
}
let appSettings = JSON.parse(JSON.stringify(APP_SETTINGS_DEFAULT));

async function loadAppSettings() {
  const s = await DB.getAppSettingsSupabase();
  appSettings = JSON.parse(JSON.stringify(APP_SETTINGS_DEFAULT));
  if (s && typeof s === 'object') {
    if (s.commission_pcts) appSettings.commission_pcts = { ...appSettings.commission_pcts, ...s.commission_pcts };
    if (!Array.isArray(appSettings.commission_pcts.product_pcts) || !appSettings.commission_pcts.product_pcts.length)
      appSettings.commission_pcts.product_pcts = [Number(appSettings.commission_pcts.product_pct) || 5];
    if (!Array.isArray(appSettings.commission_pcts.crm) || !appSettings.commission_pcts.crm.length)
      appSettings.commission_pcts.crm = [...APP_SETTINGS_DEFAULT.commission_pcts.crm];   // (คุณออม 14/11)
    if (Array.isArray(s.channels) && s.channels.length) appSettings.channels = s.channels;
    if (s.chat_commission && typeof s.chat_commission === 'object') appSettings.chat_commission = { ...appSettings.chat_commission, ...s.chat_commission };
    if (typeof s.notify_admin_tag === 'string') appSettings.notify_admin_tag = s.notify_admin_tag;
    if (s.notify_templates && typeof s.notify_templates === 'object' && !Array.isArray(s.notify_templates)) appSettings.notify_templates = s.notify_templates;
    if (s.stock_line_notice && typeof s.stock_line_notice === 'object' && !Array.isArray(s.stock_line_notice)) {
      appSettings.stock_line_notice = { ...appSettings.stock_line_notice, ...s.stock_line_notice };
      if (!Array.isArray(appSettings.stock_line_notice.times)) appSettings.stock_line_notice.times = [];
    }
  }
}

// ค่าคอมปิดจากแชท (เหมือนที่ฐานข้อมูลคิด — ฐานข้อมูลคิดซ้ำอีกครั้งตอนบันทึก)
function chatDepositTier(price, surgery) {
  const r = appSettings.chat_commission;
  if (surgery) return Number(r.surgery_amount) || 1999;
  if (!(Number(price) > 0)) return null;
  const tiers = [...(r.tiers || [])].sort((a, b) => (a.max == null ? 1e15 : a.max) - (b.max == null ? 1e15 : b.max));
  const t = tiers.find(x => x.max == null || Number(price) <= Number(x.max));
  return t ? Number(t.amount) : null;
}
// CRM (คุณออม 14/11): สิทธิ์แอดมินออนไลน์ + ตำแหน่ง "CRM" จาก ERP — ฐานข้อมูลตัดสินแบบเดียวกัน (SQL ไฟล์ 32 private.is_crm_closer)
function isCrmCloser(user) {
  const u = user || (typeof currentUser !== 'undefined' ? currentUser : null);
  return !!u && u.role === 'OnlineSales' && String(u.position || '').trim().toUpperCase() === 'CRM';
}
// % CRM ที่ใช้: ตัวแรกของกลุ่ม CRM (ตั้งได้ค่าเดียว) · ยังไม่ตั้ง = 1.5
function crmCommissionPct() {
  const list = appSettings.commission_pcts && appSettings.commission_pcts.crm;
  const v = Array.isArray(list) ? Number(list[0]) : NaN;
  return Number.isFinite(v) && v >= 0 ? v : APP_SETTINGS_DEFAULT.commission_pcts.crm[0];
}
function chatDepositCommission({ role, channel, price, amount, surgery, crm }) {
  const r = appSettings.chat_commission;
  if (crm) {   // (คุณออม 14/11) CRM: % CRM ของยอดมัดจำที่รับจริง ไม่ใช้มัดจำตามกติกา
    const pct = crmCommissionPct();
    return { pct, base: Number(amount) || 0, amt: roundCommission(Number(amount) || 0, pct), tier: null, closer: 'CRM' };
  }
  if (role === 'OnlineSales') {
    const pct = channel === 'Live สด' ? Number(r.admin_live_pct) : Number(r.admin_pct);
    const tier = chatDepositTier(price, surgery);
    const base = tier == null ? Number(amount) || 0 : Math.min(Number(amount) || 0, tier);
    return { pct, base, amt: roundCommission(base, pct), tier, closer: 'แอดมิน' };
  }
  const pct = Number(r.store_deposit_pct);
  return { pct, base: Number(amount) || 0, amt: roundCommission(Number(amount) || 0, pct), tier: null, closer: 'หน้าร้าน' };
}

// แอดมินออนไลน์ใช้ชุด % ของแอดมิน คนอื่นใช้ชุดหน้าร้าน
function commissionPctList(role) {
  const p = appSettings.commission_pcts || {};
  const list = (role || currentUser?.role) === 'OnlineSales' ? p.admin : p.frontdesk;
  return Array.isArray(list) && list.length ? list : APP_SETTINGS_DEFAULT.commission_pcts.frontdesk;
}
// ขายสินค้า: มีได้หลาย % (คุณออม 22/10) — ตัวแรกเป็นค่าเริ่มต้น
function productCommissionPcts() {
  const p = appSettings.commission_pcts || {};
  const list = Array.isArray(p.product_pcts) && p.product_pcts.length ? p.product_pcts : [Number.isFinite(Number(p.product_pct)) ? Number(p.product_pct) : 5];
  return list.map(Number).filter(v => Number.isFinite(v) && v >= 0);
}
function productCommissionPct() {
  const list = productCommissionPcts(), def = Number(appSettings.commission_pcts?.product_pct);
  return list.includes(def) ? def : (list[0] ?? 5);
}
function salesChannels() { return appSettings.channels || APP_SETTINGS_DEFAULT.channels; }

// ── หน้าตั้งค่า ─────────────────────────────────────────────
let setTab = 'pct';
let setDraft = null;
const setEsc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function renderSettings(container) {
  container.innerHTML = '<div class="loading-placeholder"><div class="spinner"></div></div>';
  await loadAppSettings();
  setDraft = JSON.parse(JSON.stringify(appSettings));
  const tabs = [['pct', 'percent', '% ค่าคอม'], ['channels', 'megaphone', 'ช่องทาง'], ['chat', 'message-circle', 'ค่าคอมปิดแชท + แจ้งเตือน'], ['accounts', 'landmark', 'บัญชีรับเงินโอน']];
  if (currentUser.role === 'Admin') tabs.push(['period', 'lock', 'ปิดรอบค่าคอม']);
  if (currentUser.role === 'Admin') tabs.push(['sheet', 'table', 'สำเนาเข้ากูเกิ้ลชีต']);   // (คุณออม 14/11, SQL ไฟล์ 34)
  if (!tabs.some(t => t[0] === setTab)) setTab = 'pct';
  container.innerHTML = `
    <div class="tab-bar">
      ${tabs.map(([k, icon, label]) => `<button class="tab-btn ${setTab === k ? 'active' : ''}" id="set-tab-${k}" onclick="setSwitch('${k}')"><i data-lucide="${icon}"></i>${label}</button>`).join('')}
    </div>
    <div id="set-body"></div>`;
  setRender();
}

function setSwitch(tab) {
  setTab = tab;
  document.querySelectorAll('[id^="set-tab-"]').forEach(b => b.classList.toggle('active', b.id === 'set-tab-' + tab));
  setRender();
}

function setRender() {
  const body = document.getElementById('set-body');
  if (!body) return;
  if (setTab === 'pct') body.innerHTML = setPctHtml();
  else if (setTab === 'channels') body.innerHTML = setChannelsHtml();
  else if (setTab === 'chat') body.innerHTML = setChatHtml();
  else if (setTab === 'accounts') { body.innerHTML = '<div class="glass-card"><div id="set-accounts"><div class="loading-placeholder"><div class="spinner"></div></div></div></div>'; setLoadAccounts(); }
  else if (setTab === 'period') { body.innerHTML = '<div class="glass-card" id="set-period"><div class="loading-placeholder"><div class="spinner"></div></div></div>'; setLoadPeriod(); }
  else if (setTab === 'sheet') { body.innerHTML = '<div class="glass-card" id="set-sheet"><div class="loading-placeholder"><div class="spinner"></div></div></div>'; setLoadSheetMirror(); }
  lucide.createIcons();
}

// ── % ค่าคอม ──
function setChips(list, onRemove) {
  return `<div class="set-chips">${list.map((v, i) => `<span class="set-chip">${setEsc(v)}<button type="button" title="ลบ" onclick="${onRemove}(${i})">×</button></span>`).join('') || '<span style="color:var(--gray-400);font-size:.85rem;">ยังไม่มีรายการ</span>'}</div>`;
}
function setPctHtml() {
  const p = setDraft.commission_pcts;
  const group = (key, title, hint) => `
    <div class="glass-card" style="margin-bottom:14px;">
      <div class="section-title" style="margin-bottom:4px;">${title}</div>
      <p style="font-size:.8rem;color:var(--gray-500);margin:0 0 10px;">${hint}</p>
      ${setChips(p[key].map(x => x + '%'), `setPctRemove_${key}`)}
      <div class="set-add-row"><input type="number" class="form-input" id="set-pct-new-${key}" min="0" max="100" step="0.01" placeholder="เช่น 1.5" onkeydown="if(event.key==='Enter')setPctAdd('${key}')" />
        <button class="btn btn-ghost btn-sm" onclick="setPctAdd('${key}')"><i data-lucide="plus"></i> เพิ่ม</button></div>
    </div>`;
  return group('frontdesk', 'ตัวเลือก % ค่าคอม — พนักงานหน้าร้าน', 'ใช้ในฟอร์ม OPD (อัพเซล/ขายเพิ่ม) และฟอร์มมัดจำของพนักงานหน้าร้าน')
    + group('admin', 'ตัวเลือก % ค่าคอม — แอดมินออนไลน์', 'ใช้ในฟอร์มมัดจำของแอดมินออนไลน์')
    // (คุณออม 14/11) CRM ใส่ได้ค่าเดียว — เพิ่มค่าใหม่ = แทนค่าเดิม · ต้องรัน SQL ไฟล์ 32 ฐานข้อมูลถึงจะคิดตามค่านี้
    + group('crm', 'CRM (ปิดคอร์สทางโทรศัพท์)', 'ใช้เมื่อ CRM โทรปิดคอร์ส/โปรแกรมได้ (บันทึกที่หน้า "มัดจำทางแชท") — ได้ 2 รอบ: ตอนลูกค้ามัดจำ ได้ตามยอดมัดจำ · ตอนลูกค้าเข้าใช้บริการและจ่ายส่วนที่เหลือ ได้เพิ่มตามยอดส่วนที่เหลือ (เช่น 1.5%: มัดจำ 2,000 ได้ 30 · จ่ายที่เหลือ 18,000 ได้อีก 270) — ใส่ได้ค่าเดียว')
    + group('product_pcts', 'ตัวเลือก % ค่าคอม — ขายสินค้า', 'ใช้กับรายการ "ขายสินค้า" ในฟอร์ม OPD — ถ้ามีตัวเลือกเดียว ระบบใส่ให้เอง พนักงานเปลี่ยนไม่ได้')
    + `<div class="set-save-row"><button class="btn btn-primary" id="set-save-btn" onclick="setSave('commission_pcts')"><i data-lucide="save"></i> บันทึก % ค่าคอม</button></div>`;
}
function setPctAdd(key) {
  const el = document.getElementById('set-pct-new-' + key);
  const v = Math.round(Number(el?.value) * 100) / 100;
  if (el?.value === '' || !Number.isFinite(v) || v < 0 || v > 100) { Toast.show('กรุณากรอกตัวเลข 0–100', 'error'); return; }
  if (key === 'crm') { setDraft.commission_pcts.crm = [v]; setRender(); return; }   // (คุณออม 14/11) CRM ค่าเดียว
  const list = setDraft.commission_pcts[key];
  if (!list.includes(v)) list.push(v);
  list.sort((a, b) => a - b);
  setRender();
}
function setPctRemove_frontdesk(i) { setDraft.commission_pcts.frontdesk.splice(i, 1); setRender(); }
function setPctRemove_admin(i) { setDraft.commission_pcts.admin.splice(i, 1); setRender(); }
function setPctRemove_product_pcts(i) { setDraft.commission_pcts.product_pcts.splice(i, 1); setRender(); }
function setPctRemove_crm(i) { setDraft.commission_pcts.crm.splice(i, 1); setRender(); }

// ── ช่องทาง ──
function setChannelsHtml() {
  return `<div class="glass-card" style="margin-bottom:14px;">
      <div class="section-title" style="margin-bottom:4px;">ช่องทางที่ลูกค้าเข้ามา / ปิดยอด</div>
      <p style="font-size:.8rem;color:var(--gray-500);margin:0 0 10px;">ใช้ในฟอร์มมัดจำ (ช่องทางที่ปิดยอด) — ลบออกแล้ว ยอดเก่ายังแสดงชื่อช่องทางเดิม</p>
      ${setChips(setDraft.channels, 'setChannelRemove')}
      <div class="set-add-row"><input type="text" class="form-input" id="set-channel-new" maxlength="40" placeholder="เช่น Live สด" onkeydown="if(event.key==='Enter')setChannelAdd()" />
        <button class="btn btn-ghost btn-sm" onclick="setChannelAdd()"><i data-lucide="plus"></i> เพิ่ม</button></div>
    </div>
    <div class="set-save-row"><button class="btn btn-primary" id="set-save-btn" onclick="setSave('channels')"><i data-lucide="save"></i> บันทึกช่องทาง</button></div>`;
}
function setChannelAdd() {
  const v = (document.getElementById('set-channel-new')?.value || '').trim();
  if (!v) return;
  if (!setDraft.channels.includes(v)) setDraft.channels.push(v);
  setRender();
  document.getElementById('set-channel-new')?.focus();
}
function setChannelRemove(i) { setDraft.channels.splice(i, 1); setRender(); }

// ── ค่าคอมปิดจากแชท (ข้อ 32) + แท็กใน Telegram (ข้อ 29) ──
function setChatHtml() {
  const r = setDraft.chat_commission;
  const num = (key, label, suffix = '%') => `<div class="form-group"><label class="form-label">${label}</label>
      <div class="set-add-row"><input type="number" class="form-input" min="0" step="0.01" value="${Number(r[key])}" oninput="setDraft.chat_commission.${key}=Number(this.value)" /><span>${suffix}</span></div></div>`;
  return `<div class="glass-card" style="margin-bottom:14px;">
      <div class="section-title" style="margin-bottom:4px;">มัดจำตามกติกา (ตามราคาโปรแกรม)</div>
      <p style="font-size:.8rem;color:var(--gray-500);margin:0 0 10px;">ค่าคอมแอดมินคิดจาก "ยอดมัดจำตามกติกา" = น้อยกว่าระหว่างยอดที่โอนจริงกับยอดในตารางนี้</p>
      <div class="table-wrap"><table><thead><tr><th>ราคาโปรแกรมไม่เกิน (บาท)</th><th>มัดจำตามกติกา (บาท)</th><th></th></tr></thead><tbody>
        ${r.tiers.map((t, i) => `<tr>
          <td><input type="number" class="form-input" min="0" step="0.01" value="${t.max ?? ''}" placeholder="ขึ้นไป (ไม่จำกัด)" oninput="setDraft.chat_commission.tiers[${i}].max=this.value===''?null:Number(this.value)" /></td>
          <td><input type="number" class="form-input" min="0" step="1" value="${Number(t.amount)}" oninput="setDraft.chat_commission.tiers[${i}].amount=Number(this.value)" /></td>
          <td><button class="btn btn-ghost btn-sm" ${r.tiers.length > 1 ? '' : 'disabled'} onclick="setDraft.chat_commission.tiers.splice(${i},1);setRender()">ลบ</button></td></tr>`).join('')}
      </tbody></table></div>
      <button class="btn btn-ghost btn-sm" style="margin-top:8px;" onclick="setDraft.chat_commission.tiers.push({max:null,amount:0});setRender()"><i data-lucide="plus"></i> เพิ่มช่วงราคา</button>
      <div class="form-row" style="margin-top:12px;">${num('surgery_amount', 'ศัลยกรรม: มัดจำตามกติกา', 'บาท')}</div>
    </div>
    <div class="glass-card" style="margin-bottom:14px;">
      <div class="section-title" style="margin-bottom:8px;">% ค่าคอมปิดจากแชท</div>
      <div class="form-row">${num('admin_pct', 'แอดมินออนไลน์ — มัดจำปกติ')}${num('admin_live_pct', 'แอดมินออนไลน์ — มัดจำจาก Live สด')}</div>
      <div class="form-row">${num('admin_appt_pct', 'แอดมินออนไลน์ — นัดไม่วางมัดจำ (ของยอดที่จ่ายตอนมา)')}${num('store_deposit_pct', 'หน้าร้าน — ของยอดมัดจำ')}</div>
      <div class="form-row">${num('store_rest_pct', 'หน้าร้าน — ของยอดที่จ่ายตอนลูกค้ามา (มีมัดจำ)')}${num('store_appt_pct', 'หน้าร้าน — นัดไม่วางมัดจำ (ของยอดที่จ่ายตอนมา)')}</div>
      <div class="set-save-row"><button class="btn btn-primary" id="set-save-btn" onclick="setSave('chat_commission')"><i data-lucide="save"></i> บันทึกกติกา</button></div>
    </div>
    <div class="glass-card">
      <div class="section-title" style="margin-bottom:4px;">แท็กคุณออมใน Telegram</div>
      <p style="font-size:.8rem;color:var(--gray-500);margin:0 0 10px;">ใส่ชื่อผู้ใช้ Telegram (ขึ้นต้นด้วย @) — ข้อความ "[ขอแก้ไขรายการ]" จะแท็กชื่อนี้</p>
      <div class="set-add-row"><input type="text" class="form-input" id="set-tag" value="${setEsc(setDraft.notify_admin_tag || '')}" placeholder="@username" oninput="setDraft.notify_admin_tag=this.value.trim()" />
        <button class="btn btn-primary btn-sm" onclick="setSave('notify_admin_tag')">บันทึก</button></div>
    </div>
    ${setStockNoticeHtml()}`;
}

// ── แจ้งสต๊อกเข้ากลุ่ม LINE (คุณออม 14/11, SQL ไฟล์ 31) ──
function setStockNoticeHtml() {
  const s = setDraft.stock_line_notice || (setDraft.stock_line_notice = JSON.parse(JSON.stringify(APP_SETTINGS_DEFAULT.stock_line_notice)));
  const tog = (key, label, hint) => `<label class="rds-set-toggle"><input type="checkbox" ${s[key] ? 'checked' : ''} onchange="setDraft.stock_line_notice.${key}=this.checked;setRender()" />
      <span><b>${label}</b><br><small>${hint}</small></span></label>`;
  const sample = typeof stockShortNoticeText === 'function' ? stockShortNoticeText(STOCK_SHORT_SAMPLE) : '';
  return `<div class="glass-card" style="margin-top:14px;">
      <div class="section-title" style="margin-bottom:4px;">แจ้งสต๊อกเข้ากลุ่ม LINE</div>
      <p style="font-size:.8rem;color:var(--gray-500);margin:0 0 10px;">เลือกได้ทั้ง 2 แบบพร้อมกัน · กลุ่มเบิก (เบิกใช้ + โอนออก) และกลุ่มรับเข้า (รับเข้า + รับโอน) ใช้กลุ่มเดียวกับสรุปสต๊อก 23:30</p>
      ${tog('mode_a', 'แบบ A — ระบบส่งเอง', 'ข้อความสั้นตามเวลาด้านล่าง (บอกเฉพาะใบใหม่ตั้งแต่รอบก่อน แยกสาขา) + สรุปรายละเอียดทุกคืน 23:30')}
      <div style="margin:4px 0 12px 28px;${s.mode_a ? '' : 'opacity:.5;'}">
        <div style="font-size:.8rem;color:var(--gray-600);margin-bottom:6px;">เวลาส่งข้อความสั้น (เวลาไทย)</div>
        ${setChips(s.times || [], 'setStockTimeRemove')}
        <div class="set-add-row"><input type="time" class="form-input" id="set-stock-time" style="max-width:140px;" />
          <button class="btn btn-ghost btn-sm" onclick="setStockTimeAdd()"><i data-lucide="plus"></i> เพิ่มเวลา</button></div>
        ${tog('one_message', 'รวมทุกสาขาเป็นข้อความเดียว', 'ประหยัดโควต้า LINE (ฟรีเดือนละประมาณ 200 ข้อความต่อกลุ่ม) — ใกล้หมดโควต้า ระบบงดข้อความสั้นก่อน สรุป 23:30 ยังส่ง')}
      </div>
      ${tog('mode_b', 'แบบ B — พนักงานกดแชร์ทีละใบ', 'หลังบันทึกเบิก/รับ/โอน/รับโอน ขึ้นปุ่มแชร์เข้ากลุ่ม LINE ของสาขา (แบบเดิม)')}
      ${sample ? `<div style="font-size:.8rem;color:var(--gray-600);margin:12px 0 4px;">ตัวอย่างข้อความสั้น</div><pre class="rds-notice-sample">${setEsc(sample)}</pre>` : ''}
      <div class="set-save-row"><button class="btn btn-primary" id="set-save-btn-stock" onclick="setSave('stock_line_notice')"><i data-lucide="save"></i> บันทึกการแจ้งสต๊อก</button></div>
    </div>`;
}
function setStockTimeAdd() {
  const v = (document.getElementById('set-stock-time')?.value || '').slice(0, 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) { Toast.show('กรุณาเลือกเวลา', 'error'); return; }
  const list = setDraft.stock_line_notice.times;
  if (!list.includes(v)) list.push(v);
  list.sort();
  setRender();
}
function setStockTimeRemove(i) { setDraft.stock_line_notice.times.splice(i, 1); setRender(); }

async function setSave(key) {
  const value = setDraft[key];
  if (key === 'channels' && !value.length) { Toast.show('ต้องมีช่องทางอย่างน้อย 1 รายการ', 'error'); return; }
  if (key === 'commission_pcts' && (!value.frontdesk.length || !value.admin.length || !value.product_pcts.length || !(value.crm || []).length)) { Toast.show('แต่ละกลุ่มต้องมี % อย่างน้อย 1 ตัวเลือก', 'error'); return; }
  if (key === 'commission_pcts' && !value.product_pcts.includes(Number(value.product_pct))) value.product_pct = value.product_pcts[0];
  if (key === 'chat_commission' && value.tiers.some(t => !(Number(t.amount) > 0))) { Toast.show('มัดจำตามกติกาแต่ละช่วงต้องมากกว่า 0', 'error'); return; }
  if (key === 'notify_admin_tag' && value && !String(value).startsWith('@')) { Toast.show('ชื่อผู้ใช้ Telegram ต้องขึ้นต้นด้วย @', 'error'); return; }
  if (key === 'stock_line_notice') {
    value.times = [...new Set((value.times || []).filter(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)))].sort();
    if (value.mode_a && !value.times.length) { Toast.show('แบบ A ต้องมีเวลาส่งอย่างน้อย 1 เวลา', 'error'); return; }
    if (value.times.length > 6) { Toast.show('ตั้งเวลาได้ไม่เกิน 6 เวลา (โควต้า LINE จำกัด)', 'error'); return; }
    if (value.times.some(t => t >= '23:00')) { Toast.show('เวลาข้อความสั้นต้องก่อน 23:00 (23:30 เป็นสรุปทั้งวัน)', 'error'); return; }
  }
  const btn = document.getElementById(key === 'stock_line_notice' ? 'set-save-btn-stock' : 'set-save-btn');
  if (btn) btn.disabled = true;
  try {
    await DB.saveAppSettingSupabase(key, value);
    appSettings[key] = JSON.parse(JSON.stringify(value));
    Toast.show('บันทึกแล้ว ✓ ฟอร์มจะใช้ค่าใหม่ทันที', 'success');
  } catch (e) {
    Toast.show('บันทึกไม่สำเร็จ: ' + (/Could not find the function|PGRST202/.test(e.message || '') ? 'ยังไม่ได้ติดตั้งฐานข้อมูลรอบ 2 (SQL ไฟล์ 18)'
      : key === 'stock_line_notice' && /UNKNOWN_SETTING/.test((e.message || '') + (e.hint || '')) ? 'ต้องรัน SQL ไฟล์ 31 ก่อน' : (e.hint || e.message || e)), 'error', 6000);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ── บัญชีรับเงินโอน (ใช้ตัวจัดการเดิมจาก deposit-layout.js) ──
async function setLoadAccounts() {
  await depLoadAccounts();
  const box = document.getElementById('set-accounts');
  if (!box) return;
  depManageAccounts();
}

// ── ปิดรอบค่าคอม 26–25 (ผู้ดูแลระบบ) ──
const setThaiDate = d => { if (!d) return '-'; const [y, m, day] = String(d).slice(0, 10).split('-'); return `${day}/${m}/${Number(y) + 543}`; };
async function setLoadPeriod() {
  const box = document.getElementById('set-period');
  if (!box) return;
  let st;
  try { st = await DB.commissionPeriodStatusSupabase(); }
  catch (e) { box.innerHTML = `<p style="color:var(--gray-500);">ยังใช้ไม่ได้ — ต้องติดตั้งฐานข้อมูลรอบ 2 (SQL ไฟล์ 18) ก่อน</p>`; return; }
  const pending = Number(st.pending_edits) || 0;
  box.innerHTML = `
    <div class="section-title" style="margin-bottom:6px;">ปิดรอบค่าคอม (26 – 25)</div>
    <p style="font-size:.85rem;color:var(--gray-600);margin:0 0 12px;">ปิดรอบแล้ว พนักงานจะแก้ไขรายการในรอบนั้นไม่ได้อีก</p>
    <div class="set-period-grid">
      <div><small>ปิดรอบล่าสุดถึง</small><b>${st.closed_through ? setThaiDate(st.closed_through) : 'ยังไม่เคยปิด'}</b></div>
      <div><small>รอบถัดไป</small><b>${setThaiDate(st.next_period_start)} – ${setThaiDate(st.next_period_end)}</b></div>
      <div><small>คำขอแก้ไขที่ยังรออนุมัติในรอบนี้</small><b style="color:${pending ? 'var(--red-600)' : 'var(--green-600)'};">${pending} รายการ</b></div>
    </div>
    ${pending ? `<div class="alert-box alert-warning" style="margin-top:12px;"><i data-lucide="alert-triangle"></i><span>ยังมีคำขอแก้ไขรออนุมัติ ${pending} รายการ — อนุมัติ/ไม่อนุมัติให้ครบที่ Audit Room แท็บ "คำขอแก้ไขบิล" ก่อนปิดรอบ</span></div>` : ''}
    ${!st.next_period_ended ? `<p style="margin-top:12px;font-size:.85rem;color:var(--gray-500);">รอบนี้ยังไม่จบ — ปิดได้ตั้งแต่วันที่ 26</p>` : ''}
    <div class="set-save-row"><button class="btn btn-primary" ${pending || !st.next_period_ended ? 'disabled' : ''} onclick="setClosePeriod('${st.next_period_end}')">
      <i data-lucide="lock"></i> ปิดรอบ ${setThaiDate(st.next_period_start)} – ${setThaiDate(st.next_period_end)}</button></div>`;
  lucide.createIcons();
}
function setClosePeriod(end) {
  openModal(`<div class="modal" style="max-width:420px;"><div class="modal-header"><h3 class="modal-title">ยืนยันปิดรอบค่าคอม</h3></div>
    <div class="modal-body"><p style="margin:0;">ปิดรอบที่สิ้นสุด ${setThaiDate(end)} — หลังปิด พนักงานแก้ไขรายการในรอบนี้ไม่ได้อีก</p></div>
    <div class="modal-footer"><button class="btn btn-ghost" onclick="closeModalDirect()">ยกเลิก</button>
    <button class="btn btn-primary" onclick="closeModalDirect();setDoClosePeriod('${end}')">ปิดรอบ</button></div></div>`);
}
// ── สำเนาเข้ากูเกิ้ลชีตเดิม (คุณออม 14/11, SQL ไฟล์ 34) — ผู้ดูแลระบบ ──
// สวิตช์เริ่มต้น = ปิด · ลิงก์/รหัสลับของ Apps Script ตั้งที่ Supabase (Secrets ของ Edge Function sheet-mirror) ไม่ใช่ที่หน้านี้
let setSheet = null;
const setSmTime = t => { if (!t) return '-'; const d = new Date(t); return isNaN(d) ? '-' : d.toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const SET_SM_KIND = { sale: 'รายการขาย OPD', deposit: 'มัดจำ', daily: 'สรุปรายวัน' };
const SET_SM_ACTION = { new: '', edit: ' (แก้ไข)', reverse: ' (ถอยรายการเดิม)', cancel: ' (ยกเลิก)' };
async function setLoadSheetMirror() {
  const box = document.getElementById('set-sheet');
  if (!box) return;
  try { setSheet = await DB.sheetMirrorStatusSupabase(); }
  catch (e) { box.innerHTML = `<p style="color:var(--red-600);">โหลดไม่สำเร็จ: ${setEsc(e.hint || e.message || e)}</p>`; return; }
  if (!setSheet) { box.innerHTML = '<p style="color:var(--gray-500);">ยังใช้ไม่ได้ — ต้องรัน SQL ไฟล์ 34 ก่อน</p>'; return; }
  const s = setSheet, t = s.last_test;
  const testText = !t ? 'ยังไม่เคยทดสอบ'
    : t.status === 'ส่งแล้ว' ? `ผ่าน (${setSmTime(t.at)}) — ${t.note || ''}`
    : t.status === 'รอส่ง' && !(Number(t.attempts) > 0) ? 'กำลังทดสอบ… กด "รีเฟรช" ในอีก 1–2 นาที'
    : `ไม่ผ่าน — ${t.note || 'ยังไม่ได้รับคำตอบ'}`;
  const testOk = t && t.status === 'ส่งแล้ว';
  const labels = s.branch_labels || {};
  const problems = Array.isArray(s.problems) ? s.problems : [];
  box.innerHTML = `
    <div class="section-title" style="margin-bottom:4px;">ส่งสำเนาเข้ากูเกิ้ลชีตเดิม</div>
    <p style="font-size:.85rem;color:var(--gray-600);margin:0 0 12px;">ช่วงแรกหลังเปลี่ยนระบบ — ทุกรายการค่าคอม/ค่ามือที่พนักงานส่งใน C&S จะไปต่อท้ายในชีตเดิมด้วย
      (รายการขาย OPD → แท็บ "การตอบแบบฟอร์ม" · มัดจำทางแชท → แท็บ "ตอบฟอร์ม CRM" · ยืนยันยอดรายวัน → แท็บ "Data")
      ระบบส่งเบื้องหลังทุก 2 นาที ชีตมีปัญหาก็ไม่ทำให้การบันทึกของพนักงานช้าหรือล้ม · แก้ไข/ยกเลิก = ต่อแถวใหม่ ไม่ลบแถวเดิม</p>
    <label class="rds-set-toggle"><input type="checkbox" id="set-sm-enabled" ${s.enabled ? 'checked' : ''} onchange="setSheetMirrorToggle(this.checked)" />
      <span><b>ส่งสำเนาเข้ากูเกิ้ลชีตเดิม</b><br><small>${s.enabled ? 'เปิดอยู่ — รายการใหม่เข้าคิวส่งทุกครั้ง' : 'ปิดอยู่ — ไม่ส่งอะไร (รายการที่บันทึกระหว่างปิด จะไม่ถูกส่งย้อนหลัง)'}</small></span></label>
    ${!s.url_ready ? `<div class="alert-box alert-warning" style="margin-top:10px;"><i data-lucide="alert-triangle"></i><span>ฐานข้อมูลยังไม่รู้ลิงก์ Edge Function (ตั้ง notify_dispatch_url / notify_dispatch_key ตามคู่มือแจ้งเตือนก่อน)</span></div>` : ''}
    <div class="set-period-grid" style="margin-top:12px;">
      <div><small>รอส่ง</small><b>${Number(s.pending) || 0}</b></div>
      <div><small>กำลังลองใหม่</small><b style="color:${Number(s.retrying) ? 'var(--orange-600, #c2410c)' : 'inherit'};">${Number(s.retrying) || 0}</b></div>
      <div><small>ส่งไม่สำเร็จ</small><b style="color:${Number(s.failed) ? 'var(--red-600)' : 'var(--green-600)'};">${Number(s.failed) || 0}</b></div>
      <div><small>ส่งแล้ววันนี้</small><b>${Number(s.sent_today) || 0}</b></div>
      <div><small>ส่งสำเร็จล่าสุด</small><b>${setSmTime(s.last_sent_at)}</b></div>
    </div>
    <div style="margin-top:14px;">
      <div style="font-size:.85rem;"><b>ทดสอบการเชื่อมต่อ:</b> <span style="color:${testOk ? 'var(--green-600)' : 'var(--gray-600)'};">${setEsc(testText)}</span></div>
      <p style="font-size:.78rem;color:var(--gray-500);margin:4px 0 8px;">ทดสอบ = ถาม Apps Script ว่าเจอแท็บและหัวคอลัมน์ไหม ไม่เขียนอะไรลงชีต (ทดสอบได้แม้สวิตช์ปิด)</p>
      <button class="btn btn-ghost btn-sm" onclick="setSheetMirrorTest()"><i data-lucide="plug"></i> ทดสอบ</button>
      <button class="btn btn-ghost btn-sm" onclick="setLoadSheetMirror()"><i data-lucide="refresh-cw"></i> รีเฟรช</button>
    </div>
    <div style="margin-top:16px;">
      <div class="section-title" style="font-size:.95rem;margin-bottom:4px;">ชื่อร้าน/สาขาในแท็บ "การตอบแบบฟอร์ม"</div>
      <p style="font-size:.78rem;color:var(--gray-500);margin:0 0 8px;">ต้องตรงกับที่แท็บสาขาในชีตใช้กรอง (เช่น ARANA แม่สอด / ALYN พิษณุโลก) · ว่าง = "ARANA ชื่อสาขา" · แท็บ CRM และ Data ใช้ชื่อสาขาเฉย ๆ</p>
      ${(s.branches || []).map(b => `<div class="set-add-row" style="margin-bottom:6px;"><span style="min-width:90px;">${setEsc(b)}</span>
        <input type="text" class="form-input" maxlength="60" data-sm-branch="${setEsc(b)}" value="${setEsc(labels[b] || '')}" placeholder="ARANA ${setEsc(b)}" /></div>`).join('')}
      <div class="set-save-row"><button class="btn btn-primary btn-sm" id="set-sm-save" onclick="setSheetMirrorSave()"><i data-lucide="save"></i> บันทึกชื่อสาขา</button></div>
    </div>
    <div style="margin-top:16px;">
      <div class="section-title" style="font-size:.95rem;margin-bottom:6px;">รายการที่ส่งไม่ผ่าน ${problems.length ? `<button class="btn btn-ghost btn-sm" style="margin-left:8px;" onclick="setSheetMirrorRetry(null)"><i data-lucide="rotate-cw"></i> ส่งใหม่ทั้งหมด</button>` : ''}</div>
      ${problems.length ? `<div class="table-wrap"><table><thead><tr><th>รายการ</th><th>สถานะ</th><th>ลองแล้ว</th><th>สาเหตุ</th><th>ลองครั้งถัดไป</th><th></th></tr></thead><tbody>
        ${problems.map(p => `<tr>
          <td>${setEsc((SET_SM_KIND[p.kind] || p.kind) + (SET_SM_ACTION[p.action] || ''))}<br><small style="color:var(--gray-500);">${setEsc(p.label || '')}</small></td>
          <td>${setEsc(p.status)}</td><td>${Number(p.attempts) || 0}</td>
          <td style="max-width:280px;font-size:.8rem;">${setEsc(p.error || '-')}</td>
          <td>${p.status === 'รอส่ง' ? setSmTime(p.next_try_at) : '-'}</td>
          <td><button class="btn btn-ghost btn-sm" onclick="setSheetMirrorRetry('${setEsc(p.id)}')">ส่งใหม่</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p style="font-size:.85rem;color:var(--green-600);margin:0;">ไม่มีรายการค้าง</p>'}
    </div>`;
  lucide.createIcons();
}
function setSheetMirrorLabels() {
  const out = {};
  document.querySelectorAll('[data-sm-branch]').forEach(el => { const v = el.value.trim(); if (v) out[el.getAttribute('data-sm-branch')] = v; });
  return out;
}
function setSheetMirrorToggle(on) {
  if (!on) { setSheetMirrorDoSave(false); return; }
  const t = setSheet && setSheet.last_test;
  const tested = t && t.status === 'ส่งแล้ว';
  openModal(`<div class="modal" style="max-width:440px;"><div class="modal-header"><h3 class="modal-title">เปิดส่งสำเนาเข้ากูเกิ้ลชีต</h3></div>
    <div class="modal-body"><p style="margin:0;">ตั้งแต่ตอนนี้ ทุกรายการค่าคอม/ค่ามือที่พนักงานส่ง จะไปต่อท้ายในชีตเดิมด้วย (ไม่ส่งย้อนหลังรายการที่บันทึกไปแล้ว)</p>
    ${tested ? '' : '<p style="margin:10px 0 0;color:var(--red-600);">ยังไม่เคยทดสอบผ่าน — แนะนำให้กด "ทดสอบ" ให้ผ่านก่อน (เปิดไปก่อนได้ รายการจะรอในคิวจนกว่าจะส่งได้)</p>'}</div>
    <div class="modal-footer"><button class="btn btn-ghost" onclick="closeModalDirect();setLoadSheetMirror()">ยกเลิก</button>
    <button class="btn btn-primary" onclick="closeModalDirect();setSheetMirrorDoSave(true)">เปิดส่ง</button></div></div>`);
}
async function setSheetMirrorDoSave(on) {
  try {
    await DB.sheetMirrorSaveSupabase(on, setSheetMirrorLabels());
    Toast.show(on ? 'เปิดส่งสำเนาเข้ากูเกิ้ลชีตแล้ว ✓' : 'ปิดส่งสำเนาเข้ากูเกิ้ลชีตแล้ว', 'success');
  } catch (e) { Toast.show('บันทึกไม่สำเร็จ: ' + (e.hint || e.message || e), 'error', 6000); }
  setLoadSheetMirror();
}
async function setSheetMirrorSave() {
  const btn = document.getElementById('set-sm-save');
  if (btn) btn.disabled = true;
  try {
    await DB.sheetMirrorSaveSupabase(!!(setSheet && setSheet.enabled), setSheetMirrorLabels());
    Toast.show('บันทึกชื่อสาขาแล้ว ✓ ใช้กับรายการที่ส่งครั้งถัดไป', 'success');
    setLoadSheetMirror();
  } catch (e) { Toast.show('บันทึกไม่สำเร็จ: ' + (e.hint || e.message || e), 'error', 6000); }
  finally { if (btn) btn.disabled = false; }
}
async function setSheetMirrorRetry(id) {
  try {
    const n = await DB.sheetMirrorRetrySupabase(id);
    Toast.show(`ส่งใหม่ ${Number(n) || 0} รายการ — ระบบส่งภายใน 1–2 นาที`, 'success');
  } catch (e) { Toast.show('ส่งใหม่ไม่สำเร็จ: ' + (e.hint || e.message || e), 'error', 6000); }
  setLoadSheetMirror();
}
async function setSheetMirrorTest() {
  try {
    await DB.sheetMirrorTestSupabase();
    Toast.show('ส่งคำทดสอบแล้ว — กด "รีเฟรช" ในอีก 1–2 นาทีเพื่อดูผล', 'success', 5000);
  } catch (e) { Toast.show('ทดสอบไม่สำเร็จ: ' + (e.hint || e.message || e), 'error', 6000); }
  setLoadSheetMirror();
}

async function setDoClosePeriod(end) {
  try {
    await DB.closeCommissionPeriodSupabase(end);
    Toast.show('ปิดรอบค่าคอมแล้ว ✓', 'success');
  } catch (e) {
    Toast.show('ปิดรอบไม่สำเร็จ: ' + (e.hint || e.message || e), 'error', 6000);
  }
  setLoadPeriod();
}
