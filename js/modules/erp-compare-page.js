// ============================================================
// หน้า "เทียบกับ ERP" (คุณออม 14/11) — SQL ไฟล์ 33 · ตรรกะจับคู่อยู่ที่ js/erp-compare.js
//   พนักงาน: เห็นเฉพาะของตัวเอง (ฐานข้อมูลคัดให้) — ภาพตัวอย่าง s-cmp
//   ผู้ตรวจ / บัญชี / ผู้ดูแลระบบ: สรุปรายคน กดชื่อเพื่อกางรายการที่ไม่ตรง — ภาพตัวอย่าง s-pc3
//   ไม่ตรง → "ERP ผิด แจ้งหน้าร้านแก้" (ส่งเข้าเมนูใน ERP) หรือ "ฉันส่งผิดเอง แจ้งผู้ตรวจ" · ทุกเรื่องยกเลิกได้ถ้ายังไม่มีใครจัดการ
//   ยังไม่รันไฟล์ 33 → ขึ้น "ยังไม่เปิดใช้" ไม่ขึ้น error
// ERP คือยอดที่ใช้จ่ายเงินเดือน หน้านี้แค่ตรวจทาน
// ============================================================
// (คุณออม 18/12) แบ่ง 2 แท็บ: ค่าคอมมิชชั่น (เทียบทีละรายการ) · ค่ามือ (เทียบยอดรวมรายวัน — น้องยังส่งค่ามือเป็นยอดรวมทั้งวัน)
//   พนักงานเห็นเฉพาะของตัวเองทั้งสองแท็บ · ทีมตรวจเห็นทุกคน
const cmpState = { period: null, data: null, res: null, view: 'problem', branch: '', open: {}, items: [], people: [], seq: 0, tab: 'comm' };
const CMP_KIND_COMM = 'ค่าคอม';

function cmpEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function cmpMoney(n) { return (typeof formatCurrency === 'function') ? formatCurrency(n) : String(n); }
function cmpSigned(n) { const v = Math.round(Number(n || 0) * 100) / 100; return (v > 0 ? '+' : v < 0 ? '−' : '') + cmpMoney(Math.abs(v)); }
const CMP_TH_MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
function cmpDay(d) { const p = String(d || '').slice(0, 10).split('-').map(Number); return p.length === 3 && p[1] ? `${p[2]} ${CMP_TH_MON[p[1] - 1]}` : '-'; }
// วันที่แบบ 17/12/2569
function cmpDateBE(d) { const p = String(d || '').slice(0, 10).split('-'); return p.length === 3 && p[0] ? `${p[2]}/${p[1]}/${Number(p[0]) + 543}` : '-'; }
// (คุณออม 18/12) เรียงรายการตามวันที่ ใหม่ → เก่า และคั่นหัวข้อวันที่ทุกครั้งที่ขึ้นวันใหม่
function cmpCards(list, actions) {
  const sorted = list.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  let last = null, out = '';
  sorted.forEach(it => {
    const d = String(it.date || '').slice(0, 10);
    if (d !== last) { last = d; out += `<div class="cmp-date">${cmpDateBE(d)} · ${sorted.filter(x => String(x.date || '').slice(0, 10) === d).length} รายการ</div>`; }
    out += cmpCard(it, actions);
  });
  return out;
}
function cmpIsAll() { return !!(cmpState.data && cmpState.data.scope === 'all'); }
function cmpUserLabel(id, fallback) {
  const u = ((cmpState.data && cmpState.data.users) || []).find(x => x.id === id);
  return u ? (u.nickname || u.name || fallback || '-') : (fallback || 'ไม่พบชื่อในระบบนี้');
}

function renderErpCompare(container) {
  if (typeof ErpCompare === 'undefined') { container.innerHTML = '<div class="glass-card cmp-off">โหลดหน้าไม่ครบ กรุณารีเฟรช</div>'; return; }
  const opts = ErpCompare.periodOptions(todayISO(), 6);
  if (!cmpState.period || !opts.some(p => p.from === cmpState.period.from)) cmpState.period = opts[0];
  const tabs = `<div class="cmp-tabs" role="tablist">
      <button role="tab" class="${cmpState.tab === 'comm' ? 'on' : ''}" onclick="cmpPickTab('comm')">ค่าคอมมิชชั่น</button>
      <button role="tab" class="${cmpState.tab === 'hand' ? 'on' : ''}" onclick="cmpPickTab('hand')">ค่ามือ</button></div>`;
  if (cmpState.tab === 'hand' && typeof renderHandfeeDaily === 'function') {
    // แท็บค่ามือ: ใช้หน้าจอเทียบค่ามือรวมรายวันตัวเดียวกับห้องตรวจ (รอบเดียวกับที่เลือกไว้)
    container.innerHTML = `<div class="cmp-wrap" id="cmp-root">${tabs}<div id="cmp-hand"></div></div>`;
    hfdState.period = cmpState.period;
    renderHandfeeDaily(document.getElementById('cmp-hand'));
    return;
  }
  container.innerHTML = `
    <div class="cmp-wrap" id="cmp-root">
      ${tabs}
      <div class="cmp-bar">
        <select class="form-select" id="cmp-period" onchange="cmpPickPeriod(this.value)" aria-label="รอบเงินเดือน">
          ${opts.map(p => `<option value="${p.from}|${p.to}" ${p.from === cmpState.period.from ? 'selected' : ''}>รอบ ${cmpEsc(p.label)}</option>`).join('')}
        </select>
        <span id="cmp-branch-box"></span>
        <button class="btn btn-ghost cmp-reload" onclick="cmpLoad()" title="โหลดใหม่" aria-label="โหลดใหม่"><i data-lucide="refresh-cw"></i><span class="cf-long"> โหลดใหม่</span></button>
      </div>
      <div class="cmp-note"><span class="cf-long">เทียบค่าคอมมิชชั่นทีละรายการ · ยอดใน ERP คือยอดที่ใช้จ่ายเงินเดือน ตรวจให้ครบก่อนปิดรอบวันที่ 25 · ค่ามือดูที่แท็บ "ค่ามือ"</span><span class="cf-short">ยอด ERP = ยอดจ่ายเงินเดือน · ตรวจก่อนวันที่ 25</span></div>
      <div id="cmp-body"><div class="glass-card cmp-off">กำลังโหลด…</div></div>
    </div>`;
  if (typeof lucide !== 'undefined') lucide.createIcons();
  cmpLoad();
}

function cmpPickTab(tab) {
  // เปลี่ยนแท็บแล้วคงรอบเงินเดือนที่เลือกไว้
  if (cmpState.tab === 'hand' && typeof hfdState !== 'undefined' && hfdState.period) cmpState.period = hfdState.period;
  cmpState.tab = tab === 'hand' ? 'hand' : 'comm';
  const root = document.getElementById('cmp-root');
  if (root && root.parentElement) renderErpCompare(root.parentElement);
}

function cmpPickPeriod(v) {
  const [from, to] = String(v).split('|');
  cmpState.period = { from, to, label: ErpCompare.periodLabel(from, to) };
  cmpState.open = {};
  cmpLoad();
}

async function cmpLoad() {
  const seq = ++cmpState.seq;
  const body = document.getElementById('cmp-body');
  if (!body) return;
  body.innerHTML = '<div class="glass-card cmp-off">กำลังโหลด…</div>';
  let data;
  try { data = await DB.erpCompareDataSupabase(cmpState.period.from, cmpState.period.to); }
  catch (e) {
    if (seq !== cmpState.seq) return;
    body.innerHTML = `<div class="glass-card cmp-off"><h4>โหลดข้อมูลไม่สำเร็จ</h4><p>${cmpEsc((e && e.hint) || DB.stockErrorText(e))}</p></div>`;
    return;
  }
  if (seq !== cmpState.seq) return;
  if (!data) {
    body.innerHTML = `<div class="glass-card cmp-off"><i data-lucide="clock"></i><h4>ยังไม่เปิดใช้</h4>
      <p>เมนูเทียบกับ ERP จะใช้ได้หลังผู้ดูแลระบบเปิดใช้ (SQL ไฟล์ 33)</p></div>`;
    if (typeof lucide !== 'undefined') lucide.createIcons();
    return;
  }
  cmpState.data = data;
  cmpState.res = ErpCompare.run(data);
  cmpState.res.items = cmpState.res.items.filter(it => !cmpAfterSheet(it, data.users));
  // ตัวทดลองในเครื่องเท่านั้น: ?preview_as=ชื่อเล่น = ผู้ดูแลดูหน้าจอแบบพนักงานคนนั้นคนเดียว (กรองฝั่งหน้าจอ ไม่แก้ข้อมูล)
  const pv = typeof location !== 'undefined' && location.hostname === 'localhost' ? new URLSearchParams(location.search).get('preview_as') : null;
  if (pv && data.scope === 'all') {
    const n = id => cmpState.res.items.filter(it => it.staff_user_id === id).length;
    const u = (data.users || []).filter(x => String(x.nickname || '').includes(pv) || String(x.name || '').includes(pv)).sort((x, y) => n(y.id) - n(x.id))[0];   // ชื่อซ้ำ 2 บัญชี → เอาบัญชีที่มีรายการ
    if (u) { data.scope = 'own'; data.me = Object.assign({}, data.me, { id: u.id }); cmpState.res.items = cmpState.res.items.filter(it => it.staff_user_id === u.id); cmpState.previewName = u.nickname || u.name; }
  }
  cmpPaint();
  // (คุณออม 20/12) กล่องเตือนแถวชีตที่เข้าไม่ได้ ยังไม่ต้องโชว์ (ไม่รู้ว่าแถวเป็นของใคร) — เปิดคืน: เรียก cmpSheetWarn() ตรงนี้
}

// แอดมิน/CRM: หลังวันสุดท้ายที่ลงชีต ข้อมูลมาจาก ERP ที่เดียว ไม่มีอีกฝั่งให้เทียบ (คุณออม 29/12) · ค่าต้องตรงกับ src/lib/cs-suspect.js ของ ERP
const CMP_SHEET_LAST = { 'นครสวรรค์': '2026-12-19', 'พิษณุโลก': '2026-12-23' };
function cmpAfterSheet(it, users) {
  if (it.status !== 'erp_only') return false;
  const u = (users || []).find(x => x.id === it.staff_user_id);
  const code = String((u && u.erp_emp_code) || (it.erp[0] && it.erp[0].emp_code) || '').trim();
  if (!['043', '050', '059', '018', '023'].includes(code) && !(u && u.role === 'OnlineSales')) return false;
  return it.date > (['018', '023'].includes(code) ? '2026-12-24' : CMP_SHEET_LAST[it.branch] || '2026-12-25');
}

function cmpVisibleItems() {
  // แท็บนี้เฉพาะค่าคอม — ค่ามือเทียบเป็นยอดรวมรายวันในอีกแท็บ
  const items = ((cmpState.res && cmpState.res.items) || []).filter(it => it.fee_kind === CMP_KIND_COMM);
  return cmpState.branch ? items.filter(it => it.branch === cmpState.branch) : items;
}

function cmpPaint() {
  const body = document.getElementById('cmp-body');
  if (!body || !cmpState.res) return;
  const d = cmpState.data;
  const warn = [];
  if (!d.erp_new_fields) warn.push('ข้อมูลจาก ERP ยังเป็นแบบเก่า (ยังไม่มีเลขบิล/รายการที่ยกเลิก) — ผลเทียบอาจคลาดเคลื่อนจนกว่าห้อง ERP จะเปิดใช้');
  if (d.erp_last_error) warn.push('ดึงข้อมูล ERP ครั้งล่าสุดไม่สำเร็จ: ' + d.erp_last_error);
  const head = warn.map(w => `<div class="cmp-note">${cmpEsc(w)}</div>`).join('') +
    `<div style="font-size:12.5px;color:var(--ink3,#6b7280);">ดึงจาก ERP ล่าสุด: ${d.erp_last_pull ? cmpEsc(formatDateTime(d.erp_last_pull)) : 'ยังไม่เคยดึง'}</div>`;

  // ตัวเลือกสาขา (หน้าผู้ตรวจ)
  const bbox = document.getElementById('cmp-branch-box');
  if (bbox) {
    if (cmpIsAll()) {
      const brs = Array.from(new Set(cmpState.res.items.filter(it => it.fee_kind === CMP_KIND_COMM).map(it => it.branch).filter(Boolean))).sort();
      bbox.innerHTML = `<select class="form-select" onchange="cmpState.branch=this.value;cmpPaint()" aria-label="สาขา">
        <option value="">ทุกสาขา</option>${brs.map(b => `<option ${b === cmpState.branch ? 'selected' : ''}>${cmpEsc(b)}</option>`).join('')}</select>`;
    } else bbox.innerHTML = '';
  }

  const items = cmpVisibleItems();
  cmpState.items = items;
  body.innerHTML = head + (cmpIsAll() ? cmpPaintAll(items) : cmpPaintOwn(items));
  if (typeof lucide !== 'undefined') lucide.createIcons();
}

// (คุณออม 20/12) กล่องสรุป 3 กล่อง เลือกดูได้ทีละกล่อง — กล่องที่เลือกอยู่พื้นส้มอ่อน
function cmpPickBox(k) {
  cmpState.pick = { mis: k === 'mis', one: k === 'one' };
  cmpState.view = 'problem';
  cmpPaint();
}

// (คุณออม 19/12) กล่อง "ตรงกัน" แสดงแบบย่อ: แถววันที่ → กดวันที่เห็นรายการบรรทัดเดียว → กดบรรทัดค่อยกางรายละเอียด
function cmpMatchList(list) {
  const openD = cmpState.mDate || (cmpState.mDate = {}), openI = cmpState.mItem || (cmpState.mItem = {});
  const days = Array.from(new Set(list.map(it => String(it.date || '').slice(0, 10)))).sort().reverse();
  return '<div class="cmp-days">' + days.map(d => {
    const rows = list.filter(it => String(it.date || '').slice(0, 10) === d);
    const total = rows.reduce((s, it) => s + Number(it.erpAmount || 0), 0);
    const head = `<button type="button" class="cmp-day ${openD[d] ? 'open' : ''}" onclick="cmpDayToggle('${d}')">
      <span class="d">${openD[d] ? '▾' : '▸'} ${cmpDateBE(d)}</span><span class="n">${rows.length} รายการ</span><span class="a">${cmpMoney(total)}</span></button>`;
    if (!openD[d]) return head;
    return head + rows.map(it => {
      const idx = cmpState.items.indexOf(it), e0 = it.erp[0] || {};
      const line = `<button type="button" class="cmp-mini ${openI[it.key] ? 'open' : ''}" onclick="cmpMiniToggle(${idx})">
        <span class="nm">${openI[it.key] ? '▾' : '▸'} ${cmpEsc(it.customer_name || it.hn || '-')}${e0.bill_ref ? ` <u class="cmp-billno">${cmpEsc(e0.bill_ref)}</u>` : ''}</span>
        <span class="a">${cmpMoney(it.erpAmount)}</span></button>`;
      return line + (openI[it.key] ? cmpCard(it, true) : '');
    }).join('');
  }).join('') + '</div>';
}
function cmpDayToggle(d) { const o = cmpState.mDate || (cmpState.mDate = {}); o[d] = !o[d]; cmpPaint(); }
function cmpMiniToggle(idx) { const it = (cmpState.items || [])[idx]; if (!it) return; const o = cmpState.mItem || (cmpState.mItem = {}); o[it.key] = !o[it.key]; cmpPaint(); }

// ── พนักงาน (s-cmp) ──
function cmpPaintOwn(items) {
  const c = ErpCompare.counts(items);
  const one = c.cs_only + c.erp_only;
  // ยังไม่ได้เลือก: เปิดกล่องยอดไม่ตรงก่อน ถ้าไม่มีค่อยเปิดกล่องมีฝั่งเดียว
  const pk = cmpState.pick || (c.mismatch || !one ? { mis: true, one: false } : { mis: false, one: true });
  const showMis = cmpState.view !== 'match' && pk.mis, showOne = cmpState.view !== 'match' && pk.one;
  const sum3 = `<div class="cmp-sum3">
    <button class="a ${cmpState.view === 'match' ? 'on' : ''}" onclick="cmpState.view='match';cmpPaint()"><b>${c.match}</b><small>ตรงกัน</small></button>
    <button class="b ${showMis ? 'on' : ''}" onclick="cmpPickBox('mis')"><b>${c.mismatch}</b><small>ยอดไม่ตรง</small></button>
    <button class="c ${showOne ? 'on' : ''}" onclick="cmpPickBox('one')"><b>${one}</b><small>มีฝั่งเดียว</small></button></div>`;
  if (cmpState.view === 'match') {
    const m = items.filter(it => it.status === 'match');
    return sum3 + `<div class="cmp-sec">ตรงกัน (${m.length})</div>` + (m.length ? cmpMatchList(m) : '<div class="glass-card cmp-off">ยังไม่มีรายการที่ตรงกันในรอบนี้</div>');
  }
  const misAll = items.filter(it => it.status === 'mismatch');
  const onesAll = items.filter(it => it.status === 'cs_only' || it.status === 'erp_only');
  if (!misAll.length && !onesAll.length) return sum3 + '<div class="glass-card cmp-off"><h4>ตรงกันทั้งหมด</h4><p>รอบนี้ยอดที่ส่งตรงกับ ERP ทุกรายการ</p></div>';
  const mis = showMis ? misAll : [], ones = showOne ? onesAll : [];
  if (!mis.length && !ones.length) return sum3 + '<div class="glass-card cmp-off">ไม่มีรายการในกล่องที่เลือก</div>';
  return sum3 +
    (mis.length ? `<div class="cmp-sec">ยอดไม่ตรง (${mis.length})</div>` + cmpCards(mis, true) : '') +
    (ones.length ? `<div class="cmp-sec">มีฝั่งเดียว (${ones.length})</div>` + cmpCards(ones, true) : '');
}

// (คุณออม 19/12) แต่ละฝั่งโชว์: ยอดรับเงินจริงของรายการ · ยอดที่ใช้คิดคอม · % · ค่าคอม — เห็นทันทีว่าผิดที่ยอดหรือที่ %
function cmpPct(amount, base) {
  const a = Number(amount || 0), b = Number(base || 0);
  if (!(b > 0)) return '';
  const p = Math.round(a / b * 1000) / 10;
  return (p % 1 === 0 ? String(p) : p.toFixed(1)) + '%';
}
function cmpSideText(lines, kind) {
  if (!lines.length) return '<b class="none">— ไม่มี —</b>';
  const amt = lines.reduce((s, l) => s + Number(l.amount || 0), 0);
  let extra = '';
  if (lines.length === 1 && kind === 'ค่าคอม') {
    const l = lines[0], pct = l.base != null ? cmpPct(l.amount, l.base) : '';
    if (l.paid != null) extra += `<span class="cmp-kv">ยอดรับเงิน <i>${cmpMoney(l.paid)}</i></span>`;
    if (l.base != null) extra += `<span class="cmp-kv">ยอดคิดคอม <i>${cmpMoney(l.base)}</i></span>`;
    if (pct) extra += `<span class="cmp-kv">คิดที่ <i>${pct}</i></span>`;
  }
  return `${extra}<b>${cmpEsc(kind)} ${cmpMoney(amt)}</b>`;
}
// (คุณออม 19/12) สรุป "คาดว่าผิดจากอะไร" ไว้ใต้กล่องตัวเลข — กล่องตัวเลขสองฝั่งจะได้บรรทัดเท่ากัน
// ยอดรับเงินฝั่ง ERP = ราคารายการหลังหักส่วนลดในใบเสร็จ
function cmpBaseText(it) {
  const s = a => a.reduce((n, l) => n + Number(l.base || 0), 0);
  return `ค่าคอมเท่ากัน แต่ยอดคิดคอมไม่ตรง (ส่ง ${cmpMoney(s(it.cs))} · ERP ${cmpMoney(s(it.erp))})`;
}
function cmpHints(it, rep) {
  const out = [], c = it.cs.length === 1 ? it.cs[0] : null, e = it.erp.length === 1 ? it.erp[0] : null;
  if (it.fee_kind !== 'ค่าคอม') return '';
  const over = (l, who) => { if (l && l.paid != null && l.base != null && Number(l.base) > Number(l.paid) + 0.01) out.push(`${who} คิดคอมจากยอดที่สูงกว่ายอดรับเงิน ${cmpMoney(Number(l.base) - Number(l.paid))} — อาจลืมหักส่วนลด/โปรโมชั่น`); };
  if (it.dup) {
    out.push(it.dup === 'erp' ? 'น่าจะส่งซ้ำ: วันเดียวกัน ลูกค้า รายการ และยอดเท่ากัน ส่งไว้อีกครั้งและตรงกับ ERP แล้ว' : 'น่าจะส่งซ้ำ: วันเดียวกัน ลูกค้า รายการ และยอดเท่ากัน ส่งไว้มากกว่า 1 ครั้ง');
    if (!cmpIsAll()) out.push(rep && rep.kind === 'erp_wrong' && rep.status === 'ส่งแล้ว' ? 'ถ้าซ้ำจริง กด "ยกเลิกเรื่องนี้" ก่อน แล้วกด "ส่งซ้ำ แก้เป็น 0"' : 'ถ้าซ้ำจริง กด "ส่งซ้ำ แก้เป็น 0"');
  }
  if (it.baseDiff) out.push(cmpBaseText(it));
  over(c, cmpIsAll() ? 'พนักงานส่ง:' : 'ที่ฉันส่ง:'); over(e, 'ใน ERP:');
  if (it.status === 'mismatch' && c && e) {
    const pc = c.base != null ? cmpPct(c.amount, c.base) : '', pe = e.base != null ? cmpPct(e.amount, e.base) : '';
    if (pc && pe && pc !== pe) out.push(`% ไม่เท่ากัน (ส่ง ${pc} · ERP ${pe})`);
    else if (!out.length && c.base != null && e.base != null && Math.abs(Number(c.base) - Number(e.base)) > 0.01) out.push(`ยอดคิดคอมไม่เท่ากัน ต่างกัน ${cmpMoney(Math.abs(Number(c.base) - Number(e.base)))}`);
  }
  return out.length ? `<div class="cmp-hint"><b>คาดว่า</b>${out.map(x => `<span>${cmpEsc(x)}</span>`).join('')}</div>` : '';
}
// ประเภทการขายของรายการ (อัพเซลส์ / ขายเพิ่ม / มัดจำ / แบ่งจ่าย …) — สองฝั่งระบุไม่ตรงกันให้โชว์ทั้งคู่
function cmpSaleChip(it) {
  const c = (it.cs[0] || {}).sale_text || '', e = (it.erp[0] || {}).sale_text || '';
  if (c && e && ErpCompare.saleKind(c) !== ErpCompare.saleKind(e)) return `<em class="cmp-kind warn">ส่ง: ${cmpEsc(c)} · ERP: ${cmpEsc(e)}</em>`;
  const one = e || c;
  return one ? `<em class="cmp-kind">${cmpEsc(one)}</em>` : '';
}

function cmpCard(it, actions) {
  const idx = cmpState.items.indexOf(it);
  const rep = ErpCompare.findReport(it, cmpState.data.reports);
  const lb = ErpCompare.reportLabel(rep);
  const e0 = it.erp[0] || {};
  const st = lb ? `<span class="cmp-st ${lb.tone}">${cmpEsc(lb.text)}</span>`
    : it.status === 'match' ? `<span class="cmp-st ok">ตรงกัน${it.dayShift ? ` (ERP ลงห่าง ${Math.abs(it.dayShift)} วัน)` : ''}</span>`
    : it.baseDiff ? '<span class="cmp-st bad">ยอดคิดคอมไม่ตรง</span>'
    : it.status === 'mismatch' ? `<span class="cmp-st bad">ต่าง ${cmpMoney(Math.abs(it.diff))}</span>`
    : it.dup ? '<span class="cmp-st bad">น่าจะส่งซ้ำ</span>'
    : it.status === 'cs_only' ? '<span class="cmp-st wait">ERP ยังไม่ลง</span>' : `<span class="cmp-st wait">${cmpIsAll() ? 'พนักงานยังไม่ส่ง' : 'ฉันยังไม่ส่ง'}</span>`;
  const me = !cmpIsAll();
  // (คุณออม 18/12) รายละเอียดแยก 3 บรรทัด: รายการ / เลขบิล / คนคีย์ ERP (+พนักงาน ในมุมผู้ตรวจ)
  const row = (k, v) => v ? `<div class="cmp-row"><small>${k}</small><span>${cmpEsc(v)}</span></div>` : '';
  const c0 = it.cs[0] || {};
  const erpName = it.nameMatch && e0.customer_name && ErpCompare.normName(e0.customer_name) !== ErpCompare.normName(c0.customer_name) ? e0.customer_name : '';
  const csProg = c0.program && e0.program && ErpCompare.normProg(c0.program) !== ErpCompare.normProg(e0.program) ? e0.program : '';
  const nameTag = it.nameMatch ? `<div class="cmp-guess">จับคู่จากชื่อใกล้เคียง${it.nameMatch === 'program+amount' ? ' (ชื่อลูกค้าไม่ตรง แต่รายการและยอดตรงกัน)' : ''} — เลข HN ไม่ตรงกัน${it.dayShift ? ` · ERP ลงห่าง ${Math.abs(it.dayShift)} วัน` : ''}</div>` : '';
  const who = [e0.keyed_by_name || '', cmpIsAll() ? 'พนักงาน: ' + cmpUserLabel(it.staff_user_id, e0.staff_name) : ''].filter(Boolean).join(' · ');
  const l2 = `<div class="cmp-row"><small>${cmpEsc(it.fee_kind)}</small><span>${cmpSaleChip(it)} ${cmpEsc(it.program || '-')}</span></div>`
    + row('ชื่อใน ERP', erpName) + row('รายการใน ERP', csProg)
    + row('คีย์ ERP', e0.keyed_by_name ? who : '') + (!e0.keyed_by_name && cmpIsAll() ? row('พนักงาน', cmpUserLabel(it.staff_user_id, e0.staff_name)) : '');
  const repNote = cmpRepNote(rep);
  return `<div class="cmp-bill">
    <div class="l1"><span class="nm"><i>${cmpDateBE(it.date)}</i> ${cmpEsc(it.customer_name || it.hn || '-')}${e0.bill_ref ? ` <u class="cmp-billno">${cmpEsc(e0.bill_ref)}</u>` : ''}</span>${st}</div>
    <div class="cmp-rows">${l2}</div>${nameTag}${repNote}
    <div class="cmp-two"><div><small>${me ? 'ที่ฉันส่ง' : 'พนักงานส่ง'}</small>${cmpSideText(it.cs, it.fee_kind)}</div>
      <div class="${it.status === 'mismatch' ? 'diff' : ''}"><small>ใน ERP</small>${cmpSideText(it.erp, it.fee_kind)}</div></div>
    ${cmpHints(it, rep)}
    ${actions ? cmpActions(it, idx, rep) : ''}
  </div>`;
}

// ข้อความใต้การ์ด: แก้จากเท่าไรเป็นเท่าไร + คำตอบจากหน้าร้าน/ผู้ตรวจ
function cmpRepNote(rep) {
  if (!rep) return '';
  const out = [];
  if (Array.isArray(rep.fix_lines) && rep.fix_lines.length) {
    const s = k => rep.fix_lines.reduce((n, x) => n + Number((x[k] || {}).amount || 0), 0);
    out.push(rep.confirm_state === 'ไม่อนุมัติ' ? `ขอแก้ ${cmpMoney(s('old'))} เป็น ${cmpMoney(s('new'))} — ยอดกลับเป็น ${cmpMoney(s('old'))}` : `${cmpIsAll() ? 'พนักงาน' : 'ฉัน'}แก้จาก ${cmpMoney(s('old'))} เป็น ${cmpMoney(s('new'))}`);
  }
  if (rep.confirm_note) out.push('ผู้ตรวจ: ' + rep.confirm_note);
  const front = (rep.front && rep.front.note) || rep.erp_note;
  if (front) out.push('หน้าร้าน: ' + front);
  if (!rep.confirm_note && rep.ack_note) out.push('ผู้ตรวจ: ' + rep.ack_note);
  if (!out.length && rep.error) out.push(rep.error);
  return out.map(x => `<div class="l2">${cmpEsc(x)}</div>`).join('');
}

// ── (00510 · คุณออม 25/12) "ฉันส่งผิดเอง" = แก้ยอดที่แถวนี้เลย ไม่ต้องไปหน้าอื่น ──
function cmpReload() { if (cmpState.tab === 'hand') { hfdState.reportsDirty = true; hfdLoad(); } else cmpLoad(); }
function cmpRepaint() { if (cmpState.tab === 'hand') hfdPaint(); else cmpPaint(); }
function cmpFixOpen(idx) {
  const it = cmpState.items[idx];
  if (!it || !it.cs.length) return;
  cmpState.fix = { key: it.key, note: '', rows: it.cs.map(l => ({ id: l.id, src: l.src, program: l.program, base: l.base == null ? '' : String(l.base), pct: l.pct == null ? '' : String(l.pct), amount: String(l.amount) })) };
  cmpRepaint();
  const el = document.querySelector('.cmp-fix input:not([disabled])'); if (el) { el.focus(); el.select(); el.scrollIntoView({ block: 'center' }); }
}
// ส่งซ้ำ: เปิดฟอร์มแก้ยอดเดิม เติม 0 และเหตุผลให้ พนักงานตรวจแล้วกดส่งเอง
function cmpFixDup(idx) {
  cmpFixOpen(idx);
  const f = cmpState.fix; if (!f) return;
  f.note = 'ส่งซ้ำ'; f.rows.forEach(r => { if (r.src === 'sale') r.base = '0'; r.amount = '0'; });
  cmpRepaint();
}
function cmpFixClose() { cmpState.fix = null; cmpRepaint(); }
function cmpFixSet(i, f, v) {
  const r = cmpState.fix && cmpState.fix.rows[i]; if (!r) return;
  r[f] = v;
  // ยอดคิดคอม × % = ค่าคอม คำนวณให้เอง (แก้ค่าคอมตรง ๆ ทีหลังได้)
  if (f !== 'amount' && r.base !== '' && r.pct !== '') {
    r.amount = String(Math.floor(Math.round(Number(r.base) * 100) * Math.round(Number(r.pct) * 10000) / 1000000) / 100); // ตัดเศษทิ้ง กติกาเดียวกับฟอร์ม (ออม 27/12/2569)
    const el = document.getElementById('cmp-fix-amt-' + i); if (el) el.value = r.amount;
  }
}
function cmpFixForm(it, idx) {
  const f = cmpState.fix, many = f.rows.length > 1;
  const inp = (i, k, label, dis) => `<label>${label}<input class="form-input" type="number" inputmode="decimal" min="0" step="any" id="${k === 'amount' ? 'cmp-fix-amt-' + i : 'cmp-fix-' + k + '-' + i}" value="${cmpEsc(f.rows[i][k])}" ${dis ? 'disabled' : ''} oninput="cmpFixSet(${i},'${k}',this.value)"></label>`;
  return `<div class="cmp-fix"><b>แก้ยอดที่ฉันส่ง</b>
    ${f.rows.map((r, i) => `${many ? `<div class="l2">${cmpEsc(r.program || '-')}</div>` : ''}<div class="cmp-fix-row ${r.src === 'service' ? 'one' : ''}">${r.src === 'service' ? '' : inp(i, 'base', 'ยอดคิดคอม', r.src === 'deposit') + inp(i, 'pct', 'คิดที่ %')}${inp(i, 'amount', it.fee_kind === 'ค่ามือ' ? 'ค่ามือที่ถูก' : 'ค่าคอมที่ถูก')}</div>`).join('')}
    <label>ส่งผิดเพราะอะไร<textarea class="form-textarea" id="cmp-fix-note" rows="2" placeholder="เช่น ลืมหักส่วนลด" oninput="cmpState.fix.note=this.value">${cmpEsc(f.note)}</textarea></label>
    <div class="l2">ยอดของฉันเปลี่ยนทันที รอผู้ตรวจยืนยัน · ไม่ได้รับค่านี้ให้ใส่ 0</div>
    <div class="cmp-btn2 fix"><button class="btn btn-ghost" onclick="cmpFixClose()">ยกเลิก</button><button class="btn btn-primary" id="cmp-fix-send" onclick="cmpFixSend(${idx})">ส่งยอดที่แก้</button></div></div>`;
}
async function cmpFixSend(idx) {
  const it = cmpState.items[idx], f = cmpState.fix;
  if (!it || !f || f.key !== it.key) return;
  if (f.rows.some(r => String(r.amount).trim() === '' || !(Number(r.amount) >= 0))) { Toast.show('ใส่ยอดเป็นตัวเลข ตั้งแต่ 0 ขึ้นไป', 'error'); return; }
  if (f.rows.every((r, i) => Math.abs(Number(r.amount) - Number(it.cs[i].amount)) < 0.005 && (r.src !== 'sale' || Math.abs(Number(r.base || 0) - Number(it.cs[i].base || 0)) < 0.005))) { Toast.show('ยอดยังเท่าเดิม', 'error'); return; }
  if (!f.note.trim()) { Toast.show('กรุณาบอกว่าส่งผิดเพราะอะไร', 'error'); return; }
  const btn = document.getElementById('cmp-fix-send'); if (btn) btn.disabled = true;
  try {
    const res = await DB.fixMyFeeSupabase({ ...cmpReportPayload(it, f.note.trim()), fixes: f.rows.map(r => ({ id: r.id, amount: r.amount, pct: r.src === 'service' ? '' : r.pct, base: r.src === 'sale' ? r.base : '' })) });
    cmpState.fix = null;
    Toast.show(res && res.state === 'รอยืนยัน' ? 'แก้แล้ว ยอดตรงกับ ERP · รอผู้ตรวจยืนยัน' : 'แก้แล้ว แต่ ERP ยังไม่ตรง · ส่งให้หน้าร้านแก้ ERP แล้ว', 'success', 6000);
  } catch (e) {
    Toast.show((e && e.hint) || (e && e.message) || 'ส่งไม่สำเร็จ', 'error', 6000);
    if (btn) btn.disabled = false;
    return;
  }
  cmpReload();
}

// (คุณออม 27/12) ERP มีแต่พนักงานไม่ได้ส่ง และเลยวันแล้ว: ผิดกติกา ขอแก้เองไม่ได้ (ฐานข้อมูลกันซ้ำอีกชั้น) — ผู้ตรวจยังแจ้งแทนได้
const CMP_LATE_FROM = '2026-12-27';
const CMP_LATE_BOX = '<div class="cmp-hint" role="note"><b>ผิดกติกา</b><span>ลืมส่งภายในวัน ส่งย้อนหลังไม่ได้</span></div>';
function cmpIsLate(date) { const d = String(date || '').slice(0, 10); return !cmpIsAll() && d >= CMP_LATE_FROM && d < todayISO(); }

function cmpActions(it, idx, rep) {
  const own = !!it.staff_user_id && it.staff_user_id === (cmpState.data.me || {}).id;
  const canReport = !!it.staff_user_id && (cmpIsAll() || own);
  const canFix = own && !cmpIsAll() && it.cs.length > 0;
  if (canFix && cmpState.fix && cmpState.fix.key === it.key) return cmpFixForm(it, idx);
  // แก้ยอดเองไว้แล้ว ยังไม่ยืนยัน: แก้อีกครั้ง / ยกเลิก (ยอดกลับเป็นเดิม) ได้ แม้ยอดจะตรงกันแล้ว
  if (rep && rep.kind === 'me_wrong' && ['รอยืนยัน', 'รอหน้าร้านแก้', 'หน้าร้านไม่แก้'].includes(rep.confirm_state)) {
    if (!own || cmpIsAll()) return '';
    return `<div class="cmp-btn1">${canFix ? `<button class="btn btn-ghost" onclick="cmpFixOpen(${idx})">แก้ยอดอีกครั้ง</button>` : ''}${rep.front && rep.front.status === 'แก้แล้ว' ? '' : `<button class="btn btn-ghost" onclick="cmpCancel('${rep.id}',true)">ยกเลิก ใช้ยอดเดิม</button>`}</div>`;
  }
  if (it.status === 'match') return '';
  if (rep && ['ยืนยันแล้ว', 'ไม่อนุมัติ'].includes(rep.confirm_state)) rep = null; // เรื่องเดิมจบแล้ว แจ้งใหม่ได้
  if (rep) {
    const b = [];
    if (canFix && rep.status !== 'กำลังส่ง' && !rep.confirm_state && !(rep.kind === 'erp_wrong' && rep.status === 'ส่งแล้ว')) b.push(`<button class="btn btn-primary" onclick="cmpFixOpen(${idx})">แก้ยอดที่ฉันส่ง</button>`);
    if (rep.status === 'ส่งไม่สำเร็จ') b.push(`<button class="btn btn-primary" onclick="cmpOpenReport(${idx},'erp_wrong')">ส่งอีกครั้ง</button>`);
    if (cmpIsAll() && rep.kind === 'me_wrong' && rep.status === 'ส่งแล้ว') b.push(`<button class="btn btn-primary" onclick="cmpAck('${rep.id}',false)">รับเรื่อง</button>`);
    if (cmpIsAll() && rep.kind === 'me_wrong' && rep.status === 'ผู้ตรวจรับเรื่อง') b.push(`<button class="btn btn-ghost" onclick="cmpAck('${rep.id}',true)">ยกเลิกการรับเรื่อง</button>`);
    if (['กำลังส่ง', 'ส่งแล้ว', 'ส่งไม่สำเร็จ'].includes(rep.status)) b.push(`<button class="btn btn-ghost" onclick="cmpCancel('${rep.id}')">ยกเลิกเรื่องนี้</button>`);
    return b.length ? `<div class="cmp-btn1">${b.join('')}</div>` : '';
  }
  if (!canReport) return it.staff_user_id ? '' : '<div class="l2">ไม่พบชื่อพนักงานคนนี้ในระบบนี้ — แจ้งผู้ดูแลระบบ</div>';
  if (it.status === 'mismatch') {
    return `<div class="cmp-btn2"><button class="btn btn-primary" onclick="cmpOpenReport(${idx},'erp_wrong')"><span class="cf-long">ERP ผิด แจ้งหน้าร้านแก้</span><span class="cf-short">แจ้ง ERP ผิด</span></button>
      ${canFix ? `<button class="btn btn-ghost" onclick="cmpFixOpen(${idx})">ฉันส่งผิดเอง</button>` : ''}</div>`;
  }
  if (it.status === 'cs_only') {
    const mine = !canFix ? '' : it.dup ? `<button class="btn btn-ghost" onclick="cmpFixDup(${idx})">ส่งซ้ำ แก้เป็น 0</button>` : `<button class="btn btn-ghost" onclick="cmpFixOpen(${idx})">ฉันส่งผิดเอง</button>`;
    return `<div class="cmp-btn2"><button class="btn btn-primary" onclick="cmpOpenReport(${idx},'erp_wrong')"><span class="cf-long">แจ้งหน้าร้านให้ลง</span><span class="cf-short">แจ้งให้ลง ERP</span></button>
      ${mine}</div>`;
  }
  if (cmpIsLate(it.date)) return CMP_LATE_BOX;
  // (คุณออม 20/12) ตำแหน่งปุ่มเหมือนกันทุกการ์ด: บนจอ ซ้าย = ฝั่งฉัน · ขวา = ฝั่ง ERP (ใต้กล่องของฝั่งนั้น) — สลับด้วย CSS order ใน rd-compare.css ปุ่ม ERP ยังเขียนก่อนในโค้ด
  return `<div class="cmp-btn2"><button class="btn btn-primary" onclick="cmpOpenReport(${idx},'erp_wrong')"><span class="cf-long">ERP ลงผิด แจ้งหน้าร้าน</span><span class="cf-short">แจ้ง ERP ผิด</span></button>
    <button class="btn btn-ghost" onclick="cmpSendMore(${idx})"><span class="cf-long">ส่งรายการนี้เพิ่ม</span><span class="cf-short">ส่งเพิ่ม</span></button></div>`;
}

// ── ผู้ตรวจ (s-pc3) ──
function cmpPaintAll(items) {
  const reports = cmpState.data.reports || [];
  const c = ErpCompare.counts(items);
  let wf = 0, wa = 0;
  items.forEach(it => { if (it.status === 'match') return; const lb = ErpCompare.reportLabel(ErpCompare.findReport(it, reports)); if (lb && lb.who === 'หน้าร้าน') wf++; if (lb && lb.who === 'ผู้ตรวจ') wa++; });
  const kpis = `<div class="cmp-kpis">
    <div><small>ตรงกัน</small><b style="color:var(--ok)">${c.match}</b></div>
    <div><small>ยอดไม่ตรง</small><b style="color:var(--bad)">${c.mismatch}</b></div>
    <div><small>มีฝั่งเดียว</small><b style="color:var(--warn)">${c.cs_only + c.erp_only}</b></div>
    <div><small>แจ้งแล้วรอแก้</small><b>${wf + wa}</b><small>หน้าร้าน ${wf} · ผู้ตรวจ ${wa}</small></div></div>`;
  const people = ErpCompare.summarize(items, reports);
  if (!people.length) return kpis + '<div class="glass-card cmp-off">ไม่มีข้อมูลในรอบนี้</div>';
  cmpState.people = people;
  const rows = people.map((p, pi) => {
    const open = !!cmpState.open[p.staffKey];
    const name = p.staff_user_id ? cmpUserLabel(p.staff_user_id) : (p.staff_name || '-') + ' (ไม่พบในระบบนี้)';
    const stuck = [p.waitFront ? `หน้าร้าน ${p.waitFront}` : '', p.waitAudit ? `ผู้ตรวจ ${p.waitAudit}` : '', p.notReported ? `ยังไม่แจ้ง ${p.notReported}` : ''].filter(Boolean).join(' · ') || '—';
    const head = `<tr class="person ${open ? 'open' : ''}" onclick="cmpToggle(${pi})">
      <td><b>${open ? '▾' : '▸'} ${cmpEsc(name)}</b></td><td>${cmpEsc(p.branch || '')}</td>
      <td class="n">${cmpMoney(p.csTotal)}</td><td class="n">${cmpMoney(p.erpTotal)}</td>
      <td class="n ${p.diff ? 'cmp-neg' : ''}">${p.diff ? cmpSigned(p.diff) : '0'}</td>
      <td class="n">${p.mismatch}</td><td class="n">${p.cs_only}</td><td class="n">${p.erp_only}</td><td>${cmpEsc(stuck)}</td></tr>`;
    const sub = open ? `<tr class="sub"><td colspan="9">${p.items.length ? cmpCards(p.items, true) : 'ตรงกันทั้งหมด'}</td></tr>` : '';
    return head + sub;
  }).join('');
  return kpis + `<div class="glass-card cmp-tablebox" style="padding:0;"><table class="cmp-table">
    <thead><tr><th>พนักงาน</th><th>สาขา</th><th class="n">พนักงานส่ง</th><th class="n">ใน ERP</th><th class="n">ต่าง</th>
      <th class="n">ไม่ตรง</th><th class="n">ERP ยังไม่ลง</th><th class="n">พนักงานยังไม่ส่ง</th><th>ค้างอยู่ที่</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

function cmpToggle(i) { const p = (cmpState.people || [])[i]; if (!p) return; cmpState.open[p.staffKey] = !cmpState.open[p.staffKey]; cmpPaint(); }

// ── แจ้งเรื่อง ──
function cmpOpenReport(idx, kind) {
  const it = cmpState.items[idx];
  if (!it) return;
  if (kind !== 'erp_wrong') { cmpFixOpen(idx); return; }
  const title = it.status === 'cs_only' ? 'แจ้งหน้าร้านให้ลงใน ERP' : 'ERP ผิด แจ้งหน้าร้านแก้';
  const hint = 'ส่งไปที่เมนู "แจ้งแก้ค่ามือ/ค่าคอม" ใน ERP (ใต้รายการขาย) ให้คนที่คีย์รายการนี้แก้ · สถานะจะกลับมาที่หน้านี้';
  openModal(`<div class="modal"><div class="modal-header"><h3 class="modal-title">${cmpEsc(title)}</h3></div>
    <div class="modal-body">
      <p style="font-size:13.5px;margin:0 0 8px;">${cmpDay(it.date)} · ${cmpEsc(it.customer_name || it.hn)} · ${cmpEsc(it.fee_kind)} — ที่ส่ง ${cmpMoney(it.csAmount)} / ใน ERP ${cmpMoney(it.erpAmount)}</p>
      <div class="cmp-note" style="color:inherit;">${cmpEsc(hint)}</div>
      <label class="form-label" style="margin-top:10px;">รายละเอียดเพิ่มเติม (ถ้ามี)</label>
      <textarea id="cmp-note" class="form-textarea" rows="3" placeholder="เช่น ยอดตั้งต้นควรเป็น 20,000">${it.baseDiff ? cmpEsc(cmpBaseText(it)) : ''}</textarea>
    </div>
    <div class="modal-footer"><button class="btn btn-ghost" onclick="closeModalDirect()">ยกเลิก</button>
      <button class="btn btn-primary" id="cmp-send" onclick="cmpSendReport(${idx})">ส่งเรื่อง</button></div></div>`);
}

function cmpReportPayload(it, note) {
  const c0 = it.cs[0] || {}, e0 = it.erp[0] || {};
  return {
    staff_user_id: it.staff_user_id, match_key: it.key, fee_kind: it.fee_kind, line_date: it.date, branch: it.branch, hn: it.hn,
    customer_name: it.customer_name, program: it.program, cs_amount: it.cs.length ? it.csAmount : null, erp_amount: it.erp.length ? it.erpAmount : null,
    cs_ids: it.cs.map(l => l.id), erp_ids: it.erp.map(l => l.id), erp_sc_id: e0.sc_id || null, bill_id: c0.bill_id || null, deposit_id: c0.deposit_id || null,
    note: note || '',
    cs_detail: it.cs.length ? { program: c0.program, amount: it.csAmount, base: c0.base, paid: c0.paid, date: c0.date, source: c0.src } : {},
    erp_detail: it.erp.length ? { program: e0.program, amount: it.erpAmount, base: e0.base, date: e0.date, bill_ref: e0.bill_ref } : {},
  };
}

async function cmpSendReport(idx) {
  const it = cmpState.items[idx];
  const note = ((document.getElementById('cmp-note') || {}).value || '').trim();
  if (!it) return;
  const btn = document.getElementById('cmp-send'); if (btn) btn.disabled = true;
  try {
    await DB.erpCompareReportSupabase(cmpReportPayload(it, note));
    Toast.show('ส่งให้หน้าร้านแล้ว', 'success');
    closeModalDirect();
  } catch (e) {
    Toast.show((e && e.hint) || (e && e.message) || 'ส่งไม่สำเร็จ', 'error', 6000);
    if (btn) btn.disabled = false;
    closeModalDirect();
  }
  cmpReload();
}

function cmpSendMore(idx) {
  const it = cmpState.items[idx];
  Toast.show('เปิดหน้าส่งค่าคอม — ' + cmpDay(it && it.date) + ' ' + ((it && it.customer_name) || ''), 'info', 4000);
  navigate('opd');
}

async function cmpCancel(reportId, restore) {
  if (!confirm(restore ? 'ยกเลิกการแก้ แล้วใช้ยอดเดิม?' : 'ยกเลิกเรื่องนี้? (ถ้าหน้าร้าน/ผู้ตรวจจัดการไปแล้วจะยกเลิกไม่ได้)')) return;
  try { await DB.erpCompareCancelSupabase(reportId); Toast.show('ยกเลิกเรื่องแล้ว', 'success'); }
  catch (e) { Toast.show((e && e.hint) || (e && e.message) || 'ยกเลิกไม่สำเร็จ', 'error', 6000); }
  cmpReload();
}

async function cmpAck(reportId, undo) {
  let note = null;
  if (!undo) { note = prompt('บันทึกถึงพนักงาน (ถ้ามี)', ''); if (note === null) return; }
  try { await DB.erpCompareAckSupabase(reportId, note, undo); Toast.show(undo ? 'ยกเลิกการรับเรื่องแล้ว' : 'รับเรื่องแล้ว', 'success'); }
  catch (e) { Toast.show((e && e.hint) || (e && e.message) || 'บันทึกไม่สำเร็จ', 'error', 6000); }
  cmpLoad();
}

// (คุณออม 20/12) ผู้ตรวจเห็นแถบเตือนเมื่อมีแถวจากชีตที่เข้าระบบไม่ได้ (ชื่อพนักงานไม่ตรง / ตัวเลขพิมพ์ผิด / ยอดในชีตถูกแก้ทีหลัง)
const CMP_SHEET_WHY = [[/^no-staff (.+)$/, 'ไม่พบชื่อพนักงานนี้ในระบบ: $1'], [/^no-staff$/, 'ไม่พบชื่อพนักงานนี้ในระบบ'], [/^no-branch/, 'ไม่พบสาขานี้ในระบบ'], [/^not a number: (.*)$/, 'ช่องตัวเลขพิมพ์ไม่ใช่ตัวเลข: $1'],
  [/^bad-fee (.*)$/, 'ช่องค่ามือไม่ใช่ตัวเลข: $1'], [/^differs sheet=(.*) system=(.*)$/, 'ยอดในชีตถูกแก้เป็น $1 แต่ในระบบยังเป็น $2 (ระบบไม่แก้ให้เอง)']];
function cmpSheetWhy(w) {
  const s = String(w || '');
  for (const [re, txt] of CMP_SHEET_WHY) { if (re.test(s)) return s.replace(re, txt); }
  return s;
}
async function cmpSheetWarn() {
  const old = document.getElementById('cmp-sheet-warn'); if (old) old.remove();
  let d = null;
  try { d = await DB.sheetIngestProblemsSupabase(); } catch (e) { return; }
  const body = document.getElementById('cmp-body');
  if (!d || !body) return;
  const list = [];
  (d.form || []).forEach(x => list.push({ src: 'ชีตฟอร์มค่าคอม', row: x.row, why: cmpSheetWhy(x.why) }));
  (d.hand || []).forEach(x => list.push({ src: 'ชีตค่ามือ', row: x.row, why: cmpSheetWhy(x.why) }));
  if (!list.length) return;
  const box = document.createElement('div');
  box.id = 'cmp-sheet-warn'; box.className = 'cmp-sheetwarn';
  box.innerHTML = `<b>มี ${list.length} แถวจากชีตที่ยังเข้าระบบไม่ได้</b><span>แก้ที่ชีตหรือแจ้งผู้ดูแลระบบ · พนักงานจะยังไม่เห็นยอดของแถวเหล่านี้</span>
    <details><summary>ดูรายการ</summary><ul>${list.slice(0, 50).map(x => `<li>${cmpEsc(x.src)} แถว ${cmpEsc(x.row)} — ${cmpEsc(x.why)}</li>`).join('')}${list.length > 50 ? `<li>และอีก ${list.length - 50} แถว</li>` : ''}</ul></details>`;
  body.parentNode.insertBefore(box, body);
}
