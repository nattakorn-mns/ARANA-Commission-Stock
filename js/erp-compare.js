// เทียบค่าคอม/ค่ามือกับ ERP (คุณออม 14/11) — ส่วนคำนวณล้วน ไม่แตะหน้าจอ/ฐานข้อมูล (ทดสอบด้วย node ได้)
// ERP คือยอดที่ใช้จ่ายเงินเดือน ระบบนี้แค่ตรวจทาน
//
// ขั้นตอนจับคู่ (ไม่มีเลขอ้างอิงบรรทัดต่อบรรทัดระหว่างสองระบบ)
//   1) แตกทั้งสองฝั่งเป็นบรรทัด: วันที่ · สาขา · HN · พนักงาน · ประเภท (ค่ามือ/ค่าคอม) · โปรแกรม · ยอด
//      ฝั่ง ERP แยกค่ามือ/ค่าคอมด้วยกติกาเดียวกับเงินเดือน ERP (splitStaffFee ใน src/lib/staff-fee-split.js)
//   2) รวมยอดเป็นกลุ่ม วันที่+สาขา+HN+พนักงาน+ประเภท — ยอดรวมตรงกัน = ตรงทั้งกลุ่ม
//   3) กลุ่มที่ไม่ตรง: จับคู่ในกลุ่มตามโปรแกรม/ยอด
//   4) ที่เหลือ: จับคู่ข้ามวันได้ไม่เกิน ±3 วัน (สาขา+HN+พนักงาน+ประเภทเดียวกัน)
//   5) ที่เหลือจริง ๆ = มีฝั่งเดียว (ERP ยังไม่ลง / ยังไม่ได้ส่งในระบบนี้)
// รอบเงินเดือน = วันที่ 26 ถึง 25 ของเดือนถัดไป
(function (root) {
  'use strict';

  const TOL = 0.01;       // ต่างไม่เกิน 1 สตางค์ = ตรง
  const DAY_WINDOW = 1;   // จับคู่ข้ามวันได้ ±1 วัน (คุณออม 19/12: ส่งภายในวัน อนุโลมเช้าวันถัดไป — เดิม ±3)
  const START_PERIOD_END = '2026-11-25'; // ตุลาคมเทียบไม่ได้ (ERP นำเข้าเงินเดือนจากไฟล์) เริ่มรอบ 26 ต.ค.–25 พ.ย.

  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const r2 = (n) => Math.round(num(n) * 100) / 100;
  const normName = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const normHn = (s) => String(s == null ? '' : s).replace(/\s+/g, '').toUpperCase();
  // "สาขาพิษณุโลก" → "พิษณุโลก" · Back Office/ว่าง → พิษณุโลก (กติกาเดียวกับ private.erp_branch_name)
  function normBranch(s) {
    const t = String(s == null ? '' : s).replace(/^\s*สาขา\s*/, '').trim();
    if (!t || /^back office$/i.test(t)) return 'พิษณุโลก';
    return t;
  }
  const normProg = (s) => normName(s).toLowerCase().replace(/^มัดจำ\s*:\s*/, '').replace(/[\s\-_.,*()]+/g, '');

  // ── (คุณออม 19/12) ชื่อลูกค้าใกล้เคียง: ตัดคำนำหน้า/ช่องว่าง/ตัวพิมพ์ แล้ววัดว่าตัวอักษรต่างกันกี่ตัว ──
  const NAME_SIM_MIN = 0.75;  // เหมือนกัน 75% ขึ้นไป = น่าจะคนเดียวกัน
  const NAME_DAY_WINDOW = 1;  // จับคู่ด้วยชื่อ: วันเดียวกัน หรือห่างไม่เกิน 1 วัน (กติกา: ส่งภายในวัน อนุโลมเช้าวันถัดไป)
  const NAME_PREFIX = new RegExp('^(นางสาว|น[.]ส[.]|นาง|นาย|คุณ|ด[.]ญ[.]|ด[.]ช[.]|เด็กหญิง|เด็กชาย|miss|mrs[.]?|mr[.]?|ms[.]?)[ ]*', 'i');
  const normCust = (s) => normName(s).replace(NAME_PREFIX, '').replace(/ /g, '').toLowerCase();
  function editDistance(a, b) {
    const prev = []; for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      let last = prev[0]; prev[0] = i;
      for (let j = 1; j <= b.length; j++) { const keep = prev[j]; prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1)); last = keep; }
    }
    return prev[b.length];
  }
  function nameSim(a, b) {
    const x = normCust(a), y = normCust(b);
    if (!x || !y) return 0;
    return 1 - editDistance(x, y) / Math.max(x.length, y.length);
  }
  // ประเภทการขาย → คำเดียวกันทั้งสองฝั่ง (ฝั่งนี้: upsell/crosssell/product · ERP: อัพเพิ่ม/ขายเพิ่ม/ขายสินค้า/แบ่งจ่าย…/มัดจำ)
  const CS_SALE_TEXT = { upsell: 'อัพเซลส์', crosssell: 'ขายเพิ่ม', product: 'ขายสินค้า' };
  function saleKind(s) {
    const v = String(s || '');
    if (v === 'upsell' || /อัพ/.test(v)) return 'upsell';
    if (v === 'crosssell' || /ขายเพิ่ม/.test(v)) return 'crosssell';
    if (v === 'product' || /สินค้า/.test(v)) return 'product';
    return v ? 'other' : '';
  }

  // ── วันที่ (YYYY-MM-DD ล้วน ไม่ขึ้นกับเขตเวลาเครื่อง) ──
  const iso = (d) => String(d || '').slice(0, 10);
  function toDays(d) { const [y, m, dd] = iso(d).split('-').map(Number); return Date.UTC(y, m - 1, dd) / 86400000; }
  function fromDays(n) { const d = new Date(n * 86400000); return d.toISOString().slice(0, 10); }
  function addDays(d, n) { return fromDays(toDays(d) + n); }

  // รอบเงินเดือนที่วันนี้อยู่: 26 → 25
  function payrollPeriod(dateIso) {
    const [y, m, d] = iso(dateIso).split('-').map(Number);
    let sy = y, sm = m; // เดือนของวันที่ 26 ที่เริ่มรอบ
    if (d < 26) { sm = m - 1; if (sm < 1) { sm = 12; sy = y - 1; } }
    let ey = sy, em = sm + 1; if (em > 12) { em = 1; ey = sy + 1; }
    const p2 = (n) => String(n).padStart(2, '0');
    const from = `${sy}-${p2(sm)}-26`, to = `${ey}-${p2(em)}-25`;
    return { from, to, label: periodLabel(from, to) };
  }
  const TH_MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  function periodLabel(from, to) {
    const f = iso(from).split('-').map(Number), t = iso(to).split('-').map(Number);
    return `${f[2]} ${TH_MON[f[1] - 1]} – ${t[2]} ${TH_MON[t[1] - 1]} ${t[0] + 543}`;
  }
  // รายการรอบให้เลือก: รอบปัจจุบันย้อนหลัง n รอบ ไม่ก่อนรอบแรกที่เทียบได้
  function periodOptions(todayIso, n) {
    const out = [];
    let p = payrollPeriod(todayIso);
    for (let i = 0; i < (n || 6); i++) {
      if (p.to < START_PERIOD_END) break;
      out.push(p);
      p = payrollPeriod(addDays(p.from, -1));
    }
    if (!out.length) out.push(payrollPeriod(START_PERIOD_END));
    return out;
  }

  // ── กติกาแยกค่ามือ/ค่าคอม ของ ERP (คัดลอกจาก src/lib/staff-fee-split.js ของ ERP ห้ามแก้ต่างจากต้นฉบับ) ──
  function splitStaffFee(cm) {
    const isNew = !!cm && (cm.commission_amount != null || cm.hand_fee_amount != null);
    const src = cm && cm.source;
    const include = isNew || !src || src === 'service_usage' || src === 'service_usage_edit' || src === 'receipt' || src === 'deposit';
    const amt = Number((cm && cm.amount) || 0);
    const isEditComm = src === 'service_usage_edit' && /คอมมิช/.test(String((cm && cm.role) || ''));
    const isReceipt = src === 'receipt' || src === 'deposit' || isEditComm;
    return {
      include,
      comm: isNew ? Number(cm.commission_amount || 0) : isReceipt ? amt : 0,
      hand: isNew ? Number(cm.hand_fee_amount || 0) : isReceipt ? 0 : amt,
    };
  }

  // ── หาบัญชีพนักงาน: รหัสพนักงาน ERP ก่อน ไม่มีค่อยเทียบชื่อเต็ม (ชื่อซ้ำหลายคน = หาไม่เจอ) ──
  function makeStaffResolver(users) {
    const byCode = new Map(), byName = new Map();
    // บัญชีที่ปิดแล้ว (เช่น บัญชีรหัสเก่าที่ซ้ำกับบัญชีใหม่ของคนเดียวกัน) ไม่นับเป็น "ชื่อซ้ำ" — ใช้เฉพาะเมื่อไม่มีบัญชีที่เปิดใช้ชื่อนั้น
    const list = users || [];
    const active = list.filter((u) => u.is_active !== false), closed = list.filter((u) => u.is_active === false);
    list.forEach((u) => { if (u.erp_emp_code) byCode.set(String(u.erp_emp_code).trim(), u); });
    active.forEach((u) => {
      const n = normName(u.name);
      if (n) byName.set(n, byName.has(n) ? null : u); // null = ชื่อซ้ำ
    });
    const closedSeen = new Set();
    closed.forEach((u) => {
      const n = normName(u.name);
      if (!n || (byName.has(n) && !closedSeen.has(n))) return;
      byName.set(n, closedSeen.has(n) ? null : u); closedSeen.add(n);
    });
    return function resolve(code, name) {
      if (code && byCode.has(String(code).trim())) return byCode.get(String(code).trim());
      const n = normName(name);
      return (n && byName.get(n)) || null;
    };
  }

  // ฝั่งระบบนี้ → บรรทัด
  // รายการที่ถูกตีกลับ/ยกเลิก ไม่นับ (ฐานข้อมูลตัดให้แล้ว กันซ้ำที่หน้าเว็บอีกชั้น) (คุณออม 14/11)
  const CS_SKIP_STATUS = ['ตีกลับ', 'ยกเลิก'];
  function explodeCs(csLines) {
    return (csLines || []).filter((l) => Math.abs(num(l.amount)) > TOL / 2 && !CS_SKIP_STATUS.includes(String(l.status || '').trim())).map((l) => ({
      side: 'cs',
      id: `cs:${l.src}:${l.id}`,
      src: l.src, rawId: l.id, bill_id: l.bill_id || null, deposit_id: l.deposit_id || null,
      date: iso(l.date), branch: normBranch(l.branch), hn: normHn(l.hn), customer_name: l.customer_name || '',
      staffKey: l.staff_user_id ? 'u:' + l.staff_user_id : 'u:?', staff_user_id: l.staff_user_id || null,
      fee_kind: l.fee_kind, amount: r2(l.amount), program: l.program || '', base: l.base == null ? null : num(l.base), pct: l.pct == null ? null : num(l.pct),
      paid: l.paid == null ? null : num(l.paid), sale_type: l.sale_type || null, deposit_no: l.deposit_no || null, late: l.late || null,
      sale_text: l.src === 'deposit' ? 'มัดจำ' : (CS_SALE_TEXT[l.sale_type] || ''),
    }));
  }

  // ฝั่ง ERP → บรรทัด (แถวที่ยกเลิกแล้วไม่นับ)
  function explodeErp(erpRows, users) {
    const resolve = makeStaffResolver(users);
    const out = [];
    (erpRows || []).forEach((row) => {
      if (row.voided === true) return;
      const lines = Array.isArray(row.staff_commissions) ? row.staff_commissions : [];
      lines.forEach((cm, idx) => {
        if (!cm || typeof cm !== 'object') return;
        const sp = splitStaffFee(cm);
        if (!sp.include) return;
        const u = resolve(cm.emp_code, cm.name);
        // ยอดคิดคอมที่ ERP เก็บไว้จริง · มัดจำ/รับชำระเพิ่ม ไม่ได้เก็บ (base_amount ของแถวคือราคาเต็มของรายการ ไม่ใช่ยอดที่รับครั้งนี้) → ไม่โชว์ ไม่เอามาเทียบ
        const rate = num(cm.rate), partPay = cm.source === 'deposit' || cm.source === 'receipt_payment';
        const sureBase = cm.commission_base != null && cm.commission_base !== '' ? num(cm.commission_base) : rate > 0 && sp.comm ? r2(sp.comm / rate) : null;
        const base = {
          side: 'erp', sc_id: row.id, date: iso(row.service_date), branch: normBranch(row.branch), hn: normHn(row.customer_hn),
          customer_name: row.customer_name || '', staff_user_id: u ? u.id : null,
          staffKey: u ? 'u:' + u.id : 'n:' + normName(cm.name), staff_name: normName(cm.name), emp_code: cm.emp_code || null,
          program: cm.program || row.service_name || '', base: sureBase != null ? sureBase : (partPay || row.base_amount == null ? null : num(row.base_amount)), baseSure: sureBase != null,
          receipt_id: row.receipt_id || null, deposit_id: row.deposit_id || null, queue_entry_id: row.queue_entry_id || null,
          bill_ref: row.receipt_no || (row.deposit_no ? 'มัดจำ ' + row.deposit_no : '') || row.queue_ref || '',
          keyed_by_name: row.keyed_by_name || '',
          paid: partPay || row.base_amount == null ? null : num(row.base_amount),
          sale_text: cm.source === 'deposit' ? 'มัดจำ' : (cm.upsell_type || ''),
        };
        if (Math.abs(sp.hand) > TOL / 2) out.push({ ...base, id: `erp:${row.id}:${idx}:hand`, fee_kind: 'ค่ามือ', amount: r2(sp.hand) });
        if (Math.abs(sp.comm) > TOL / 2) out.push({ ...base, id: `erp:${row.id}:${idx}:comm`, fee_kind: 'ค่าคอม', amount: r2(sp.comm) });
      });
    });
    return out;
  }

  const groupKey = (l) => [l.date, l.branch, l.hn, l.staffKey, l.fee_kind].join('|');
  const looseKey = (l) => [l.branch, l.hn, l.staffKey, l.fee_kind].join('|');
  const sum = (arr) => r2(arr.reduce((s, l) => s + num(l.amount), 0));
  // (คุณออม 14/11) ปัดเป็นสตางค์ก่อนเทียบ — 100.01 กับ 100 ต้องนับว่า "ตรง" (ทศนิยมคอมพิวเตอร์ได้ 0.0100000001 เกิน 0.01)
  const same = (a, b) => Math.abs(Math.round(num(a) * 100) - Math.round(num(b) * 100)) <= Math.round(TOL * 100);
  const progMatch = (a, b) => { const x = normProg(a), y = normProg(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

  function makeItem(status, cs, erp, extra) {
    const all = cs.concat(erp);
    const first = cs[0] || erp[0];
    const csAmount = sum(cs), erpAmount = sum(erp);
    const ids = all.map((l) => l.id).sort();
    return Object.assign({
      status, key: ids.join(','), cs, erp,
      fee_kind: first.fee_kind, staffKey: first.staffKey, staff_user_id: (cs[0] || erp[0]).staff_user_id || (erp[0] && erp[0].staff_user_id) || null,
      date: (cs[0] || erp[0]).date, branch: first.branch, hn: first.hn,
      customer_name: (cs.find((l) => l.customer_name) || erp.find((l) => l.customer_name) || {}).customer_name || '',
      program: (cs[0] || erp[0]).program, csAmount, erpAmount, diff: r2(erpAmount - csAmount), dayShift: 0,
    }, extra || {});
  }

  // จับคู่ในกลุ่มเดียวกัน: โปรแกรม+ยอดตรง → ยอดตรง → โปรแกรมตรงแต่ยอดต่าง
  function pairWithin(cs, erp, items) {
    const csL = cs.slice(), erL = erp.slice();
    const take = (pred, status) => {
      for (let i = 0; i < csL.length; i++) {
        const j = erL.findIndex((e) => pred(csL[i], e));
        if (j >= 0) { items.push(makeItem(status, [csL[i]], [erL[j]])); csL.splice(i, 1); erL.splice(j, 1); i--; }
      }
    };
    take((c, e) => same(c.amount, e.amount) && progMatch(c.program, e.program), 'match');
    take((c, e) => same(c.amount, e.amount), 'match');
    take((c, e) => progMatch(c.program, e.program), 'mismatch');
    return { cs: csL, erp: erL };
  }

  // (คุณออม 25/12) "น่าจะส่งซ้ำ": ค่าคอมที่ ERP ไม่มี แต่คนเดียวกันส่งไว้อีกบรรทัด วันเดียวกัน ลูกค้าเดียวกัน ยอดเท่ากัน และรายการเดียวกัน
  //   บอกเฉพาะบรรทัดที่เกินมา — ถ้า ERP มีครบสองรายการ ทั้งคู่จะ "ตรงกัน" ไม่ขึ้นคำเตือน · dup: 'erp' = อีกบรรทัดมีคู่ใน ERP แล้ว · 'cs' = ERP ยังไม่มีเลยสักบรรทัด
  const realHn = (h) => /[0-9]/.test(h || '');
  function sameSale(a, b) {
    if (a.id === b.id || a.fee_kind !== 'ค่าคอม' || a.fee_kind !== b.fee_kind || a.staffKey !== b.staffKey || a.date !== b.date || !same(a.amount, b.amount)) return false;
    const cust = realHn(a.hn) && realHn(b.hn) ? a.hn === b.hn : nameSim(a.customer_name, b.customer_name) >= NAME_SIM_MIN;
    return cust && progMatch(a.program, b.program);
  }
  // (คุณออม 25/12) ค่าคอมเท่ากันอย่างเดียวไม่พอ ยอดที่ทำได้ (ยอดคิดคอม) ต้องตรงด้วย — ต่างไม่เกิน 1 บาท = เศษปัด
  function markBase(items) {
    items.forEach((it) => {
      if (it.status !== 'match' || it.fee_kind !== 'ค่าคอม' || !it.cs.length || !it.erp.length) return;
      if (it.cs.some((l) => l.base == null) || it.erp.some((l) => !l.baseSure)) return;
      const d = r2(it.erp.reduce((s, l) => s + l.base, 0) - it.cs.reduce((s, l) => s + l.base, 0));
      if (Math.abs(d) > 1) { it.status = 'mismatch'; it.baseDiff = d; }
    });
  }
  function markDup(items) {
    const seen = [];
    items.forEach((it) => {
      if (it.status !== 'cs_only' || it.cs.length !== 1) return;
      const l = it.cs[0];
      if (items.some((o) => o.erp.length && o.cs.some((x) => sameSale(l, x)))) it.dup = 'erp';
      else if (seen.some((x) => sameSale(l, x))) it.dup = 'cs';
      seen.push(l);
    });
  }

  function compare(csLines, erpLines, opts) {
    const o = Object.assign({ from: null, to: null }, opts || {});
    const items = [];
    const groups = new Map();
    csLines.forEach((l) => { const k = groupKey(l); if (!groups.has(k)) groups.set(k, { cs: [], erp: [] }); groups.get(k).cs.push(l); });
    erpLines.forEach((l) => { const k = groupKey(l); if (!groups.has(k)) groups.set(k, { cs: [], erp: [] }); groups.get(k).erp.push(l); });

    let leftCs = [], leftErp = [];
    groups.forEach((g) => {
      if (g.cs.length && g.erp.length && same(sum(g.cs), sum(g.erp))) { items.push(makeItem('match', g.cs, g.erp)); return; }
      if (!g.cs.length || !g.erp.length) { leftCs = leftCs.concat(g.cs); leftErp = leftErp.concat(g.erp); return; }
      const rest = pairWithin(g.cs, g.erp, items);
      leftCs = leftCs.concat(rest.cs); leftErp = leftErp.concat(rest.erp);
    });

    // ข้ามวัน ±3: ยอดตรงก่อน (วันใกล้สุด) แล้วค่อยจับคู่ที่ยอดต่าง (วันใกล้สุด โปรแกรมเดียวกันก่อน)
    const pairAcross = (needSame, status) => {
      const order = leftCs.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      order.forEach((c) => {
        let best = -1, bestScore = Infinity;
        leftErp.forEach((e, j) => {
          if (looseKey(e) !== looseKey(c)) return;
          const dd = Math.abs(toDays(e.date) - toDays(c.date));
          if (dd > DAY_WINDOW) return;
          if (needSame && !same(e.amount, c.amount)) return;
          const score = dd * 10 + (progMatch(c.program, e.program) ? 0 : 5);
          if (score < bestScore) { bestScore = score; best = j; }
        });
        if (best >= 0) {
          const e = leftErp[best];
          items.push(makeItem(same(e.amount, c.amount) ? 'match' : status, [c], [e], { dayShift: toDays(e.date) - toDays(c.date) }));
          leftErp.splice(best, 1);
          leftCs.splice(leftCs.indexOf(c), 1);
        }
      });
    };
    pairAcross(true, 'match');
    pairAcross(false, 'mismatch');

    // (คุณออม 19/12) รอบเก็บตก: เลข HN ไม่ตรง/ไม่มี แต่น่าจะเป็นลูกค้าคนเดียวกัน — ยึดชื่อลูกค้า + ชื่อรายการเป็นหลัก
    // ต้องพนักงาน/สาขา/ประเภทเงินเดียวกัน และวันเดียวกันหรือห่างไม่เกิน 1 วัน · คู่ที่ได้ติดป้าย nameMatch ให้คนตรวจเห็น
    const staffKeyOf = (l) => [l.branch, l.staffKey, l.fee_kind].join('|');
    const pairByName = (pred, why) => {
      const order = leftCs.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      order.forEach((c) => {
        let best = -1, bestScore = Infinity;
        leftErp.forEach((e, j) => {
          if (staffKeyOf(e) !== staffKeyOf(c)) return;
          const dd = Math.abs(toDays(e.date) - toDays(c.date));
          if (dd > NAME_DAY_WINDOW) return;
          const sim = nameSim(c.customer_name, e.customer_name);
          if (!pred(c, e, sim)) return;
          const kindOk = saleKind(c.sale_text || c.sale_type) && saleKind(c.sale_text || c.sale_type) === saleKind(e.sale_text);
          const score = dd * 100 + (1 - sim) * 10 + (kindOk ? 0 : 1) + Math.min(Math.abs(num(e.amount) - num(c.amount)), 999) / 1000;
          if (score < bestScore) { bestScore = score; best = j; }
        });
        if (best >= 0) {
          const e = leftErp[best];
          items.push(makeItem(same(e.amount, c.amount) ? 'match' : 'mismatch', [c], [e], {
            dayShift: toDays(e.date) - toDays(c.date), nameMatch: why, nameSim: Math.round(nameSim(c.customer_name, e.customer_name) * 100),
            hn: e.hn || c.hn,
          }));
          leftErp.splice(best, 1);
          leftCs.splice(leftCs.indexOf(c), 1);
        }
      });
    };
    const simOk = (s) => s >= NAME_SIM_MIN;
    pairByName((c, e, s) => simOk(s) && progMatch(c.program, e.program), 'name+program');           // ชื่อ + รายการ (ยอดต่างได้)
    pairByName((c, e, s) => simOk(s) && same(c.amount, e.amount), 'name+amount');                    // ชื่อ + ยอดเท่ากัน (พิมพ์ชื่อรายการต่างกัน)
    pairByName((c, e, s) => !simOk(s) && progMatch(c.program, e.program) && same(c.amount, e.amount), 'program+amount'); // ชื่อใช้ไม่ได้ แต่รายการ + ยอดตรง
    pairByName((c, e, s) => simOk(s), 'name');                                                        // เหลือแต่ชื่อ (รายการ+ยอดต่าง) → ให้คนดู

    leftCs.forEach((l) => items.push(makeItem('cs_only', [l], [])));
    leftErp.forEach((l) => items.push(makeItem('erp_only', [], [l])));
    markDup(items);
    markBase(items);

    // เฉพาะรายการในรอบที่เลือก (ดึงมาเผื่อ ±3 วันไว้จับคู่เท่านั้น)
    const inRange = (it) => {
      const d = it.cs.length ? it.cs[0].date : it.erp[0].date;
      return (!o.from || d >= o.from) && (!o.to || d <= o.to);
    };
    return items.filter(inRange).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  // เรื่องที่แจ้งไปแล้วของรายการนี้ (ดูจากเลขบรรทัดที่ซ้อนกัน — รายการจับคู่ใหม่แล้วยังเจอเรื่องเดิม)
  function findReport(item, reports) {
    const ids = new Set(item.cs.map((l) => l.id).concat(item.erp.map((l) => l.id)));
    // มีหลายเรื่อง (แจ้งใหม่หลังไม่อนุมัติ) = ใช้เรื่องล่าสุด
    const hit = (reports || []).filter((r) => r.status !== 'ยกเลิก')
      .filter((r) => r.match_key === item.key || (r.cs_ids || []).concat(r.erp_ids || []).some((id) => ids.has(id)));
    return hit.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''))).pop() || null;
  }

  // ป้ายสถานะของรายการ (ส่งแล้ว / หน้าร้านแก้แล้ว / ผู้ตรวจรับเรื่อง ...)
  function reportLabel(r) {
    if (!r) return null;
    // (00510 · 25/12) พนักงานแก้ยอดเอง / หน้าร้านแก้แล้ว → รอผู้ตรวจยืนยัน
    const wrongAgain = !!(r.front && r.front.still_wrong);
    if (r.confirm_state === 'รอยืนยัน') return { text: r.kind === 'erp_wrong' ? 'หน้าร้านแก้แล้ว รอยืนยัน' : 'แก้แล้ว รอยืนยัน', tone: 'wait', who: 'ผู้ตรวจ' };
    if (r.confirm_state === 'รอหน้าร้านแก้') return { text: wrongAgain ? 'แก้แล้วยังไม่ตรง รอหน้าร้าน' : 'แก้แล้ว รอหน้าร้านแก้ ERP', tone: wrongAgain ? 'bad' : 'wait', who: 'หน้าร้าน' };
    if (r.confirm_state === 'หน้าร้านไม่แก้') return { text: 'หน้าร้านไม่แก้ รอผู้ตรวจ', tone: 'bad', who: 'ผู้ตรวจ' };
    if (r.confirm_state === 'ยืนยันแล้ว') return { text: 'ผู้ตรวจยืนยันแล้ว', tone: 'ok', who: null };
    if (r.confirm_state === 'ไม่อนุมัติ') return { text: 'ผู้ตรวจไม่อนุมัติ', tone: 'bad', who: null };
    if (r.kind === 'erp_wrong') {
      if (r.status === 'ส่งแล้ว' && wrongAgain) return { text: 'หน้าร้านแก้แล้วยังไม่ตรง', tone: 'bad', who: 'หน้าร้าน' };
      if (r.status === 'กำลังส่ง') return { text: 'กำลังส่งให้หน้าร้าน', tone: 'wait', who: 'หน้าร้าน' };
      if (r.status === 'ส่งไม่สำเร็จ') return { text: 'ส่งไม่สำเร็จ กดส่งอีกครั้ง', tone: 'bad', who: null };
      if (r.status === 'ส่งแล้ว') return { text: 'ส่งแล้ว รอหน้าร้านแก้', tone: 'wait', who: 'หน้าร้าน' };
      if (r.status === 'หน้าร้านแก้แล้ว') return { text: 'หน้าร้านแก้แล้ว', tone: 'ok', who: null };
      if (r.status === 'หน้าร้านแจ้งว่าไม่ต้องแก้') return { text: 'หน้าร้านแจ้งว่าไม่ต้องแก้', tone: 'bad', who: null };
    } else {
      if (r.status === 'ส่งแล้ว') return { text: 'ส่งแล้ว รอผู้ตรวจ', tone: 'wait', who: 'ผู้ตรวจ' };
      if (r.status === 'ผู้ตรวจรับเรื่อง') return { text: 'ผู้ตรวจรับเรื่อง', tone: 'ok', who: null };
    }
    return { text: r.status, tone: 'wait', who: null };
  }

  // สรุปต่อพนักงาน (หน้าผู้ตรวจ)
  function summarize(items, reports) {
    const by = new Map();
    items.forEach((it) => {
      const k = it.staffKey;
      if (!by.has(k)) by.set(k, { staffKey: k, staff_user_id: it.staff_user_id, staff_name: (it.erp[0] && it.erp[0].staff_name) || '', branch: it.branch,
        csTotal: 0, erpTotal: 0, match: 0, mismatch: 0, cs_only: 0, erp_only: 0, waitFront: 0, waitAudit: 0, notReported: 0, items: [] });
      const s = by.get(k);
      s.csTotal = r2(s.csTotal + it.csAmount); s.erpTotal = r2(s.erpTotal + it.erpAmount);
      s[it.status] += 1;
      if (it.status !== 'match') {
        s.items.push(it);
        const lb = reportLabel(findReport(it, reports));
        if (!lb) s.notReported += 1;
        else if (lb.who === 'หน้าร้าน') s.waitFront += 1;
        else if (lb.who === 'ผู้ตรวจ') s.waitAudit += 1;
      }
    });
    return Array.from(by.values()).map((s) => Object.assign(s, { diff: r2(s.erpTotal - s.csTotal) }))
      .sort((a, b) => (b.mismatch + b.cs_only + b.erp_only) - (a.mismatch + a.cs_only + a.erp_only) || Math.abs(b.diff) - Math.abs(a.diff));
  }

  function counts(items) {
    const c = { match: 0, mismatch: 0, cs_only: 0, erp_only: 0 };
    items.forEach((it) => { c[it.status] += 1; });
    return c;
  }

  // ทั้งหมดในครั้งเดียว: ข้อมูลจาก erp_compare_data → รายการ + สรุป
  function run(data) {
    const users = (data && data.users) || [];
    const cs = explodeCs(data && data.cs_lines);
    const erp = explodeErp(data && data.erp_rows, users);
    const items = compare(cs, erp, { from: data && data.from, to: data && data.to });
    return { items, counts: counts(items), summary: summarize(items, data && data.reports) };
  }

  const api = { TOL, DAY_WINDOW, START_PERIOD_END, normName, normHn, normBranch, normProg, normCust, nameSim, saleKind, NAME_SIM_MIN, NAME_DAY_WINDOW, payrollPeriod, periodLabel, periodOptions, addDays,
    splitStaffFee, makeStaffResolver, explodeCs, explodeErp, compare, findReport, reportLabel, summarize, counts, run };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ErpCompare = api;
})(typeof window !== 'undefined' ? window : globalThis);
