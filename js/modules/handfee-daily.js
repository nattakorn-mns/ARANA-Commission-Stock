// ============================================================
// หน้า "เทียบค่ามือรวมรายวัน" (คุณออม 13–14/12) — ห้องตรวจ เห็นเฉพาะ ผู้ตรวจ / ผู้ดูแลระบบ
//   เทียบ "ค่ามือรวมทั้งวันที่น้องส่ง" กับ "ค่ามือรวมทั้งวันใน ERP" รายคน รายวัน
//   ยอดที่น้องส่ง: กดยืนยันยอดรายวันในระบบนี้ (ถ้ามี) · ไม่มีใช้ยอดจากชีตสรุปรายวันเดิม (นำเข้าย้อนหลัง)
//   ฐานข้อมูล: arana_cs.daily_handfee_compare · หน้านี้ดูอย่างเดียว ไม่มีปุ่มบันทึก
// ============================================================
const hfdState = { period: null, rows: [], people: [], view: 'problem', branch: '', open: {}, seq: 0, lastPull: null, own: false };
const HFD_TOL = 0.01;

// คำนวณล้วน (ทดสอบด้วย node ได้): 1 แถว = 1 คน 1 วัน
function hfdJudge(r) {
  const erp = Math.round(Number(r.erp_fee || 0) * 100) / 100;
  const legacy = Array.isArray(r.legacy) ? r.legacy.map(Number) : null;
  let sent = null, source = '', note = '';
  if (r.confirm_fee != null) { sent = Number(r.confirm_fee); source = 'ยืนยันยอดในระบบ'; }
  else if (legacy && legacy.length) {
    source = 'ชีตเดิม';
    const total = legacy.reduce((s, v) => s + v, 0), last = legacy[legacy.length - 1];
    // ส่งซ้ำวันเดียวกันหลายครั้ง: อาจเป็นส่งแก้ (ใช้ครั้งล่าสุด) หรือส่งเพิ่ม (ใช้ผลรวม) — ถ้าแบบใดตรง ERP ถือว่าตรง
    sent = legacy.length > 1 && Math.abs(last - erp) < HFD_TOL ? last : total;
    if (legacy.length > 1) note = `ส่ง ${legacy.length} ครั้ง (${legacy.join(' , ')})`;
  }
  const diff = Math.round((erp - (sent || 0)) * 100) / 100;
  let status;
  if (sent == null) status = Math.abs(erp) < HFD_TOL ? 'ok' : 'nosend';
  else status = Math.abs(diff) < HFD_TOL ? 'ok' : 'diff';
  return { ...r, erp, sent, source, note, diff, status, branch: r.home_branch || r.erp_branch || '-' };
}
function hfdGroup(rows) {
  const by = new Map();
  rows.forEach((r) => {
    const k = r.user_id || 'n:' + (r.staff_name || r.staff || '?');
    if (!by.has(k)) by.set(k, { key: k, staff: r.staff || r.staff_name || '-', staff_name: r.staff_name || '', branch: r.branch, days: [], sent: 0, erp: 0, bad: 0, nosend: 0, ok: 0 });
    const p = by.get(k);
    p.days.push(r); p.sent += r.sent || 0; p.erp += r.erp;
    if (r.status === 'diff') p.bad++; else if (r.status === 'nosend') p.nosend++; else p.ok++;
  });
  return [...by.values()].map((p) => ({ ...p, diff: Math.round((p.erp - p.sent) * 100) / 100 }))
    .sort((a, b) => (b.bad + b.nosend) - (a.bad + a.nosend) || Math.abs(b.diff) - Math.abs(a.diff));
}
if (typeof module !== 'undefined' && module.exports) module.exports = { hfdJudge, hfdGroup };

function renderHandfeeDaily(container) {
  if (typeof ErpCompare === 'undefined') { container.innerHTML = '<div class="glass-card cmp-off">โหลดหน้าไม่ครบ กรุณารีเฟรช</div>'; return; }
  const opts = ErpCompare.periodOptions(todayISO(), 6);
  if (!hfdState.period || !opts.some(p => p.from === hfdState.period.from)) hfdState.period = opts[0];
  container.innerHTML = `
    <div class="cmp-wrap">
      <div class="cmp-bar">
        <select class="form-select" onchange="hfdPickPeriod(this.value)" aria-label="รอบเงินเดือน">
          ${opts.map(p => `<option value="${p.from}|${p.to}" ${p.from === hfdState.period.from ? 'selected' : ''}>รอบ ${cmpEsc(p.label)}</option>`).join('')}
        </select>
        <span id="hfd-branch-box"></span>
        <button class="btn btn-ghost cmp-reload" onclick="hfdLoad()" title="โหลดใหม่" aria-label="โหลดใหม่"><i data-lucide="refresh-cw"></i><span class="cf-long"> โหลดใหม่</span></button>
      </div>
      <div class="cmp-note"><span class="cf-long">เทียบค่ามือรวมทั้งวันที่พนักงานส่ง กับค่ามือรวมทั้งวันใน ERP · ยอดใน ERP คือยอดที่ใช้จ่ายเงินเดือน · หน้านี้ดูอย่างเดียว</span><span class="cf-short">ค่ามือรวมรายวัน เทียบกับ ERP · ดูอย่างเดียว</span></div>
      <div id="hfd-body"><div class="glass-card cmp-off">กำลังโหลด…</div></div>
    </div>`;
  if (typeof lucide !== 'undefined') lucide.createIcons();
  hfdLoad();
}

function hfdPickPeriod(v) {
  const [from, to] = String(v).split('|');
  hfdState.period = { from, to, label: ErpCompare.periodLabel(from, to) };
  hfdState.open = {}; hfdState.ownOpen = {}; hfdState.ownView = null;
  hfdLoad();
}

async function hfdLoad() {
  const seq = ++hfdState.seq;
  const body = document.getElementById('hfd-body');
  if (!body) return;
  body.innerHTML = '<div class="glass-card cmp-off">กำลังโหลด…</div>';
  let data;
  try { data = await DB.dailyHandfeeCompareSupabase(hfdState.period.from, hfdState.period.to); }
  catch (e) {
    if (seq !== hfdState.seq) return;
    body.innerHTML = `<div class="glass-card cmp-off"><h4>โหลดข้อมูลไม่สำเร็จ</h4><p>${cmpEsc((e && e.hint) || DB.stockErrorText(e))}</p></div>`;
    return;
  }
  if (seq !== hfdState.seq) return;
  if (!data) { body.innerHTML = '<div class="glass-card cmp-off"><h4>ยังไม่เปิดใช้</h4><p>หน้านี้จะใช้ได้หลังผู้ดูแลระบบเปิดใช้</p></div>'; return; }
  hfdState.lastPull = data.erp_last_pull || null;
  // ตัวทดลองในเครื่องเท่านั้น: ?preview_as=ชื่อเล่น = ดูแบบพนักงานคนนั้นคนเดียว (กรองฝั่งหน้าจอ)
  const pv = typeof location !== 'undefined' && location.hostname === 'localhost' ? new URLSearchParams(location.search).get('preview_as') : null;
  if (pv && data.scope !== 'own' && Array.isArray(data.rows)) {
    const mine = data.rows.filter(r => String(r.staff || '').includes(pv) || String(r.staff_name || '').includes(pv));
    const cnt = {}; mine.forEach(r => { cnt[r.user_id] = (cnt[r.user_id] || 0) + 1; });
    const uid = Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x])[0];
    data.rows = mine.filter(r => String(r.user_id) === uid); data.scope = 'own';
  }
  hfdState.own = data.scope === 'own';   // พนักงาน: ฐานข้อมูลส่งมาเฉพาะของตัวเอง (คุณออม 18/12)
  hfdState.rows = (data.rows || []).map(hfdJudge);
  hfdPaint();
}

function hfdPaint() {
  const body = document.getElementById('hfd-body');
  if (!body) return;
  const branches = [...new Set(hfdState.rows.map(r => r.branch).filter(Boolean))].sort();
  const box = document.getElementById('hfd-branch-box');
  if (box) box.innerHTML = hfdState.own ? '' : `<select class="form-select" onchange="hfdState.branch=this.value;hfdPaint()" aria-label="สาขา">
      <option value="">ทุกสาขา</option>${branches.map(b => `<option ${b === hfdState.branch ? 'selected' : ''}>${cmpEsc(b)}</option>`).join('')}</select>`;
  const rows = hfdState.branch ? hfdState.rows.filter(r => r.branch === hfdState.branch) : hfdState.rows;
  const people = hfdGroup(rows);
  const n = (s) => rows.filter(r => r.status === s).length;
  const sent = rows.reduce((s, r) => s + (r.sent || 0), 0), erp = rows.reduce((s, r) => s + r.erp, 0);
  const shown = hfdState.own || hfdState.view !== 'problem' ? people : people.filter(p => p.bad + p.nosend > 0);
  if (hfdState.own) people.forEach(p => { if (hfdState.open[p.key] === undefined) hfdState.open[p.key] = true; });
  hfdState.people = shown;
  const pull = hfdState.lastPull ? new Date(hfdState.lastPull).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '-';
  if (hfdState.own) { body.innerHTML = hfdPaintOwn(rows, pull); return; }
  body.innerHTML = `
    <div class="cmp-kpis">
      <div><small>ตรงกัน (คน-วัน)</small><b style="color:var(--ok)">${n('ok')}</b></div>
      <div><small>ยอดไม่ตรง (คน-วัน)</small><b style="color:var(--bad)">${n('diff')}</b></div>
      <div><small>ERP มีค่ามือ แต่พนักงานไม่ได้ส่ง</small><b style="color:var(--warn)">${n('nosend')}</b></div>
      <div><small>พนักงานส่งรวม / ERP รวม</small><b>${cmpMoney(sent)} / ${cmpMoney(erp)}</b></div>
    </div>
    <div class="cmp-bar">
      ${hfdState.own ? '' : `<button class="btn ${hfdState.view === 'problem' ? 'btn-primary' : 'btn-ghost'}" onclick="hfdState.view='problem';hfdPaint()">เฉพาะคนที่มีวันไม่ตรง</button>
      <button class="btn ${hfdState.view === 'all' ? 'btn-primary' : 'btn-ghost'}" onclick="hfdState.view='all';hfdPaint()">ทุกคน</button>`}
      <span style="font-size:12.5px;color:var(--ink3,#6b7280)">ดึงจาก ERP ล่าสุด: ${cmpEsc(pull)}</span>
    </div>
    <div class="glass-card cmp-tablebox">
      <table class="cmp-table">
        <thead><tr><th>พนักงาน / วันที่</th><th>สาขา</th><th class="n">พนักงานส่ง</th><th class="n">ERP</th><th class="n">ต่าง (ERP − พนักงานส่ง)</th><th>ผล</th><th>หมายเหตุ</th></tr></thead>
        <tbody>${shown.length ? shown.map(hfdPersonRows).join('') : `<tr><td colspan="7" style="text-align:center;padding:18px">${hfdState.own ? 'ยังไม่มีข้อมูลค่ามือในรอบนี้' : 'ไม่มีวันที่ยอดไม่ตรงในช่วงนี้'}</td></tr>`}</tbody>
      </table>
    </div>`;
  if (typeof lucide !== 'undefined') lucide.createIcons();
}

// ── มุมพนักงาน (คุณออม 20/12): แบบเดียวกับแท็บค่าคอม — กล่องสรุป 3 กล่อง → บรรทัดวันที่ (ยอดค่ามือทั้งวัน + ตรง/ไม่ตรง) → กดวันที่เห็นการ์ดสองฝั่ง
//    โทนสีฟ้า (ค่าคอมโทนชมพู) ให้จำแยกกันได้จากสี · วันที่ไม่มีค่ามือทั้งสองฝั่งไม่แสดง
function hfdPaintOwn(rows, pull) {
  const days = rows.filter(r => r.status !== 'ok' || Math.abs(r.erp) >= HFD_TOL || Math.abs(r.sent || 0) >= HFD_TOL);
  // กล่องเหมือนแท็บค่าคอม: ตรงกัน / ยอดไม่ตรง (มีทั้งสองฝั่งแต่ยอดต่าง) / มีฝั่งเดียว (ERP มีแต่ยังไม่ส่ง หรือส่งแล้วแต่ ERP ยังไม่ลง)
  const kindOf = (r) => r.status === 'ok' ? 'ok' : (r.status === 'nosend' || Math.abs(r.erp) < HFD_TOL) ? 'one' : 'diff';
  const n = (s) => days.filter(r => kindOf(r) === s).length;
  const view = hfdState.ownView || 'diff';   // (คุณออม 20/12) เข้าแท็บค่ามือ เปิดที่กล่อง "ยอดไม่ตรง" ก่อนเสมอ
  const box = (k, cls, num, label) => `<button class="${cls} ${view === k ? 'on' : ''}" onclick="hfdState.ownView='${k}';hfdPaint()"><b>${num}</b><small>${label}</small></button>`;
  const list = days.filter(r => kindOf(r) === view).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const title = view === 'ok' ? 'ตรงกัน' : view === 'diff' ? 'ยอดไม่ตรง' : 'มีฝั่งเดียว';
  const badge = (r) => kindOf(r) === 'ok' ? '<span class="cmp-st ok">ตรง</span>' : kindOf(r) === 'diff' ? `<span class="cmp-st bad">ต่าง ${cmpMoney(Math.abs(r.diff))}</span>`
    : r.status === 'nosend' ? '<span class="cmp-st wait">ฉันยังไม่ส่ง</span>' : '<span class="cmp-st wait">ERP ยังไม่ลง</span>';
  const openD = hfdState.ownOpen || (hfdState.ownOpen = {});
  const line = (r) => {
    const d = String(r.date).slice(0, 10), open = view !== 'ok' ? openD[d] !== false : !!openD[d];   // วันที่มีปัญหากางไว้ให้เลย
    const amt = r.sent != null ? r.sent : r.erp;
    const head = `<button type="button" class="cmp-day ${open ? 'open' : ''}" onclick="hfdOwnToggle('${d}', ${open})">
      <span class="d">${open ? '▾' : '▸'} ${cmpDateBE(d)}</span><span class="a">${cmpMoney(amt)}</span>${badge(r)}</button>`;
    if (!open) return head;
    const src = r.sent == null ? '' : `<span class="cmp-kv">ที่มา <i>${cmpEsc(r.source)}</i></span>`;
    const cnt = r.erp_n ? `<span class="cmp-kv">จำนวน <i>${r.erp_n} รายการ · ${r.erp_customers || 0} ลูกค้า</i></span>` : '';
    const hints = [];
    if (kindOf(r) === 'one' && r.status !== 'nosend') hints.push('มียอดที่ส่ง แต่ใน ERP ยังไม่มีค่ามือของวันนี้');
    if (kindOf(r) === 'diff') hints.push(`ยอดรวมทั้งวันต่างกัน ${cmpMoney(Math.abs(r.diff))} (${r.diff > 0 ? 'ERP มากกว่าที่ส่ง' : 'ที่ส่งมากกว่า ERP'})`);
    if (r.status === 'nosend') hints.push('ใน ERP มีค่ามือของวันนี้ แต่ยังไม่มียอดที่ส่ง');
    if (r.note) hints.push(r.note);
    if (r.erp_branch && r.erp_branch !== r.branch) hints.push('ERP ลงที่สาขา ' + r.erp_branch);
    return head + `<div class="cmp-bill">
      <div class="cmp-two"><div><small>ที่ฉันส่ง</small>${src}${r.sent == null ? '<b class="none">— ไม่มี —</b>' : `<b>ค่ามือ ${cmpMoney(r.sent)}</b>`}</div>
        <div class="${r.status !== 'ok' ? 'diff' : ''}"><small>ใน ERP</small>${cnt}${Math.abs(r.erp) < HFD_TOL ? '<b class="none">— ไม่มี —</b>' : `<b>ค่ามือ ${cmpMoney(r.erp)}</b>`}</div></div>
      ${hints.length ? `<div class="cmp-hint"><b>${r.status === 'ok' ? 'หมายเหตุ' : 'คาดว่า'}</b>${hints.map(x => `<span>${cmpEsc(x)}</span>`).join('')}</div>` : ''}
    </div>`;
  };
  return `<div class="hfd-own">
    <div style="font-size:12.5px;color:var(--ink3,#6b7280);">ดึงจาก ERP ล่าสุด: ${cmpEsc(pull)}</div>
    <div class="cmp-sum3">${box('ok', 'a', n('ok'), 'ตรงกัน')}${box('diff', 'b', n('diff'), 'ยอดไม่ตรง')}${box('one', 'c', n('one'), 'มีฝั่งเดียว')}</div>
    <div class="cmp-sec">${title} (${list.length})</div>
    ${list.length ? '<div class="cmp-days">' + list.map(line).join('') + '</div>' : `<div class="glass-card cmp-off">${days.length ? 'ไม่มีวันในกล่องนี้' : 'ยังไม่มีข้อมูลค่ามือในรอบนี้'}</div>`}
  </div>`;
}
function hfdOwnToggle(d, wasOpen) { const o = hfdState.ownOpen || (hfdState.ownOpen = {}); o[d] = !wasOpen; hfdPaint(); }

function hfdStatus(r) {
  if (r.status === 'ok') return '<span class="cmp-st ok">ตรง</span>';
  if (r.status === 'nosend') return '<span class="cmp-st wait">พนักงานไม่ได้ส่ง</span>';
  return '<span class="cmp-st bad">ไม่ตรง</span>';
}

function hfdPersonRows(p, i) {
  const open = !!hfdState.open[p.key];
  const badge = p.bad + p.nosend > 0
    ? `<span class="cmp-st bad">ไม่ตรง ${p.bad + p.nosend} วัน</span>` : '<span class="cmp-st ok">ตรงทุกวัน</span>';
  const head = `<tr class="person ${open ? 'open' : ''}" onclick="hfdToggle(${i})">
      <td><b>${open ? '▾' : '▸'} ${cmpEsc(p.staff)}</b> <small style="color:var(--ink3,#6b7280)">${cmpEsc(p.staff_name)}</small></td>
      <td>${cmpEsc(p.branch)}</td><td class="n">${cmpMoney(p.sent)}</td><td class="n">${cmpMoney(p.erp)}</td>
      <td class="n ${Math.abs(p.diff) >= HFD_TOL ? 'cmp-neg' : ''}">${cmpSigned(p.diff)}</td><td>${badge}</td><td>${p.days.length} วัน</td></tr>`;
  if (!open) return head;
  const days = p.days.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map((r) => {
    const notes = [r.note, r.sent != null ? r.source : '', r.erp_n ? `ERP ${r.erp_n} รายการ · ${r.erp_customers || 0} ลูกค้า` : '',
      r.erp_branch && r.erp_branch !== r.branch ? `ERP สาขา ${r.erp_branch}` : ''].filter(Boolean).join(' · ');
    return `<tr class="sub"><td>${cmpDay(r.date)}</td><td></td>
      <td class="n">${r.sent == null ? '<span style="color:var(--ink3,#6b7280)">ไม่ได้ส่ง</span>' : cmpMoney(r.sent)}</td>
      <td class="n">${cmpMoney(r.erp)}</td>
      <td class="n ${r.status !== 'ok' ? 'cmp-neg' : ''}">${r.status === 'ok' ? '-' : cmpSigned(r.diff)}</td>
      <td>${hfdStatus(r)}</td><td style="font-size:12.5px;color:var(--ink3,#6b7280)">${cmpEsc(notes)}</td></tr>`;
  }).join('');
  return head + days;
}

function hfdToggle(i) {
  const p = hfdState.people[i];
  if (!p) return;
  hfdState.open[p.key] = !hfdState.open[p.key];
  hfdPaint();
}
