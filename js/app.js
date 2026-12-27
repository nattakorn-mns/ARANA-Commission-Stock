/**
 * ARANA CLINIC — Main App Controller
 * app.js — Router, Auth, Toast, Navigation
 */

// ── Current Session ───────────────────────────────────────────
let currentUser = null;
let currentBranch = null;
let currentRoute = null;
let sidebarOpen = true;
let menuPermissions = {}; // page_key -> { can_view, can_edit } ตามตำแหน่งที่แสดงของผู้ใช้

// ── Init ─────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  lucide.createIcons();
  DB.init();
  startClock();

  if (handleFromStaff()) return;
  if (handleErpLoginReturn()) return;
  const session = AppSession.get();
  if (session) {
    try {
      currentUser = session.user;
      if (currentUser && session.token) {
        currentBranch = session.branch || currentUser.branch;
        showApp(); // async ไม่ต้องรอ ระหว่างโหลดสิทธิ์เมนู จะเห็นเมนูตามสิทธิ์เดิมไปก่อน
        return;
      }
    } catch(e) {}
  }
  showLogin();
});

// ── AUTH ──────────────────────────────────────────────────────
async function login() {
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;
  const errorEl = document.getElementById('login-error');
  const btn = document.getElementById('login-btn');

  if (!username || !password) {
    showLoginError('กรุณากรอกชื่อผู้ใช้และรหัสผ่าน');
    return;
  }

  btn.classList.add('loading');
  btn.disabled = true;

  let user = null;
  let loginErrorShown = false;
  try {
    user = await Promise.race([
      DB.authenticateSupabase(username, password),
      new Promise((_, reject) => setTimeout(() => reject(new Error('LOGIN_TIMEOUT')), 15000))
    ]);
  } catch (e) {
    console.error('Login request failed:', e);
    showLoginError(e.message === 'LOGIN_TIMEOUT'
      ? 'เชื่อมต่อระบบนานเกินไป กรุณาลองใหม่อีกครั้ง'
      : 'ไม่สามารถเชื่อมต่อระบบได้ กรุณาลองใหม่');
    loginErrorShown = true;
  } finally {
    btn.classList.remove('loading');
    btn.disabled = false;
  }

  if (user) {
    errorEl.classList.add('hidden');
    await finishLogin(user);
  } else if (!loginErrorShown) {
    showLoginError('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    document.getElementById('login-password').value = '';
  }
}

async function finishLogin(user) {
  const token = user.sessionToken;
  delete user.sessionToken;
  currentUser = user;
  currentBranch = user.branch;
  AppSession.remove();
  AppSession.set({ user, branch: user.branch, token });
  await showApp();
}

// ── เข้าสู่ระบบด้วยบัญชี ERP (คุณออม 18/10) ─────────────────────
// ไปเข้าสู่ระบบที่หน้า ERP เอง (รหัสผ่าน ERP ไม่ผ่านเว็บนี้) แล้ว ERP ส่งรหัสใช้ครั้งเดียวกลับมา
const ERP_LOGIN_URL = 'https://arana-aesthetic-erp.netlify.app/ext-login';
function erpLoginReturnUrl() {
  return location.hostname === 'localhost' ? 'http://localhost:8095/' : 'https://nattakorn-mns.github.io/ARANA-Commission-Stock/';
}
function newErpLoginState() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const state = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem('erp_login_state', state);
  return state;
}
function loginWithErp() {
  const state = newErpLoginState();
  location.href = `${ERP_LOGIN_URL}?return_url=${encodeURIComponent(erpLoginReturnUrl())}&state=${encodeURIComponent(state)}`;
}
// กดปุ่มจากแอป ARANA Staff (?from_staff=1) → ขอรหัสใช้ครั้งเดียวจาก ARANA Staff ที่เข้าไว้แล้ว ไม่ต้องใส่รหัสใหม่ (คุณออม 13/11)
// เข้าใหม่ทุกครั้ง เครื่องที่ใช้ร่วมกันจะได้เป็นชื่อคนที่กดจริง
const STAFF_APP_URL = 'https://arana-aesthetic.github.io/teletest-arana-time/teletest-arana-time.html';
function handleFromStaff() {
  if (new URLSearchParams(location.search).get('from_staff') !== '1') return false;
  const state = newErpLoginState();
  location.replace(`${STAFF_APP_URL}?cs_login=${encodeURIComponent(state)}`);
  return true;
}
// กลับมาจากหน้า ERP พร้อม ?erp_login_code=...&state=... → true ถ้ากำลังจัดการ (ไม่ต้องโชว์หน้า login ซ้ำ)
function handleErpLoginReturn() {
  const params = new URLSearchParams(location.search);
  const code = params.get('erp_login_code'), state = params.get('state');
  if (!code) return false;
  history.replaceState(null, '', location.pathname);
  const expected = sessionStorage.getItem('erp_login_state');
  sessionStorage.removeItem('erp_login_state');
  showLogin();
  // มาจากแอป ARANA Staff แบบทอดเดียว (state ขึ้นต้น staff-) → ไม่มี state ฝั่งนี้ให้เทียบ ฐานข้อมูลยังตรวจรหัส+state คู่กัน (19/12)
  const fromStaff = !!state && state.indexOf('staff-') === 0;
  if (!state || (!fromStaff && (!expected || state !== expected))) {
    document.documentElement.classList.remove('sso-wait');
    showLoginError('ลิงก์เข้าสู่ระบบหมดอายุหรือไม่ได้เริ่มจากเครื่องนี้ กรุณากด "เข้าสู่ระบบด้วยบัญชี ERP" อีกครั้ง');
    return true;
  }
  const btn = document.getElementById('login-erp-btn');
  if (btn) { btn.disabled = true; btn.classList.add('loading'); }
  (async () => {
    try {
      const r = await fetch(`${SUPABASE_URL}/functions/v1/cs-erp-pull`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
        body: JSON.stringify({ action: 'erp_login', code, state })
      });
      const j = await r.json().catch(() => ({}));
      if (!j.ok || !j.user) { showLoginError(j.error || 'เข้าสู่ระบบด้วยบัญชี ERP ไม่สำเร็จ'); return; }
      const d = j.user;
      await finishLogin({ id: d.id, username: d.username, name: d.name, nickname: d.nickname, role: d.role,
        branch: d.branch_name, position: d.position, sessionToken: d.session_token });
    } catch (e) {
      showLoginError('เชื่อมต่อระบบไม่ได้ กรุณาลองใหม่');
    } finally {
      document.documentElement.classList.remove('sso-wait');
      if (btn) { btn.disabled = false; btn.classList.remove('loading'); }
    }
  })();
  return true;
}

// ยืนยันด้วยกล่องในหน้าเว็บ (กล่อง confirm ของเบราว์เซอร์ถูกปิดในบางเครื่อง/แอป ทำให้กดออกจากระบบไม่ได้)
function logout() {
  openModal(`<div class="modal" style="max-width:380px;"><div class="modal-header"><h3 class="modal-title">ออกจากระบบ</h3></div>
    <div class="modal-body"><p style="margin:0;">ต้องการออกจากระบบใช่ไหม?</p></div>
    <div class="modal-footer"><button class="btn btn-ghost" onclick="closeModalDirect()">ยกเลิก</button>
    <button class="btn btn-primary" onclick="closeModalDirect();doLogout()">ออกจากระบบ</button></div></div>`);
}
async function doLogout() {
  await DB.logoutSupabase();
  AppSession.remove();
  currentUser = null;
  currentBranch = null;
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('login-username').value = '';
  document.getElementById('login-password').value = '';
  Toast.show('ออกจากระบบเรียบร้อย', 'info');
}

function showLoginError(msg) {
  const el = document.getElementById('login-error');
  document.getElementById('login-error-msg').textContent = msg;
  el.classList.remove('hidden');
  el.classList.add('shake');
  setTimeout(() => el.classList.remove('shake'), 400);
  lucide.createIcons();
}

function togglePassword() {
  const input = document.getElementById('login-password');
  const icon = document.getElementById('eye-icon');
  if (input.type === 'password') {
    input.type = 'text';
    icon.setAttribute('data-lucide', 'eye-off');
  } else {
    input.type = 'password';
    icon.setAttribute('data-lucide', 'eye');
  }
  lucide.createIcons();
}

// ── SHOW/HIDE ─────────────────────────────────────────────────
function showLogin() {
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('app-shell').classList.add('hidden');
  lucide.createIcons();
}

async function showApp() {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');

  // Set user info
  document.getElementById('user-name').textContent = `${currentUser.nickname} (${currentUser.name.split(' ')[0]})`;
  document.getElementById('user-role-badge').textContent = roleLabel(currentUser.role);
  document.getElementById('user-role-badge').className = 'user-role role-' + currentUser.role.toLowerCase();
  document.getElementById('user-avatar').textContent = (currentUser.nickname || currentUser.name)[0];

  // Set branch
  const branchSel = document.getElementById('branch-select');
  branchSel.value = currentBranch;
  document.getElementById('topbar-branch-name').textContent = currentBranch;

  // โหลดสิทธิ์เมนูตามตำแหน่งที่แสดง แล้วค่อยสร้างเมนู (ถ้าโหลดไม่สำเร็จ จะ fallback ไปใช้สิทธิ์เดิมล้วน ๆ)
  try {
    const rows = await DB.getMenuPermissionsForMeSupabase();
    menuPermissions = {};
    (rows || []).forEach(r => { menuPermissions[r.page_key] = { can_view: r.can_view, can_edit: r.can_edit }; });
  } catch (e) {
    console.warn('โหลดสิทธิ์เมนูไม่สำเร็จ ใช้สิทธิ์ตำแหน่งเดิมแทน:', e);
    menuPermissions = {};
  }

  // ตั้งค่า % ค่าคอม / ช่องทาง (ข้อ 11, 30) — ถ้ายังไม่ติดตั้ง SQL 18 ใช้ค่าเริ่มต้น
  await loadAppSettings();

  // Build nav
  buildNav();
  if (typeof Drafts !== 'undefined') Drafts.refresh(); // บันทึกร่างค้าง (SQL ไฟล์ 25)

  // Default route (ลิงก์คลังรูปที่คัดลอกไปวางใน LINE → เปิดหน้าคลังรูป)
  // เข้าระบบ/รีเฟรชแล้วเริ่มที่ "หน้าแรก" (คุณออม 13/11)
  navigate(window._galleryLink && canAccess('gallery') ? 'gallery' : defaultRoute());

  lucide.createIcons();
}

// ── NAVIGATION ────────────────────────────────────────────────
// หน้าแรก + ชื่อเมนูใหม่ (คุณออม 13/11): เปลี่ยนเฉพาะชื่อที่แสดง รหัสเมนู (opd / deposit / history) คงเดิม
const ROUTES = {
  home: { label: 'หน้าแรก', icon: 'home', roles: ['Frontdesk', 'Audit', 'OnlineSales', 'CommissionAudit', 'StockAudit', 'Admin'], render: () => renderHome(getPage()) },
  opd: { label: 'ส่งค่าคอม ค่ามือ (OPD)', icon: 'clipboard-plus', roles: ['Frontdesk', 'Audit', 'OnlineSales', 'Admin'], render: () => renderOPD(getPage()) },
  // (คุณออม 19/12) ซ่อนเมนูมัดจำทางแชททุกตำแหน่ง — ผู้บริหารให้ทำฟังก์ชันแอดมินใหม่ที่ ERP, BC ที่ปิดมัดจำออนไลน์จะส่งทางเดียวกัน
  // เปิดกลับ: ใส่ roles เดิม ['Frontdesk', 'OnlineSales', 'Admin']
  deposit: { label: 'มัดจำทางแชท', icon: 'message-circle', roles: [], render: () => renderDeposits(getPage()) },
  // OnlineSales (แอดมินออนไลน์ + CRM) เปิดได้แล้ว (คุณออม 14/11) — ฐานข้อมูลส่งมาเฉพาะรายการของตัวเอง (arana_my_bills)
  history: { label: 'ผลงานของฉัน', note: 'ที่พนักงานส่ง', icon: 'history', roles: ['Frontdesk', 'Audit', 'OnlineSales', 'Admin'], render: () => renderHistory(getPage()) },
  // เทียบค่าคอมกับ ERP (คุณออม 14/11, SQL ไฟล์ 33): พนักงานเห็นของตัวเอง · ผู้ตรวจ/บัญชี/ผู้ดูแลระบบเห็นทุกคน (ฐานข้อมูลคัดให้)
  erp_compare: { label: 'เทียบกับ ERP', icon: 'git-compare', roles: ['Frontdesk', 'OnlineSales', 'Audit', 'CommissionAudit', 'Admin'], render: () => renderErpCompare(getPage()) },
  'inventory-out': { label: 'เบิกใช้วัสดุ/อุปกรณ์', icon: 'package-minus', roles: ['Frontdesk', 'Audit', 'Admin'], color: 'orange', render: () => renderInventory(getPage(), 'out') },
  'inventory-in': { label: 'รับเข้าสต๊อก', icon: 'package-plus', roles: ['Frontdesk', 'Audit', 'Admin'], color: 'blue', render: () => renderInventory(getPage(), 'in') },
  'inventory-transfer': { label: 'เบิกโอนข้ามสาขา', icon: 'truck', roles: ['Frontdesk', 'Audit', 'Admin'], color: 'purple', render: () => renderInventory(getPage(), 'transfer') },
  'inventory-receive': { label: 'รับโอนข้ามสาขา', icon: 'package-check', roles: ['Frontdesk', 'Audit', 'Admin'], color: 'purple', render: () => renderTransferReceive(getPage()) },
  stockcard: { label: 'สต๊อกการ์ด', icon: 'book-open', roles: ['Frontdesk', 'Audit', 'Admin'], render: () => renderStockCard(getPage()) },
  weeklycount: { label: 'เช็คสต๊อกประจำสัปดาห์', icon: 'calendar-check', roles: ['Frontdesk', 'Audit', 'Admin'], render: () => renderWeeklyCount(getPage()) },
  audit_dashboard: { label: 'แดชบอร์ด สรุปงานทีมออดิท', icon: 'gauge', roles: ['Audit', 'CommissionAudit', 'StockAudit', 'Admin'], render: () => renderAuditDashboard(getPage()) },
  // เทียบค่ามือรวมรายวัน (คุณออม 13/12): น้องส่งรวมทั้งวัน เทียบ ERP รวมทั้งวัน — เฉพาะผู้ตรวจ/ผู้ดูแลระบบ
  handfee_daily: { label: 'เทียบค่ามือรวมรายวัน', icon: 'calendar-search', roles: ['Audit', 'CommissionAudit', 'Admin'], render: () => renderHandfeeDaily(getPage()) },
  audit: { label: 'Audit Room', icon: 'shield-check', roles: ['Audit', 'CommissionAudit', 'StockAudit', 'Admin'], render: () => renderAudit(getPage()) },
  balance: { label: 'สต๊อกคงเหลือ', icon: 'layers', roles: ['Audit', 'Admin'], render: () => renderBalance(getPage()) },
  reports: { label: 'รายงานผลงานพนักงาน', icon: 'bar-chart-3', roles: ['Frontdesk', 'Admin'], render: () => renderReports(getPage()) },
  // (คุณออม 22/12) พนักงานดูได้ ยกเว้นรูป OPD (ตัดประเภท OPD ออกใน gallery.js)
  gallery: { label: 'คลังรูปภาพ', icon: 'images', roles: ['Frontdesk', 'OnlineSales', 'Audit', 'CommissionAudit', 'StockAudit', 'Admin'], render: () => renderGallery(getPage()) },
  settings: { label: 'ตั้งค่า', icon: 'settings', roles: ['Admin', 'Audit', 'CommissionAudit'], render: () => renderSettings(getPage()) },
  admin: { label: 'ผู้ดูแลระบบ', icon: 'user-cog', roles: ['Admin'], render: () => renderAdmin(getPage()) },
  admin_dashboard: { label: 'ระบบ Admin Dashboard', icon: 'layout-dashboard', roles: ['Admin'], render: () => renderAdminDashboard(getPage()) },
};

// Names shown on screen, matched to the main ERP. The stored role value stays the same.
const ROLE_LABELS = { Admin: 'ผู้ดูแลระบบ' };
function roleLabel(role) { return ROLE_LABELS[role] || role || '-'; }

// (คุณออม 20/12) ยังไม่ให้พนักงานเห็นเมนูคลังสินค้า ไม่ว่าเข้าด้วยอุปกรณ์ไหน (มือถือ/ไอแพด/คอม) — ผู้ตรวจ/ผู้ดูแลยังเห็น · เปิดคืน: ตั้ง STOCK_FOR_STAFF = true
const STOCK_FOR_STAFF = false;
const STOCK_STAFF_ROUTES = ['inventory-out', 'inventory-in', 'inventory-transfer', 'inventory-receive', 'stockcard', 'weeklycount'];
function canAccess(route) {
  if (!currentUser) return false;
  if (!STOCK_FOR_STAFF && STOCK_STAFF_ROUTES.includes(route) && !['Audit', 'StockAudit', 'Admin'].includes(currentUser.role)) return false;
  // (คุณออม 20/12) เมนู "รายงานผลงานพนักงาน" เห็นยอดของทุกคน → พนักงานต้องไม่เห็น ไม่ว่าเข้าด้วยอุปกรณ์ไหน · เหลือเฉพาะผู้ดูแลระบบ
  if (route === 'reports' && currentUser.role !== 'Admin') return false;
  const r = ROUTES[route];
  if (!r || !r.roles.includes(currentUser.role)) return false; // สิทธิ์เดิม (คุมว่ากดบันทึกจริงได้ไหม) ต้องผ่านก่อนเสมอ
  const perm = menuPermissions[route];
  if (!perm) return true; // ยังไม่เคยตั้งค่าสิทธิ์เมนูนี้ในระบบใหม่ -> ใช้สิทธิ์เดิมไปก่อน
  return !!perm.can_view; // ตั้งค่าไว้แล้ว -> ให้ระบบตำแหน่งใหม่เป็นตัวตัดสินการมองเห็น
}

// หน้าที่เปิดหลังเข้าระบบ: หน้าแรก ถ้าเปิดไม่ได้ให้ไปเมนูแรกที่มีสิทธิ์ (คุณออม 13/11)
function defaultRoute() {
  if (canAccess('home')) return 'home';
  return Object.keys(ROUTES).find(r => canAccess(r)) || 'home';
}

// ── โหมดพนักงาน (คุณออม 13/11) ────────────────────────────────
// ทีมหลังบ้านที่อยากเบิกของ/ส่งงานเองจากมือถือ กดปุ่มล่างเมนูซ้ายเพื่อซ่อนเมนูหลังบ้านไว้ก่อน แล้วกดกลับได้
// ซ่อนเฉพาะการแสดงผลในเมนู — สิทธิ์เข้าแต่ละหน้ายังตัดสินด้วย canAccess เหมือนเดิม ไม่ได้เพิ่มสิทธิ์ให้ใคร
const NAV_BACK_ROUTES = ['audit_dashboard', 'audit', 'handfee_daily', 'balance', 'settings', 'admin'];
const NAV_STAFF_WORK_ROUTES = ['opd', 'deposit', 'history', 'erp_compare','inventory-out', 'inventory-in', 'inventory-transfer', 'inventory-receive', 'stockcard', 'weeklycount'];
const staffModeMemory = {}; // จำในหน่วยความจำด้วย เผื่อเครื่องปิดการจำค่าของเบราว์เซอร์
function staffModeKey() { return 'csui_staff_mode_' + (currentUser ? currentUser.id : ''); }
// มีปุ่มสลับเฉพาะคนที่เห็นเมนูหลังบ้าน และมีงานฝั่งพนักงานให้ทำจริง
function canSwitchStaffMode() {
  return !!currentUser && NAV_BACK_ROUTES.some(r => canAccess(r)) && NAV_STAFF_WORK_ROUTES.some(r => canAccess(r));
}
function isStaffMode() {
  if (!canSwitchStaffMode()) return false;
  const key = staffModeKey();
  if (!(key in staffModeMemory)) {
    let saved = null;
    try { saved = localStorage.getItem(key); } catch (e) { /* ignore */ }
    // ตัวทดลองในเครื่องเท่านั้น: เปิดด้วย ?preview_staff=1 = เริ่มที่โหมดพนักงานเสมอ (ใช้ดูหน้าจอมือถือของพนักงาน)
    if (location.hostname === 'localhost' && /[?&]preview_staff=1/.test(location.search)) saved = '1';
    staffModeMemory[key] = saved === '1';
  }
  return staffModeMemory[key];
}
function toggleStaffMode() {
  if (!canSwitchStaffMode()) return;
  const next = !isStaffMode();
  const key = staffModeKey();
  staffModeMemory[key] = next;
  try { if (next) localStorage.setItem(key, '1'); else localStorage.removeItem(key); } catch (e) { /* ignore */ }
  buildNav();
  if (typeof Drafts !== 'undefined') Drafts.paint(); // ป้าย "ร่าง N" ข้างชื่อเมนูหายตอนสร้างเมนูใหม่ → วาดกลับ
  // หน้าที่เปิดอยู่ถูกซ่อนจากเมนู หรืออยู่หน้าแรก → ไปหน้าแรก · หน้าอื่นอยู่ที่เดิม (กันข้อมูลที่กำลังกรอกหาย)
  if (!currentRoute || currentRoute === 'home' || !document.getElementById('nav-' + currentRoute)) navigate(defaultRoute());
  Toast.show(next ? 'โหมดพนักงาน: ซ่อนเมนูหลังบ้านไว้ก่อน' : 'กลับโหมดหลังบ้านแล้ว', 'info');
}

// ── มือถือของพนักงาน (คุณออม 18/12) ───────────────────────────
// จอแคบ + (พนักงานที่ไม่มีเมนูหลังบ้าน หรือ ทีมหลังบ้านที่กดโหมดพนักงาน) → ไม่มีเมนูด้านข้าง
// หน้าแรกของระบบนี้ = โถง "ค่ามือ/ค่าคอม" เป็นไอคอน · หน้าย่อยมีปุ่มย้อนกลับมุมซ้ายบน · แถบล่างชุดเดียวกับแอป ARANA Staff
// เปลี่ยนเฉพาะการแสดงผล สิทธิ์เข้าแต่ละหน้ายังตัดสินด้วย canAccess เหมือนเดิม
const M_SHELL_MQ = (typeof window !== 'undefined' && window.matchMedia) ? window.matchMedia('(max-width: 768px)') : null;
function isMShell() {
  if (!currentUser || !M_SHELL_MQ || !M_SHELL_MQ.matches) return false;
  return !NAV_BACK_ROUTES.some(r => canAccess(r)) || isStaffMode();
}
function mShellPaint(route) {
  const on = isMShell();
  if (document.body) document.body.classList.toggle('m-shell', on);
  const back = document.getElementById('m-back');
  if (back) back.hidden = !(on && route && route !== 'home');
  if (on && route === 'home') { const t = document.getElementById('page-title'); if (t) t.textContent = 'ค่ามือ / ค่าคอม'; }
}
function mShellBack() { navigate(defaultRoute()); }
// แท็บอื่นของแถบล่างอยู่ในแอป ARANA Staff → พากลับไปเปิดหน้านั้น (ตัวทดลองในเครื่อง: แจ้งเฉย ๆ ไม่ออกจากหน้านี้)
function mShellGoStaff(tab) {
  const names = { home: 'หน้าแรก', hr: 'ฝ่ายบุคคล', money: 'เงินของฉัน', noti: 'แจ้งเตือน' };
  // (คุณออม 20/12) เปิดอยู่ในกรอบของแอป ARANA Staff (ไม่โชว์ที่อยู่เว็บของหน้านี้) → บอกแอปแม่ให้ปิดกรอบแล้วไปหน้านั้น · ส่งแค่ชื่อหน้า ไม่มีข้อมูลอื่น
  if (window.self !== window.top) { window.parent.postMessage({ type: 'arana-cs-open', tab: String(tab || 'home') }, '*'); return; }
  if (location.hostname === 'localhost') { Toast.show('จะพากลับไปแอป ARANA Staff หน้า "' + (names[tab] || tab) + '"', 'info'); return; }
  location.href = STAFF_APP_URL + '?open=' + encodeURIComponent(tab);
}
if (M_SHELL_MQ) {
  const onMq = () => { if (!currentUser) return; buildNav(); if (currentRoute === 'home') navigate('home'); else mShellPaint(currentRoute); };
  if (M_SHELL_MQ.addEventListener) M_SHELL_MQ.addEventListener('change', onMq); else if (M_SHELL_MQ.addListener) M_SHELL_MQ.addListener(onMq);
}

function buildNav() {
  const nav = document.getElementById('sidebar-nav');
  const sections = [
    // + เทียบกับ ERP (คุณออม 14/11) · ย้าย "รายงานผลงานพนักงาน" มาเมนูหลัก สิทธิ์เดิม รหัสเมนู reports เดิม (คุณออม 14/11)
    { label: null, routes: ['home', 'opd', 'deposit', 'history', 'erp_compare', 'reports', 'gallery'] },
    { label: 'คลังสินค้า', routes: ['inventory-out', 'inventory-in', 'inventory-transfer', 'inventory-receive', 'stockcard', 'weeklycount'] },
    { label: 'Audit Zone', back: true, routes: ['audit_dashboard', 'audit', 'handfee_daily', 'balance'] },
    { label: 'ผู้ดูแลระบบ', back: true, routes: ['settings', 'admin'] }, // คลังรูปภาพแทน Admin Dashboard (ข้อ 25) / System Logs เอาออก (ข้อ 27)
  ];
  const staffMode = isStaffMode(); // โหมดพนักงาน: ไม่แสดงโซนหลังบ้าน (back)

  let html = '';
  sections.forEach(sec => {
    if (staffMode && sec.back) return;
    const accessible = sec.routes.filter(r => canAccess(r));
    if (!accessible.length) return;

    if (sec.label) html += `<div class="nav-section-label">${sec.label}</div>`;

    accessible.forEach(r => {
      const route = ROUTES[r];
      const colorClass = route.color ? `nav-item-${route.color}` : '';
      html += `
        <button class="nav-item ${colorClass}" id="nav-${r}" onclick="navigate('${r}')">
          <i data-lucide="${route.icon}" class="nav-icon"></i>
          <span class="nav-label">${route.label}</span>
        </button>`;
    });
  });

  // เมนูบันทึกรายจ่าย: ผูกกับระบบสิทธิ์ตำแหน่งใหม่โดยตรง (ไม่มีสิทธิ์เดิมมาเกี่ยวข้อง)
  // ค่าเริ่มต้น = ไม่แสดง ถ้ายังไม่มีใครตั้งสิทธิ์ให้ตำแหน่งนี้เห็นเมนูนี้ (ปลอดภัยไว้ก่อน)
  const expensePerm = menuPermissions['expense'];
  if (expensePerm && expensePerm.can_view) {
    html += `
      <div class="nav-section-label">รายจ่าย</div>
      <a class="nav-item" href="expense/index.html" target="_blank" rel="noopener">
        <i data-lucide="receipt-text" class="nav-icon"></i>
        <span class="nav-label">บันทึกรายจ่าย</span>
      </a>`;
  }

  nav.innerHTML = html;

  // สร้างเมนูใหม่ระหว่างใช้งาน (สลับโหมด) → คงแถบสีของเมนูที่เปิดอยู่
  const activeNav = currentRoute ? document.getElementById('nav-' + currentRoute) : null;
  if (activeNav) activeNav.classList.add('active');

  // ปุ่มสลับโหมดพนักงาน / หลังบ้าน ล่างเมนูซ้าย (คุณออม 13/11)
  const modeBtn = document.getElementById('sidebar-mode-btn');
  if (modeBtn) {
    modeBtn.style.display = canSwitchStaffMode() ? '' : 'none';
    modeBtn.innerHTML = staffMode
      ? '<i data-lucide="monitor"></i><span>กลับโหมดหลังบ้าน</span>'
      : '<i data-lucide="smartphone"></i><span>สลับเป็นโหมดพนักงาน</span>';
  }
  if (document.body) document.body.classList.toggle('staff-mode', staffMode);
  mShellPaint(currentRoute);

  lucide.createIcons();
}

// "ดูอย่างเดียว" = position has can_view but not can_edit for this menu.
// The page opens normally; buttons that save / approve / reject / delete are hidden (see .readonly-mode in style.css).
function canEditRoute(route) {
  const perm = menuPermissions[route];
  return !perm || perm.can_edit !== false;
}

function navigate(route) {
  if (!canAccess(route)) {
    Toast.show('คุณไม่มีสิทธิ์เข้าถึงเมนูนี้', 'error');
    return;
  }

  // Update active state
  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  const activeNav = document.getElementById('nav-' + route);
  if (activeNav) activeNav.classList.add('active');

  // Update title
  const routeConf = ROUTES[route];
  const titleEl = document.getElementById('page-title');
  titleEl.textContent = routeConf.label;
  // (คุณออม 20/12) วงเล็บบอกที่มาของยอด ต่อท้ายหัวข้อ — ตัวบาง สีเทา
  if (routeConf.note) { const n = document.createElement('span'); n.className = 'title-note'; n.textContent = ' (' + routeConf.note + ')'; titleEl.appendChild(n); }

  // Render APSX-style Page Header Card
  const headerCard = document.getElementById('apsx-page-header');
  if (headerCard) {
    let parentCategory = 'ระบบหลัก';
    if (route === 'opd' || route === 'deposit' || route === 'history' || route === 'erp_compare') parentCategory = 'OPD & การขาย';
    else if (route.startsWith('inventory-') || route === 'stockcard' || route === 'weeklycount' || route === 'balance') parentCategory = 'คลังสินค้า';
    else if (route === 'reports') parentCategory = 'รายงาน';
    else if (route === 'audit' || route === 'audit_dashboard' || route === 'handfee_daily') parentCategory = 'ห้องตรวจสอบ';
    else if (route === 'admin' || route === 'settings') parentCategory = 'ผู้ดูแลระบบ';

    headerCard.innerHTML = `
      <div class="apsx-page-header">
        <div class="apsx-header-info">
          <div class="apsx-header-icon-circle burgundy">
            <i data-lucide="${routeConf.icon}" style="width:20px;height:20px;"></i>
          </div>
          <div class="apsx-header-text">
            <div class="apsx-header-breadcrumb">${parentCategory} &gt; ${routeConf.label}</div>
            <h2 class="apsx-header-title">${routeConf.label}${routeConf.note ? ` <span class="title-note">(${routeConf.note})</span>` : ''}</h2>
          </div>
        </div>
        <div class="apsx-header-actions" id="apsx-header-actions"></div>
      </div>`;
  }

  currentRoute = route;
  mShellPaint(route);
  // (คุณออม 13/11) บอกหน้าแรกว่าเพิ่งไปหน้าไหน — ใช้ตัดสินว่ากลับมาแล้วต้องโหลดยอดวันนี้ใหม่ไหม (ไม่ได้โหลดอะไรตรงนี้)
  if (typeof homeMarkLeft === 'function') homeMarkLeft(route);
  // เปลี่ยนหน้าแล้วเริ่มที่ด้านบนเสมอ (มือถือเคยค้างตำแหน่งเลื่อนของหน้าก่อน)
  try { document.querySelector('.page-content')?.scrollTo(0, 0); window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  const readOnly = !canEditRoute(route);
  document.body.classList.toggle('readonly-mode', readOnly);
  document.body.setAttribute('data-route', route); // ให้ CSS รู้ว่าอยู่หน้าไหน เช่น หน้าแรกไม่ต้องมีการ์ดหัวหน้า (คุณออม 13/11)
  const headerActions = document.getElementById('apsx-header-actions');
  if (headerActions && readOnly) headerActions.innerHTML = '<span class="readonly-pill"><i data-lucide="eye" style="width:14px;height:14px;"></i> ดูอย่างเดียว</span>';

  // Render
  try {
    routeConf.render();
  } catch(e) {
    console.error('Render error:', e);
    getPage().innerHTML = `<div class="page-error"><i data-lucide="alert-triangle"></i><p>เกิดข้อผิดพลาดในการโหลดหน้า: ${e.message}</p></div>`;
    lucide.createIcons();
  }

  lucide.createIcons();

  // On mobile: close sidebar after navigation
  if (window.innerWidth <= 768) {
    document.getElementById('sidebar').classList.remove('open');
    document.body.classList.remove('sidebar-active');
  }
}

function getPage() {
  const pc = document.getElementById('page-content');
  pc.innerHTML = '';
  return pc;
}

// ── BRANCH ────────────────────────────────────────────────────
function changeBranch(branch) {
  currentBranch = branch;
  document.getElementById('topbar-branch-name').textContent = branch;
  const sess = AppSession.get();
  if (sess) AppSession.set({ ...sess, branch });
  if (currentRoute) navigate(currentRoute);
  Toast.show(`เปลี่ยนสาขาเป็น ${branch}`, 'info');
}

// ── SIDEBAR ───────────────────────────────────────────────────
function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  if (window.innerWidth <= 768) {
    sidebar.classList.toggle('open');
    document.body.classList.toggle('sidebar-active');
  } else {
    sidebarOpen = !sidebarOpen;
    document.getElementById('app-shell').classList.toggle('sidebar-collapsed', !sidebarOpen);
  }
}

// ── CLOCK ─────────────────────────────────────────────────────
function startClock() {
  const el = document.getElementById('topbar-datetime');
  if (!el) return;
  function tick() {
    const now = new Date();
    const d = now.toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const t = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
    el.textContent = `${d} ${t}`;
  }
  tick();
  setInterval(tick, 60000);
}

// ── TOAST ─────────────────────────────────────────────────────
const Toast = {
  show(msg, type = 'info', duration = 3500) {
    if (type === 'success') duration = Math.max(duration, 5000);
    const container = document.getElementById('toast-container');
    const id = 'toast-' + Date.now();
    const icons = { success: 'check-circle', error: 'x-circle', warning: 'alert-triangle', info: 'info' };
    const t = document.createElement('div');
    t.id = id;
    t.className = `toast toast-${type} toast-enter`;
    t.innerHTML = `
      <i data-lucide="${icons[type] || 'info'}" class="toast-icon"></i>
      <span class="toast-msg">${msg}</span>
      <button class="toast-close" onclick="Toast.remove('${id}')"><i data-lucide="x"></i></button>
    `;
    container.appendChild(t);
    lucide.createIcons();
    requestAnimationFrame(() => { t.classList.remove('toast-enter'); t.classList.add('toast-show'); });
    setTimeout(() => Toast.remove(id), duration);
  },
  remove(id) {
    const t = document.getElementById(id);
    if (!t) return;
    t.classList.add('toast-exit');
    setTimeout(() => t.remove(), 300);
  }
};

// ── กำลังบันทึก (คุณออม 26/12) ─────────────────────────────────
// ระหว่างรอผลบันทึก บังหน้าจอไว้ไม่ให้กดซ้ำ · เน็ตหลุดหรือเกิน 60 วินาที = ไม่รู้ผล ให้เช็กก่อนกดใหม่
const SAVE_UNKNOWN = 'เน็ตช้าหรือหลุด ยังไม่แน่ใจว่าบันทึกแล้ว — เปิด "ผลงานของฉัน" ดูก่อน ถ้ายังไม่มีรายการค่อยกดบันทึกใหม่';
const SaveBusy = {
  n: 0,
  names: ['createOpdBill', 'appendOpdBill', 'submitBillEdit', 'resendReturnedSupplies', 'editOpdBill', 'requestBillEdit', 'createDeposit', 'createDepositAnyBranch', 'submitDepositEdit', 'cancelMyDeposit', 'createChatAppointment',
    'saveStockRequest', 'cancelMyStockRequest', 'saveWeeklyCount', 'receiveTransfer', 'fixTransferDispatch', 'confirmDailySummary', 'fixMyFee', 'erpCompareMeWrong', 'erpCompareReport', 'erpCompareCancel',
    'auditBill', 'auditDeposit', 'auditStockRequest', 'auditStockLog', 'auditOpdStockRequest', 'decideBillEdit', 'decideDepositEdit', 'decideChatVisit', 'decideTransferReceipt'],
  show() {
    this.n++;
    if (document.getElementById('save-busy')) return;
    const el = document.createElement('div');
    el.id = 'save-busy'; el.setAttribute('role', 'status');
    el.innerHTML = '<div><i></i><b>กำลังบันทึก…</b><span>รอสักครู่ ไม่ต้องกดซ้ำ</span></div>';
    document.body.appendChild(el);
    this.slow = setTimeout(() => { const s = el.querySelector('span'); if (s) s.textContent = 'เน็ตช้า ระบบยังบันทึกอยู่ อย่าเพิ่งปิดหน้านี้'; }, 10000);
  },
  hide() {
    if (--this.n > 0) return;
    this.n = 0; clearTimeout(this.slow);
    document.getElementById('save-busy')?.remove();
  },
  async run(job, ms = 60000) {
    let t;
    this.show();
    try {
      return await Promise.race([job(), new Promise((_, no) => { t = setTimeout(() => no(new Error(SAVE_UNKNOWN)), ms); })]);
    } catch (e) {
      if (e && !e.code && /failed to fetch|networkerror|load failed|network request failed/i.test(e.message || '')) throw new Error(SAVE_UNKNOWN);
      throw e;
    } finally { clearTimeout(t); this.hide(); }
  },
  install() {
    this.names.map(n => n + 'Supabase').forEach(n => {
      const fn = DB[n];
      if (typeof fn === 'function' && !fn.busy) { DB[n] = function (...a) { return SaveBusy.run(() => fn.apply(DB, a)); }; DB[n].busy = true; }
    });
  }
};
if (typeof DB !== 'undefined') SaveBusy.install();

// ── MODAL ─────────────────────────────────────────────────────
function openModal(html, opts = {}) {
  const overlay = document.getElementById('modal-overlay');
  const wrap = document.getElementById('modal-wrap');
  wrap.innerHTML = html;
  
  if (opts.width) wrap.style.maxWidth = opts.width;
  else wrap.style.maxWidth = '600px';

  overlay.classList.remove('hidden');
  overlay.classList.add('modal-in');
  lucide.createIcons();
  
  setTimeout(() => {
    const header = wrap.querySelector('.modal-header');
    const modal = wrap.querySelector('.modal');
    if(header && modal) {
      header.style.cursor = 'move';
      let isDragging = false, currentX, currentY, initialX, initialY, xOffset = 0, yOffset = 0;
      
      header.onmousedown = (e) => {
        if (e.target.closest('button') || e.target.closest('input')) return;
        initialX = e.clientX - xOffset;
        initialY = e.clientY - yOffset;
        isDragging = true;
        modal.style.animation = 'none';
        modal.style.transition = 'none';
        window.addEventListener('mousemove', drag);
        window.addEventListener('mouseup', dragEnd);
      };
      
      function dragEnd() {
        isDragging = false;
        window.removeEventListener('mousemove', drag); window.removeEventListener('mouseup', dragEnd);
      }
      function drag(e) {
        if (isDragging) {
          e.preventDefault();
          currentX = e.clientX - initialX;
          currentY = e.clientY - initialY;
          xOffset = currentX; yOffset = currentY;
          modal.style.transform = `translate(${currentX}px, ${currentY}px)`;
        }
      }
    }
  }, 50);

  if (opts.onOpen) opts.onOpen();
}

function closeModal(event) {
  if (event && event.target !== document.getElementById('modal-overlay') && !event.target.classList.contains('modal-close')) return;
  closeModalDirect();
}

function openChangePasswordModal() {
  openModal(`
    <div class="modal" style="max-width:420px;">
      <div class="modal-header">
        <h3 class="modal-title"><i data-lucide="key-round"></i> เปลี่ยนรหัสผ่าน</h3>
        <button class="modal-close btn btn-ghost btn-sm" onclick="closeModalDirect()"><i data-lucide="x"></i></button>
      </div>
      <div class="modal-body">
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">รหัสผ่านเดิม</label>
          <input id="cp-old" type="password" class="form-input" placeholder="รหัสผ่านปัจจุบัน" />
        </div>
        <div class="form-group" style="margin-bottom:12px;">
          <label class="form-label">รหัสผ่านใหม่</label>
          <input id="cp-new" type="password" class="form-input" placeholder="อย่างน้อย 4 ตัวอักษร" />
        </div>
        <div class="form-group" style="margin-bottom:4px;">
          <label class="form-label">ยืนยันรหัสผ่านใหม่</label>
          <input id="cp-confirm" type="password" class="form-input" placeholder="พิมพ์รหัสผ่านใหม่อีกครั้ง" />
        </div>
        <div id="cp-error" class="hidden" style="color:var(--red-600,#dc2626);font-size:0.8rem;margin-top:8px;"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="closeModalDirect()">ยกเลิก</button>
        <button class="btn btn-primary" data-view-ok id="cp-submit-btn" onclick="submitChangePassword()">บันทึกรหัสผ่านใหม่</button>
      </div>
    </div>
  `);
}

async function submitChangePassword() {
  const oldPass = document.getElementById('cp-old').value;
  const newPass = document.getElementById('cp-new').value;
  const confirmPass = document.getElementById('cp-confirm').value;
  const errorEl = document.getElementById('cp-error');
  const btn = document.getElementById('cp-submit-btn');

  errorEl.classList.add('hidden');

  if (!oldPass || !newPass || !confirmPass) {
    errorEl.textContent = 'กรุณากรอกข้อมูลให้ครบทุกช่อง';
    errorEl.classList.remove('hidden');
    return;
  }
  if (newPass.length < 8) {
    errorEl.textContent = 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร';
    errorEl.classList.remove('hidden');
    return;
  }
  if (newPass !== confirmPass) {
    errorEl.textContent = 'รหัสผ่านใหม่ที่กรอก 2 ช่องไม่ตรงกัน';
    errorEl.classList.remove('hidden');
    return;
  }

  btn.disabled = true;
  try {
    const ok = await DB.changeOwnPasswordSupabase(currentUser.username, oldPass, newPass);
    if (ok) {
      Toast.show('เปลี่ยนรหัสผ่านเรียบร้อยแล้ว', 'success');
      closeModalDirect();
    } else {
      errorEl.textContent = 'รหัสผ่านเดิมไม่ถูกต้อง';
      errorEl.classList.remove('hidden');
    }
  } catch (e) {
    console.error(e);
    errorEl.textContent = 'เกิดข้อผิดพลาด: ' + e.message;
    errorEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
  }
}

function closeModalDirect() {
  const overlay = document.getElementById('modal-overlay');
  const wrap = document.getElementById('modal-wrap');
  overlay.classList.remove('modal-in');
  overlay.classList.add('modal-out');
  setTimeout(() => {
    overlay.classList.remove('modal-in', 'modal-out');
    overlay.classList.add('hidden');
    wrap.innerHTML = '';
    wrap.style.maxWidth = '600px';
  }, 200);
}

// ── HELPER FUNCTIONS ──────────────────────────────────────────
function formatDate(isoStr) {
  if (!isoStr) return '-';
  try {
    return new Date(isoStr).toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch { return isoStr; }
}

function formatDateTime(isoStr) {
  if (!isoStr) return '-';
  try {
    return new Date(isoStr).toLocaleString('th-TH', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch { return isoStr; }
}

function formatCurrency(n) {
  if (n === null || n === undefined) return '-';
  return Number(n).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function statusBadge(status) {
  const map = {
    'รอตรวจสอบ': 'badge-pending',
    'อนุมัติแล้ว': 'badge-approved',
    'ตีกลับ': 'badge-rejected',
    'รอแก้ไข': 'badge-waiting',
    'รอการอนุมัติ': 'badge-pending',
    'อนุมัติ': 'badge-approved',
    'ฉบับร่าง': 'badge-pending',
  };
  return `<span class="badge ${map[status] || 'badge-pending'}">${status}</span>`;
}

function typeBadge(type) {
  const map = {
    'upsell': 'badge-upsell',
    'crosssell': 'badge-crosssell',
    'product': 'badge-product',
    'service': 'badge-service',
    'IN': 'badge-in',
    'OUT': 'badge-out',
    'TRANSFER': 'badge-transfer',
  };
  const labels = {
    'upsell': 'อัพเซลส์',
    'crosssell': 'ขายเพิ่ม',
    'product': 'ขายสินค้า',
    'service': 'บริการ',
    'IN': 'รับเข้า',
    'OUT': 'เบิกออก',
    'TRANSFER': 'โอนสาขา',
  };
  return `<span class="badge ${map[type] || ''}">${labels[type] || type}</span>`;
}

function getUserName(userId) {
  const user = DB.getUserById(userId);
  return user ? `${user.nickname} (${user.name.split(' ')[0]})` : 'ไม่ทราบ';
}

// Business dates are Thai calendar days. toISOString() is UTC and shows yesterday before 07:00.
function bangkokISO(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function todayISO() {
  return bangkokISO();
}

function getWeekStart(date = new Date()) {
  const d = new Date(bangkokISO(new Date(date)) + 'T00:00:00Z');
  const day = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - (day === 0 ? 6 : day - 1));
  return d.toISOString().slice(0, 10);
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.match(/image.*/)) {
      reject(new Error("Not an image"));
      return;
    }
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 800;
        const MAX_HEIGHT = 800;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        // Convert to highly compressed JPEG to save localStorage space
        resolve(canvas.toDataURL('image/jpeg', 0.6));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// (ออม 26/12) เดิมแปะโค้ดของ onConfirm ลงในปุ่มเป็นข้อความ ตัวแปรที่อยู่นอกฟังก์ชัน (เช่น วันที่ของสรุปรายวัน) จึงหาย กดยืนยันแล้วเงียบ
// แก้เป็นเก็บฟังก์ชันจริงไว้แล้วเรียกตรงๆ
let confirmDialogCb = null;
function confirmDialogRun() {
  const fn = confirmDialogCb; confirmDialogCb = null;
  try { if (typeof fn === 'function') fn(); } finally { closeModalDirect(); }
}
function confirmDialog(msg, onConfirm) {
  confirmDialogCb = onConfirm;
  const html = `
    <div class="modal">
      <div class="modal-header">
        <h3 class="modal-title"><i data-lucide="help-circle"></i> ยืนยัน</h3>
        <button class="modal-close btn btn-ghost btn-sm" onclick="closeModalDirect()"><i data-lucide="x"></i></button>
      </div>
      <div class="modal-body">
        <p>${msg}</p>
      </div>
      <div class="modal-footer">
        <button class="btn btn-ghost" onclick="closeModalDirect()">ยกเลิก</button>
        <button class="btn btn-danger" onclick="confirmDialogRun()">ยืนยัน</button>
      </div>
    </div>`;
  openModal(html);
}

// ── Module render functions are defined in js/modules/*.js ────
// DO NOT redefine them here — they are loaded before app.js


// ── ตาราง: จัดคอลัมน์ข้อความยาวชิดซ้าย (คุณออม 18/10 ข้อ 20) ───────────
// หัวคอลัมน์ที่เป็นชื่อ/รายการ/หมายเหตุ → ทั้งคอลัมน์ชิดซ้าย ที่เหลือกึ่งกลาง (CSS ใน staff-ui.css)
const TABLE_TEXT_HEADERS = /ชื่อ|รายการ|สินค้า|ลูกค้า|โปรแกรม|หมายเหตุ|ข้อผิดพลาด|รายละเอียด|ผู้ขาย|แหล่งที่มา|ชุดข้อมูล|ของ$/;
function alignTableColumns(root) {
  (root || document).querySelectorAll('table').forEach(table => {
    const heads = table.querySelectorAll('thead th');
    if (!heads.length) return;
    // มือถือ: แต่ละแถวแสดงเป็นการ์ด — ใส่ชื่อคอลัมน์ไว้ในแต่ละช่อง (CSS ใช้ data-label)
    const names = [...heads].map(th => th.textContent.trim());
    table.querySelectorAll('tbody tr').forEach(tr => {
      if (tr.children.length !== heads.length) return;
      [...tr.children].forEach((td, i) => { if (td.dataset.label !== names[i]) td.dataset.label = names[i]; });
    });
    table.classList.add('card-table');
    const textCols = [];
    heads.forEach((th, i) => { if (TABLE_TEXT_HEADERS.test(th.textContent.trim())) { th.classList.add('col-text'); textCols.push(i); } });
    if (!textCols.length) return;
    table.querySelectorAll('tbody tr').forEach(tr => {
      if (tr.children.length !== heads.length) return; // แถวรวมช่อง (colspan) ไม่ต้องจัด
      textCols.forEach(i => tr.children[i]?.classList.add('col-text'));
    });
  });
}
let _alignTimer = null;
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.documentElement) {
  new MutationObserver(() => { clearTimeout(_alignTimer); _alignTimer = setTimeout(() => alignTableColumns(), 60); })
    .observe(document.documentElement, { childList: true, subtree: true });
}
