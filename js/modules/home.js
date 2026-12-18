/**
 * ARANA Staff — หน้าแรก (คุณออม 13/11)
 * js/modules/home.js
 * - ทักทาย + สาขา + วันที่
 * - การ์ด "ผลงานวันนี้" 3 กล่องเท่ากัน: ค่ามือ / ค่าคอม / รวมได้ (ยอดของตัวเอง รวมรายการที่รอผู้ตรวจด้วย)
 * - ปุ่มทางลัดไปเมนูเดิม แสดงเฉพาะเมนูที่คนนั้นเปิดได้อยู่แล้ว (canAccess) — ไม่ได้เพิ่มสิทธิ์ให้ใคร
 * หน้านี้แสดงผลอย่างเดียว ใช้ฟังก์ชันอ่านข้อมูลเดิม ไม่บันทึก/ไม่แก้ข้อมูล
 */
const homeEsc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const homeNum = v => Number(v || 0).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const HOME_FRESH_MS = 10 * 1000; // ป้ายใบโอนรอรับ: กลับมาหน้าแรกภายใน 10 วินาที ใช้ค่าเดิมไปก่อน
// (คุณออม 13/11 แก้หลังตรวจ) ยอดผลงานวันนี้: จำไว้ 5 นาที ไม่โหลดซ้ำทุกครั้งที่กลับหน้าแรก/เปลี่ยนสาขา
// โหลดใหม่เมื่อ: ครบ 5 นาที · เพิ่งไปหน้าที่ทำให้ยอดเปลี่ยนได้ (ส่งค่าคอม / มัดจำ / ผลงานของฉัน) · กด "ลองใหม่" / "อัปเดตยอด"
const HOME_EARN_FRESH_MS = 5 * 60 * 1000;
const HOME_EARN_DIRTY_ROUTES = ['opd', 'deposit', 'history'];

let homeSeq = 0;          // เลขรอบการวาดหน้า — โหลดเสร็จช้าแล้วคนเปลี่ยนหน้าไปแล้ว จะไม่เขียนทับ
let homeEarn = null;      // { key, fee, comm, count, at } ยอดวันนี้ล่าสุดที่โหลดสำเร็จ
let homeEarnJob = null;   // { key, promise } กำลังโหลดอยู่ (กันโหลดซ้อน)
let homeIncoming = null;  // { key, count, at } ใบโอนที่รอนับรับของสาขาที่เลือก

function homeCan(route) { return typeof canAccess === 'function' && canAccess(route); }
function homeAlive(seq) {
  return seq === homeSeq && typeof currentRoute !== 'undefined' && currentRoute === 'home' && !!document.getElementById('rd-home');
}
function homeEarnKey() { return (currentUser ? currentUser.id : '') + '|' + todayISO(); }
let homeEarnDirty = false; // เพิ่งไปหน้าที่ยอดอาจเปลี่ยน → กลับหน้าแรกแล้วโหลดใหม่ 1 ครั้ง
let homeEarnErr = '';      // เหตุที่โหลดไม่สำเร็จครั้งล่าสุด: 'session' (หมดเวลาใช้งาน) | 'net'
// app.js เรียกทุกครั้งที่เปลี่ยนหน้า — จดไว้เฉย ๆ ว่ายอดอาจเปลี่ยน ไม่ได้โหลดอะไร
function homeMarkLeft(route) { if (HOME_EARN_DIRTY_ROUTES.includes(route)) homeEarnDirty = true; }
// ทีมหลังบ้าน (ผู้ตรวจ/ผู้ดูแลระบบ): ฐานข้อมูลส่งบิลของทุกคนมาให้ → ไม่โหลดเองตอนเปิดหน้าแรก ให้กด "ดูยอดวันนี้" เมื่ออยากดู
function homeEarnOnDemand() { return !!currentUser && currentUser.role !== 'Frontdesk'; }
function homeIncomingKey() { return (currentUser ? currentUser.id : '') + '|' + (currentBranch || ''); }

// ปุ่มทางลัด 1 ใบ — o: { title, sub, icon, tone, cls, badgeId, subId }
function homeTile(route, o) {
  const row = o.cls === 'big' || o.cls === 'wide';
  const ic = `<span class="rd-tile-ic${o.tone ? ' ' + o.tone : ''}"><i data-lucide="${o.icon}"></i></span>`;
  const badge = o.badgeId ? `<span class="rd-tile-badge" id="${o.badgeId}" hidden></span>` : '';
  const sub = `<small${o.subId ? ` id="${o.subId}"` : ''}>${homeEsc(o.sub)}</small>`;
  return `<button type="button" class="rd-tile${o.cls ? ' ' + o.cls : ''}" onclick="navigate('${route}')">
    ${row ? `${ic}<span class="rd-tile-tx"><b>${homeEsc(o.title)}</b>${sub}</span>${badge}`
          : `<span class="rd-tile-top">${ic}${badge}</span><b>${homeEsc(o.title)}</b>${sub}`}
  </button>`;
}
// แถวรายการในกล่อง "อื่น ๆ"
function homeRow(onclick, icon, label, extra) {
  return `<button type="button" class="rd-row" onclick="${onclick}">
    <i data-lucide="${icon}"></i><span class="rd-row-tx">${homeEsc(label)}</span>${extra || ''}<i data-lucide="chevron-right" class="rd-row-go"></i>
  </button>`;
}

function renderHome(container) {
  const seq = ++homeSeq;
  const staffMode = typeof isStaffMode === 'function' && isStaffMode();

  // ── ทักทาย ──
  const nick = (currentUser.nickname || String(currentUser.name || '').split(' ')[0] || '').trim();
  let dateText = '';
  try { dateText = new Date().toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' }); } catch (e) { dateText = todayISO(); }

  // ── การ์ดผลงานวันนี้: เฉพาะคนที่เปิดหน้า "ผลงานของฉัน" ได้ ──
  const showEarn = homeCan('history');
  const earnHtml = showEarn ? `
    <section class="rd-card rd-earn rd-home-earn" id="rd-home-earn" aria-live="polite">
      <div class="rd-earn-head">
        <h2>ผลงานวันนี้</h2>
        <button type="button" class="rd-link" onclick="homeOpenToday()">ดูรายละเอียด <i data-lucide="chevron-right"></i></button>
      </div>
      <div class="rd-earn-3">
        <div><small>ค่ามือ</small><b id="rd-earn-fee">–</b></div>
        <div><small>ค่าคอม</small><b id="rd-earn-comm">–</b></div>
        <div class="money"><small>รวมได้</small><b id="rd-earn-total">–</b></div>
      </div>
      <p class="rd-earn-note" id="rd-earn-note"></p>
    </section>` : '';

  // ── ปุ่มทางลัด ──
  const mainTiles = [];
  if (homeCan('opd')) mainTiles.push(homeTile('opd', { cls: 'big', icon: 'clipboard-plus', title: 'ส่งค่าคอมมิชชั่น ค่ามือ (แนบ OPD)', sub: 'รวมมัดจำปกติที่หน้าร้าน' }));
  if (homeCan('deposit')) mainTiles.push(homeTile('deposit', { cls: 'wide', icon: 'message-circle', title: 'มัดจำทางแชท', sub: 'เฉพาะปิดยอดได้ทางแชท' }));
  // (คุณออม 14/11) เทียบยอดกับ ERP — แสดงเฉพาะคนที่เปิดเมนูนี้ได้
  if (homeCan('erp_compare')) mainTiles.push(homeTile('erp_compare', { cls: 'wide', icon: 'git-compare', title: 'เทียบกับ ERP', sub: 'ยอดค่ามือ/ค่าคอมรอบเงินเดือนนี้' }));

  const stockTiles = [];
  if (homeCan('inventory-out')) stockTiles.push(homeTile('inventory-out', { icon: 'package-minus', tone: 'out', title: 'เบิกใช้', sub: 'ของใช้ในสาขา' }));
  if (homeCan('inventory-in')) stockTiles.push(homeTile('inventory-in', { icon: 'package-plus', tone: 'in', title: 'รับเข้า', sub: 'ของจากผู้ขาย' }));
  if (homeCan('inventory-transfer')) stockTiles.push(homeTile('inventory-transfer', { icon: 'truck', tone: 'trf', title: 'โอนออก', sub: 'ส่งไปสาขาอื่น' }));
  if (homeCan('inventory-receive')) stockTiles.push(homeTile('inventory-receive', { icon: 'package-check', tone: 'trf', title: 'รับโอน', sub: 'ของจากสาขาอื่น', badgeId: 'rd-home-incoming', subId: 'rd-home-incoming-sub' }));

  const tilesHtml = (mainTiles.length || stockTiles.length) ? `
    <div class="rd-home-tiles">
      ${mainTiles.length ? `<div class="rd-sec">ค่ามือ · ค่าคอม · มัดจำ</div><div class="rd-tiles">${mainTiles.join('')}</div>` : ''}
      ${stockTiles.length ? `<div class="rd-sec">คลังสินค้า</div><div class="rd-tiles rd-tiles-stock">${stockTiles.join('')}</div>` : ''}
    </div>` : '';

  // ── อื่น ๆ ──
  const moreRows = [];
  const hasDraftForms = typeof Drafts !== 'undefined' && typeof DRAFT_KINDS !== 'undefined' && Object.values(DRAFT_KINDS).some(k => homeCan(k.route));
  if (hasDraftForms) moreRows.push(homeRow('homeOpenDrafts()', 'file-clock', 'แบบร่างของฉัน', '<span class="rd-draft-pill" id="rd-home-draft" hidden></span>'));
  if (homeCan('stockcard')) moreRows.push(homeRow("navigate('stockcard')", 'book-open', 'สต๊อกการ์ด'));
  if (homeCan('weeklycount')) moreRows.push(homeRow("navigate('weeklycount')", 'calendar-check', 'เช็คสต๊อกประจำสัปดาห์'));
  if (homeCan('gallery')) moreRows.push(homeRow("navigate('gallery')", 'images', 'คลังรูปภาพ'));

  // ── งานหลังบ้าน: เฉพาะคนที่มีเมนูหลังบ้านอยู่แล้ว และไม่ได้อยู่ในโหมดพนักงาน ──
  const backRows = [];
  const backKeys = ['audit_dashboard', 'audit', 'balance', 'settings', 'admin'];
  if (!staffMode && backKeys.some(r => homeCan(r))) {
    ['audit_dashboard', 'audit', 'balance', 'reports', 'settings', 'admin'].forEach(r => {
      if (homeCan(r)) backRows.push(homeRow(`navigate('${r}')`, ROUTES[r].icon, ROUTES[r].label));
    });
  }

  const moreHtml = (moreRows.length || backRows.length) ? `
    <div class="rd-home-more">
      ${moreRows.length ? `<div class="rd-sec">อื่น ๆ</div><div class="rd-card rd-list">${moreRows.join('')}</div>` : ''}
      ${backRows.length ? `<div class="rd-sec">งานหลังบ้าน</div><div class="rd-card rd-list">${backRows.join('')}</div>` : ''}
    </div>` : '';

  // (คุณออม 13/11 แก้หลังตรวจ) อยู่ในโหมดพนักงาน → บอกไว้บนหน้าแรกเสมอ พร้อมปุ่มกลับ (เข้าระบบวันถัดไปจะได้ไม่งงว่าเมนูหลังบ้านหายไปไหน)
  const modeHtml = staffMode ? `
      <div class="rd-mode-bar" role="status">
        <i data-lucide="smartphone"></i><span class="rd-mode-tx">อยู่ในโหมดพนักงาน · ซ่อนเมนูหลังบ้านไว้</span>
        <button type="button" class="rd-mode-back" onclick="toggleStaffMode()">กลับโหมดหลังบ้าน</button>
      </div>` : '';

  // ── มือถือของพนักงาน (คุณออม 18/12): โถงไอคอนแทนเมนูด้านข้าง ──
  if (typeof isMShell === 'function' && isMShell()) {
    const hub = (onclick, icon, label, extra) => `<button type="button" class="mh-ic" onclick="${onclick}"><span class="mh-ic-box"><i data-lucide="${icon}"></i>${extra || ''}</span><b>${homeEsc(label)}</b></button>`;
    const icons = [];
    if (homeCan('opd')) icons.push(hub("navigate('opd')", 'clipboard-plus', 'ส่งค่ามือ / ค่าคอม'));
    if (homeCan('deposit')) icons.push(hub("navigate('deposit')", 'message-circle', 'มัดจำทางแชท'));
    if (homeCan('history')) icons.push(hub("navigate('history')", 'bar-chart-3', 'ผลงานของฉัน'));
    if (homeCan('erp_compare')) icons.push(hub("navigate('erp_compare')", 'git-compare', 'เทียบกับ ERP'));
    if (hasDraftForms) icons.push(hub('homeOpenDrafts()', 'file-clock', 'แบบร่างของฉัน', '<span class="rd-draft-pill mh-badge" id="rd-home-draft" hidden></span>'));
    // ปุ่มกลับโหมดหลังบ้านเป็นไอคอนตัวสุดท้าย เฉพาะคนที่มีเมนูหลังบ้าน (คุณออม 18/12 · ไม่ใช้แถบด้านบน จอมือถือเล็ก)
    if (staffMode) icons.push(hub('toggleStaffMode()', 'monitor', 'กลับโหมดหลังบ้าน').replace('class="mh-ic"', 'class="mh-ic mh-ic-alt"'));
    container.innerHTML = `
      <div class="rd-home mh-home" id="rd-home">
        ${earnHtml}
        <div class="rd-sec">ค่ามือ / ค่าคอม</div>
        <div class="mh-grid">${icons.join('')}</div>
      </div>`;
    lucide.createIcons();
    homePaintDrafts();
    homeWatchEarnSize();
    if (showEarn) homeLoadEarn(seq, false);
    return;
  }

  const gridCls = ['rd-home-grid', tilesHtml ? 'has-tiles' : 'solo', showEarn ? '' : 'no-earn'].filter(Boolean).join(' ');
  container.innerHTML = `
    <div class="rd-home" id="rd-home">
      <header class="rd-hello">
        <h1>สวัสดีค่ะ${nick ? ' คุณ' + homeEsc(nick) : ''}</h1>
        <p>สาขา${homeEsc(currentBranch || '-')} · ${homeEsc(dateText)}</p>
      </header>${modeHtml}
      <div class="${gridCls}">${earnHtml}${tilesHtml}${moreHtml}</div>
    </div>`;
  lucide.createIcons();

  homePaintDrafts();
  homeWatchEarnSize();
  // โหลดตัวเลขทีหลัง ไม่ให้ปุ่มทางลัดต้องรอ
  if (showEarn) homeLoadEarn(seq, false);
  if (homeCan('inventory-receive')) homeLoadIncoming(seq);
}

// ── ผลงานวันนี้ ───────────────────────────────────────────────
// กด "ดูรายละเอียด" → เปิดหน้า "ผลงานของฉัน" ที่แท็บค่ามือ/ค่าคอม และเลือกช่วง "วันนี้" ให้เลย ยอดจะได้ตรงกับการ์ดที่เพิ่งกด
// ตั้งแค่ช่วงเวลา ไม่สั่งคำนวณเอง — หน้านั้นคำนวณเองเมื่อโหลดบิลเสร็จ (กันคำนวณจากข้อมูลเก่า)
function homeOpenToday() {
  if (!homeCan('history')) return;
  if (typeof mineSumTab !== 'undefined') mineSumTab = 'comm'; // ตั้งก่อนเปิดหน้า จะได้ไม่ไปโหลดแท็บคลังสินค้าที่เปิดค้างไว้ครั้งก่อน
  navigate('history');
  if (typeof currentRoute === 'undefined' || currentRoute !== 'history' || !document.getElementById('sum-period-seg')) return;
  if (typeof summaryLayoutPeriod !== 'undefined') summaryLayoutPeriod = 'today';
  if (typeof sumPeriodPaint === 'function') sumPeriodPaint();
}

// ทีมหลังบ้านได้บิลของทุกคนมาจากฐานข้อมูล → คัดเหลือเฉพาะรายการที่ตัวเองเป็นคนส่ง การ์ดนี้จึงเป็น "ของฉัน" จริง
// คืน null = ข้อมูลไม่บอกว่าใครส่ง (แยกของตัวเองไม่ได้) → ไม่แสดงยอด ดีกว่าแสดงยอดของทั้งคลินิก
function homeOwnOnly(remote) {
  if (!currentUser || currentUser.role === 'Frontdesk') return remote;
  const me = currentUser.id;
  const allLines = (remote.services || []).concat(remote.sales || []);
  if (allLines.length && !allLines.some(x => x.createdBy != null)) return null;
  const services = (remote.services || []).filter(x => x.createdBy === me);
  const sales = (remote.sales || []).filter(x => x.createdBy === me);
  const ids = new Set(services.concat(sales).map(x => x.billId));
  return { bills: remote.bills.filter(b => ids.has(b.id)), services, sales };
}

// ใช้สูตรเดียวกับหน้า "ผลงานของฉัน" (sumRows) ยอดจึงตรงกันทุกบาท
// สลับข้อมูลเข้าไปคำนวณชั่วคราว แล้วคืนค่าเดิมทันที — ไม่กระทบข้อมูลของหน้าอื่น
function homeTodayTotals(remote, deposits) {
  const own = homeOwnOnly(remote);
  if (!own) return { fee: 0, comm: 0, count: 0, unknown: true };
  const keepRemote = historyRemote, keepDeposits = summaryDeposits;
  let rows = [];
  try {
    historyRemote = own; summaryDeposits = deposits || [];
    rows = sumRows();
  } finally {
    historyRemote = keepRemote; summaryDeposits = keepDeposits;
  }
  const today = todayISO();
  rows = rows.filter(r => r.date === today);
  return {
    fee: rows.reduce((n, r) => n + Number(r.fee || 0), 0),
    comm: rows.reduce((n, r) => n + Number(r.earned || 0), 0),
    count: rows.length
  };
}

// โหลดบิลของฉัน + มัดจำของฉัน → true เมื่อได้ยอดใหม่ (ไม่โยนข้อผิดพลาดออกไป แต่จดเหตุไว้ใน homeEarnErr)
async function homeFetchEarn(key) {
  homeEarnErr = '';
  try {
    if (typeof sumRows !== 'function') { homeEarnErr = 'net'; return false; }
    if (!DB._sessionToken()) { homeEarnErr = 'session'; return false; } // หมดเวลาใช้งานแล้ว ไม่ต้องยิงไปให้เสียเวลา
    const [remote, deposits] = await Promise.all([DB.getMyBillsSupabase(), DB.getMyDepositsSupabase()]);
    // ไม่มีข้อมูลจริงจากฐานข้อมูล = ห้ามคำนวณ (ไม่งั้นจะไปหยิบข้อมูลตัวอย่างในเครื่องมาแสดง)
    if (!remote || !Array.isArray(remote.bills)) { homeEarnErr = 'net'; return false; }
    if (!currentUser || key !== homeEarnKey()) { homeEarnErr = 'net'; return false; } // ออกจากระบบ/เปลี่ยนคน/ข้ามวันระหว่างโหลด
    homeEarn = Object.assign({ key, at: Date.now() }, homeTodayTotals(remote, deposits));
    homeEarnDirty = false;
    return true;
  } catch (e) {
    console.warn('หน้าแรก: โหลดผลงานวันนี้ไม่สำเร็จ', e);
    const msg = String((e && e.message) || '');
    let noToken = false;
    try { noToken = !DB._sessionToken(); } catch (e2) { /* ignore */ }
    homeEarnErr = /SESSION_(INVALID|EXPIRED|REQUIRED)/.test(msg) || noToken ? 'session' : 'net';
    return false;
  }
}

async function homeLoadEarn(seq, force) {
  if (!currentUser) return;
  const key = homeEarnKey();
  const cached = homeEarn && homeEarn.key === key ? homeEarn : null;
  const onDemand = homeEarnOnDemand();
  if (!force) {
    // ยอดที่จำไว้ยังใช้ได้ → ไม่โหลดซ้ำ (กลับหน้าแรก / เปลี่ยนสาขา ไม่ทำให้โหลดใหม่ เพราะยอดนี้ไม่ขึ้นกับสาขา)
    const fresh = cached && !homeEarnDirty && (onDemand || Date.now() - cached.at < HOME_EARN_FRESH_MS);
    if (fresh) { homePaintEarn('ok', cached); return; }
    if (!cached && onDemand) { homePaintEarn('idle', null); return; }
  }
  homePaintEarn(cached ? 'ok' : 'loading', cached);

  if (!homeEarnJob || homeEarnJob.key !== key) {
    const job = { key };
    job.promise = homeFetchEarn(key).then(ok => { if (homeEarnJob === job) homeEarnJob = null; return ok; });
    homeEarnJob = job;
  }
  const ok = await homeEarnJob.promise;
  if (!homeAlive(seq)) return;
  const now = homeEarn && homeEarn.key === key ? homeEarn : null;
  homePaintEarn(ok && now ? 'ok' : (now ? 'stale' : 'error'), now);
}
function homeReloadEarn() { homeLoadEarn(homeSeq, true); }
// หมดเวลาใช้งาน → พากลับหน้าเข้าสู่ระบบด้วยขั้นตอนออกจากระบบเดิม
function homeRelogin() { if (typeof doLogout === 'function') doLogout(); }

// state: idle (ยังไม่โหลด รอกด) | loading | ok | stale (มียอดเก่า แต่โหลดใหม่ไม่สำเร็จ) | error
function homePaintEarn(state, d) {
  const box = document.getElementById('rd-home-earn');
  if (!box) return;
  const show = d && !d.unknown;
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  set('rd-earn-fee', show ? homeNum(d.fee) : '–');
  set('rd-earn-comm', show ? homeNum(d.comm) : '–');
  set('rd-earn-total', show ? homeNum(Number(d.fee || 0) + Number(d.comm || 0)) : '–');
  box.classList.toggle('is-loading', state === 'loading');
  homeFitEarn();
  const note = document.getElementById('rd-earn-note');
  if (!note) return;
  const onDemand = homeEarnOnDemand();
  if (state === 'loading') { note.textContent = 'กำลังโหลดยอดวันนี้…'; return; }
  if (state === 'idle') {
    note.innerHTML = `<span>ยอดเฉพาะรายการที่ส่งเอง</span>
      <button type="button" class="rd-link" onclick="homeReloadEarn()">ดูยอดวันนี้</button>`;
    return;
  }
  if (state === 'ok') {
    let text = d && d.unknown ? 'ดูยอดได้ที่หน้า ผลงานของฉัน'
      : d && d.count ? 'หน่วย: บาท · รวมรายการที่รอผู้ตรวจด้วย' : 'วันนี้ยังไม่มีรายการ';
    if (!onDemand) { note.textContent = text; return; }
    if (d && !d.unknown) text += ' · เฉพาะที่ส่งเอง';
    note.innerHTML = `<span>${homeEsc(text)}</span>
      <button type="button" class="rd-link" onclick="homeReloadEarn()">อัปเดตยอด</button>`;
    return;
  }
  // หมดเวลาใช้งาน: กด "ลองใหม่" กี่ครั้งก็ไม่ผ่าน → บอกตรง ๆ ให้เข้าสู่ระบบใหม่
  if (homeEarnErr === 'session') {
    note.innerHTML = `<span class="rd-earn-warn"><i data-lucide="alert-circle"></i>หมดเวลาใช้งาน กรุณาเข้าสู่ระบบใหม่</span>
      <button type="button" class="rd-link" onclick="homeRelogin()">เข้าสู่ระบบใหม่</button>`;
    lucide.createIcons();
    return;
  }
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  let msg = offline ? 'ไม่มีสัญญาณอินเทอร์เน็ต' : 'โหลดยอดไม่สำเร็จ';
  if (state === 'stale' && d) {
    let at = '';
    try { at = new Date(d.at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }); } catch (e) { /* ignore */ }
    msg += ` · ยอดที่เห็นเป็นของเวลา ${at} น.`;
  }
  note.innerHTML = `<span class="rd-earn-warn"><i data-lucide="wifi-off"></i>${homeEsc(msg)}</span>
    <button type="button" class="rd-link" onclick="homeReloadEarn()">ลองใหม่</button>`;
  lucide.createIcons();
}

// กล่องแคบแล้วตัวเลขยาว → ย่อตัวเลขทั้ง 3 กล่องลงเท่ากันจนพอดี ไม่ให้ล้นหรือตกบรรทัด (เล็กสุด 14px ตามที่คุณออมกำหนด 29/10)
function homeFitEarn() {
  const els = ['rd-earn-fee', 'rd-earn-comm', 'rd-earn-total'].map(id => document.getElementById(id)).filter(Boolean);
  if (!els.length || typeof getComputedStyle !== 'function') return;
  els.forEach(e => { e.style.fontSize = ''; });
  let size = parseFloat(getComputedStyle(els[0]).fontSize) || 20;
  let guard = 0;
  while (size > 14 && guard++ < 16 && els.some(e => e.scrollWidth > e.clientWidth + 0.5)) {
    size -= 1;
    els.forEach(e => { e.style.fontSize = size + 'px'; });
  }
}
let homeFitWatch = null, homeFitWidth = 0;
function homeWatchEarnSize() {
  if (homeFitWatch) { try { homeFitWatch.disconnect(); } catch (e) { /* ignore */ } homeFitWatch = null; }
  const box = document.getElementById('rd-home-earn');
  if (!box) return;
  homeFitWidth = 0;
  if (typeof ResizeObserver !== 'undefined') {
    homeFitWatch = new ResizeObserver(entries => {
      const w = Math.round(entries[0].contentRect.width);
      if (w === homeFitWidth) return; // สนใจเฉพาะความกว้างที่เปลี่ยน (หมุนจอ / พับเมนูซ้าย)
      homeFitWidth = w;
      homeFitEarn();
    });
    homeFitWatch.observe(box);
  }
  // ฟอนต์โหลดเสร็จทีหลัง ความกว้างตัวเลขเปลี่ยน → วัดใหม่อีกรอบ
  if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
    document.fonts.ready.then(() => homeFitEarn()).catch(() => {});
  }
}

// ── ใบโอนที่รอนับรับของสาขานี้ (ป้ายแดงบนปุ่ม "รับโอน") ─────────
async function homeLoadIncoming(seq) {
  if (!currentUser) return;
  const key = homeIncomingKey();
  const cached = homeIncoming && homeIncoming.key === key ? homeIncoming : null;
  homePaintIncoming();
  if (cached && Date.now() - cached.at < HOME_FRESH_MS) return;
  let count = null;
  try {
    const rows = await DB.listIncomingTransfersSupabase(currentBranch);
    count = Array.isArray(rows) ? rows.length : 0;
  } catch (e) { count = null; } // โหลดไม่ได้ (เช่น ไม่ใช่สาขาตัวเอง) = ไม่แสดงป้าย
  if (count == null) { if (homeIncoming && homeIncoming.key === key) homeIncoming = null; }
  else homeIncoming = { key, count, at: Date.now() };
  if (homeAlive(seq)) homePaintIncoming();
}
function homePaintIncoming() {
  const badge = document.getElementById('rd-home-incoming');
  const sub = document.getElementById('rd-home-incoming-sub');
  if (!badge) return;
  const n = homeIncoming && homeIncoming.key === homeIncomingKey() ? Number(homeIncoming.count || 0) : 0;
  badge.hidden = !(n > 0);
  badge.textContent = n > 0 ? String(n) : '';
  if (sub) sub.textContent = n > 0 ? `มี ${n} ใบรอนับรับ` : 'ของจากสาขาอื่น';
}

// ── แบบร่างของฉัน ─────────────────────────────────────────────
function homePaintDrafts() {
  const pill = document.getElementById('rd-home-draft');
  if (!pill) return;
  const n = typeof Drafts !== 'undefined' && Array.isArray(Drafts.list) ? Drafts.list.length : 0;
  pill.hidden = !(n > 0);
  pill.textContent = n > 0 ? `ร่าง ${n}` : '';
}
function homeOpenDrafts() { if (typeof Drafts !== 'undefined') Drafts.showAll(); }

// รายการร่างโหลดเสร็จ/เปลี่ยนเมื่อไร ให้ตัวเลขบนหน้าแรกเปลี่ยนตาม (ครอบของเดิม ไม่แก้การทำงานเดิม)
if (typeof Drafts !== 'undefined' && typeof Drafts.paint === 'function') {
  const homeOrigDraftsPaint = Drafts.paint;
  Drafts.paint = function () {
    const out = homeOrigDraftsPaint.apply(this, arguments);
    try { homePaintDrafts(); } catch (e) { /* ignore */ }
    return out;
  };
}
