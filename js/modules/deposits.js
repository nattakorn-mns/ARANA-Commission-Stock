/**
 * ARANA CLINIC — Deposit / online closing module
 */

let depositProgramsCache = [];
let depositEvidence = [];

async function renderDeposits(container) {
  depositEvidence = [];
  depKind = 'deposit';
  // (คุณออม 14/11) โหมด "ขอแก้ไขมัดจำ" ใช้กับการเปิดหน้าครั้งแรกหลังกด "ขอแก้ไข" เท่านั้น (ล้างฟอร์ม/เปิดเมนูใหม่ = ฟอร์มมัดจำใหม่ตามปกติ)
  if (depEditState && depEditState.fresh) { depEditState.fresh = false; setTimeout(depEditApply, 0); } else depEditState = null;
  container.innerHTML = '<div style="padding:24px;text-align:center;color:var(--gray-400);">กำลังโหลดข้อมูล...</div>';
  depositProgramsCache = currentUser.role === 'Frontdesk' ? await DB.getProgramsSupabase(currentBranch) : [];

  container.innerHTML = `
  <div class="opd-form">
    <div class="alert-box alert-info" style="margin-bottom:16px;">
      <i data-lucide="info"></i>
      <span>ใช้สำหรับลูกค้าที่ชำระมัดจำแล้วแต่ยังไม่มี OPD เมื่อเงินได้รับการยืนยัน ระบบจะรับรองสิทธิ์ค่าคอมทันที</span>
    </div>

    <div class="opd-section">
      <div class="opd-section-head"><h3><i data-lucide="wallet-cards"></i>ข้อมูลยอดมัดจำ</h3></div>
      <div class="opd-section-body">
        <div class="dep-kind-switch" role="radiogroup" aria-label="ประเภท">
          <label><input type="radio" name="dep-kind" value="deposit" checked onchange="depSetKind(this.value)"> <span>วางมัดจำ</span></label>
          <label><input type="radio" name="dep-kind" value="appt" onchange="depSetKind(this.value)"> <span>นัดหมายไม่วางมัดจำ</span></label>
        </div>
        <div class="form-row">
          <div class="form-group dep-money"><label class="form-label">วันที่รับเงิน <span class="required">*</span></label><input id="dep-date" type="date" class="form-input" value="${todayISO()}" max="${todayISO()}" /></div>
          <div class="form-group"><label class="form-label">สาขาที่ลูกค้าจะมาใช้บริการ <span class="required">*</span></label>
            <select id="dep-branch" class="form-select" onchange="depBranchChanged(this.value)">${depBranchOptions()}</select></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">ชื่อลูกค้า <span class="required">*</span></label><input id="dep-customer" class="form-input" placeholder="ชื่อ-นามสกุล" /></div>
          <div class="form-group"><label class="form-label">เบอร์โทร</label><input id="dep-phone" class="form-input" inputmode="tel" placeholder="เช่น 08x-xxx-xxxx" /></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">HN (ถ้ามี)</label><input id="dep-hn" class="form-input" placeholder="HN0001 (ลูกค้าใหม่เว้นว่างได้)" /></div>
          <div class="form-group"><label class="form-label">ช่องทางที่ปิดยอด <span class="required">*</span></label>
            <select id="dep-channel" class="form-select" onchange="depUpdateCommission()"><option value="">-- เลือกช่องทาง --</option>${salesChannels().map(c => `<option>${String(c).replace(/</g, '&lt;')}</option>`).join('')}</select>
          </div>
        </div>
        <div class="form-group" style="margin-bottom:16px;"><label class="form-label">โปรแกรมที่จอง <span class="required">*</span></label>
          <select id="dep-program" class="form-select">${depProgramOptions()}</select>
          <label class="dep-surgery"><input type="checkbox" id="dep-surgery" onchange="depUpdateCommission()"> ศัลยกรรม (มัดจำตามกติกา ${formatCurrency(appSettings.chat_commission.surgery_amount)} บาท)</label>
        </div>
        <div class="form-row">
          <div class="form-group"><label class="form-label">ราคาเต็มของโปรแกรม</label><input id="dep-package-price" type="number" min="0" step="0.01" class="form-input" placeholder="0.00" oninput="depUpdateCommission()" /></div>
          <div class="form-group dep-money"><label class="form-label">ยอดมัดจำที่รับจริง <span class="required">*</span></label><input id="dep-amount" type="number" min="0.01" step="0.01" class="form-input" placeholder="0.00" oninput="depUpdateCommission()" /></div>
        </div>
        <div class="form-row">
          <div class="form-group dep-money"><label class="form-label">วิธีชำระ <span class="required">*</span></label><select id="dep-payment-method" class="form-select"><option value="">-- เลือกวิธีชำระ --</option><option>โอนเงิน</option><option>บัตรเครดิต</option><option>เงินสด</option><option>QR Payment</option><option>อื่นๆ</option></select></div>
          <div class="form-group"><label class="form-label">เลขใบเสร็จ/เลขอ้างอิง</label><input id="dep-reference" class="form-input" placeholder="ช่วยป้องกันการส่งยอดซ้ำ" /></div>
        </div>
        <!-- ข้อ 32: ค่าคอมคิดตามกติกาให้อัตโนมัติ (ตั้งได้ที่เมนูตั้งค่า) -->
        <input type="hidden" id="dep-commission-pct" value="0" />
        <div class="form-row dep-money">
          <div class="form-group"><label class="form-label">ค่าคอมตามกติกา</label><div id="dep-commission-rule" class="dep-rule-text">-</div></div>
          <div class="form-group"><label class="form-label">ค่าคอมที่ได้รับ</label><input id="dep-commission-amount" class="form-input" value="0.00" readonly /></div>
        </div>
        <div id="dep-appt-rule" class="dep-rule-text dep-appt-only" style="display:none;"></div>
        <div class="form-group"><label class="form-label" id="dep-appt-label">วันที่นัดหมาย (ถ้ามี)</label><input id="dep-appointment-date" type="date" class="form-input" /></div>
        <div class="form-group"><label class="form-label">หมายเหตุ</label><textarea id="dep-note" class="form-input" rows="2" placeholder="รายละเอียดเพิ่มเติม"></textarea></div>
      </div>
    </div>

    <div class="opd-section dep-money" id="dep-evidence-section">
      <div class="opd-section-head"><h3><i data-lucide="paperclip"></i>หลักฐานการรับเงิน <span class="required">*</span></h3><span class="opd-section-count" id="dep-evidence-count">0</span></div>
      <div class="opd-section-body">
        <div class="photo-upload-area" id="dep-evidence-area" onclick="document.getElementById('dep-evidence-input').click()"><i data-lucide="upload-cloud"></i><p>แนบสลิป ใบเสร็จ หรือภาพแชท<br><span style="font-size:0.75rem;">อย่างน้อย 1 รูป</span></p></div>
        <input id="dep-evidence-input" type="file" multiple accept="image/*" capture="environment" style="display:none;" onchange="depHandleEvidence(event)" />
        <div class="photo-thumbnails" id="dep-evidence-thumbs"></div>
      </div>
    </div>

    <div style="display:flex;gap:10px;justify-content:flex-end;padding-bottom:20px;">
      <button class="btn btn-ghost" onclick="renderDeposits(getPage())"><i data-lucide="rotate-ccw"></i> ล้างฟอร์ม</button>
      <button class="btn btn-primary" id="dep-submit-btn" onclick="depSubmit()"><i data-lucide="send"></i> ส่งยอดมัดจำ</button>
    </div>
  </div>`;

  document.getElementById('dep-program')?.addEventListener('change', function() {
    const option = this.options[this.selectedIndex];
    const price = option?.dataset?.price;
    if (price) document.getElementById('dep-package-price').value = price;
    depUpdateCommission();
  });
  depUpdateCommission();
  lucide.createIcons();
}

// สาขา: เลือกได้ทุกสาขา (แอดมินออนไลน์ปิดยอดให้ทุกสาขา) — ข้อ 15
function depBranchOptions() {
  const names = [...document.querySelectorAll('#branch-select option')].map(o => o.value).filter(Boolean);
  const preset = currentUser.role === 'Frontdesk' ? currentBranch : '';
  return '<option value="">-- เลือกสาขา --</option>' + names.map(n => `<option value="${n}" ${n === preset ? 'selected' : ''}>${n}</option>`).join('');
}
function depProgramOptions() {
  if (!depositProgramsCache.length) return '<option value="">-- เลือกสาขาก่อน --</option>';
  return '<option value="">-- เลือกโปรแกรม --</option>' + depositProgramsCache.map(p => `<option value="${p.code}" data-price="${p.price}">${p.name}</option>`).join('');
}
async function depBranchChanged(branch) {
  const sel = document.getElementById('dep-program');
  if (!sel) return;
  sel.innerHTML = '<option value="">กำลังโหลดโปรแกรม...</option>';
  depositProgramsCache = branch ? await DB.getProgramsSupabase(branch) : [];
  sel.innerHTML = depProgramOptions();
}

// ข้อ 32: ค่าคอมตามกติกา — แอดมินออนไลน์ 3% (Live สด 1%) ของยอดมัดจำตามกติกา / หน้าร้าน 1% ของยอดมัดจำ
let depKind = 'deposit';
function depUpdateCommission() {
  const val = id => document.getElementById(id)?.value;
  const surgery = !!document.getElementById('dep-surgery')?.checked;
  const r = chatDepositCommission({ role: currentUser.role, channel: val('dep-channel'), price: Number(val('dep-package-price') || 0),
    amount: Number(val('dep-amount') || 0), surgery, crm: isCrmCloser() });
  const pctEl = document.getElementById('dep-commission-pct'); if (pctEl) pctEl.value = r.pct;
  const out = document.getElementById('dep-commission-amount'); if (out) out.value = r.amt.toFixed(2);
  const txt = document.getElementById('dep-commission-rule');
  // (คุณออม 14/11) CRM ปิดคอร์สทางโทรศัพท์: ได้ 2 รอบ ด้วย % เดียวกัน
  if (txt && r.closer === 'CRM') txt.textContent = `ปิดโดย CRM ${r.pct}% ของยอดมัดจำ ${formatCurrency(r.base)} บาท + อีก ${r.pct}% ของยอดที่ลูกค้าจ่ายส่วนที่เหลือตอนมาใช้บริการ`;
  else if (txt) txt.textContent = r.closer === 'แอดมิน'
    ? `ปิดโดยแอดมิน ${r.pct}% ของ ${formatCurrency(r.base)} บาท` + (r.tier != null ? ` (มัดจำตามกติกา ${formatCurrency(r.tier)} บาท${surgery ? ' · ศัลยกรรม' : ''})` : ' (ใส่ราคาเต็มเพื่อคิดตามกติกา)')
    : `ปิดโดยหน้าร้าน ${r.pct}% ของยอดมัดจำ + ${appSettings.chat_commission.store_rest_pct}% ของยอดที่จ่ายตอนลูกค้ามา`;
  const appt = document.getElementById('dep-appt-rule');
  const apptPct = isCrmCloser() ? crmCommissionPct() : currentUser.role === 'OnlineSales' ? appSettings.chat_commission.admin_appt_pct : appSettings.chat_commission.store_appt_pct;
  if (appt) appt.textContent = `นัดหมายไม่วางมัดจำ: ได้ค่าคอม ${apptPct}% ของยอดที่ลูกค้าจ่ายตอนมาใช้บริการ (ระบบจับคู่ให้เมื่อมีบิล OPD ของลูกค้าคนนี้)`;
}

function depSetKind(kind) {
  depKind = kind === 'appt' ? 'appt' : 'deposit';
  const form = document.getElementById('deposit-preview-form') || document.querySelector('.opd-form');
  form?.classList.toggle('dep-appt-mode', depKind === 'appt');
  const appt = document.getElementById('dep-appt-rule'); if (appt) appt.style.display = depKind === 'appt' ? '' : 'none';
  const lbl = document.getElementById('dep-appt-label');
  if (lbl) lbl.innerHTML = depKind === 'appt' ? 'วันที่นัดหมาย <span class="required">*</span>' : 'วันที่นัดหมาย (ถ้ามี)';
  const btn = document.getElementById('dep-submit-btn');
  if (btn) btn.innerHTML = depKind === 'appt' ? '<i data-lucide="calendar-plus"></i> บันทึกนัดหมาย' : '<i data-lucide="send"></i> ส่งยอดมัดจำ';
  depUpdateCommission();
  lucide.createIcons();
}

// ---------- แชร์เข้ากลุ่ม LINE หลังบันทึก (คุณออม 17/12) ----------
// กรอกที่นี่ครั้งเดียว แล้วกดแชร์ข้อความสรุปให้หน้าร้าน/กลุ่มเห็น · ไม่ใส่เบอร์โทรและบัญชีรับเงินในข้อความ · ไม่ส่งค่าคอมเข้า ERP
function depShareVars(kind, programName) {
  const val = id => (document.getElementById(id)?.value || '').trim();
  const money = v => Number(v) > 0 ? Number(v).toLocaleString('th-TH', { maximumFractionDigits: 2 }) + ' บาท' : '';
  const day = v => v ? stockShareDate(v) : '';
  const deposit = kind === 'deposit';
  const pct = Number(val('dep-commission-pct') || 0);
  return {
    หัวข้อ: deposit ? 'สรุปมัดจำทางแชท' : 'สรุปนัดหมายไม่วางมัดจำ',
    วันที่: day(deposit ? val('dep-date') : todayISO()), สาขา: val('dep-branch'), ลูกค้า: val('dep-customer'),
    โปรแกรม: programName || '', ราคาเต็ม: money(val('dep-package-price')), ยอดมัดจำ: deposit ? money(val('dep-amount')) : '',
    ช่องทาง: val('dep-channel'), วันนัด: day(val('dep-appointment-date')),
    ค่าคอม: deposit && pct > 0 ? `${money(val('dep-commission-amount'))} (${pct}%)` : '',
    ชื่อ: stockShareName(), หมายเหตุ: val('dep-note')
  };
}
// ข้อความ/กล่องแชร์มีปัญหา ต้องไม่กระทบการบันทึก (กันน้องกดส่งซ้ำ)
function depShareText(kind, programName) {
  try { return notifyFill(notifyTemplate('share_deposit'), depShareVars(kind, programName)); } catch (e) { console.warn('depShare', e); return ''; }
}
function depShareOffer(text, hint) {
  try { if (text) textShareOffer(text, hint); } catch (e) { console.warn('depShare', e); }
}

async function depSubmitAppointment() {
  const val = id => (document.getElementById(id)?.value || '').trim();
  const branchName = val('dep-branch'), customerName = val('dep-customer'), channel = val('dep-channel'), date = val('dep-appointment-date');
  if (!branchName || !customerName || !channel || !date) { Toast.show('กรุณากรอก สาขา ชื่อลูกค้า ช่องทาง และวันที่นัดหมาย', 'error'); return; }
  const program = depositProgramsCache.find(p => p.code === val('dep-program'));
  const btn = document.getElementById('dep-submit-btn');
  btn.disabled = true;
  try {
    const shareText = depShareText('appt', program?.name);
    await DB.createChatAppointmentSupabase({ branch_name: branchName, customer_name: customerName, customer_phone: val('dep-phone'), hn: val('dep-hn'),
      channel, program_name: program?.name || '', package_price: Number(val('dep-package-price') || 0), appointment_date: date,
      is_surgery: !!document.getElementById('dep-surgery')?.checked, note: val('dep-note') });
    Toast.show('บันทึกนัดหมายแล้ว ✓ เมื่อลูกค้ามาใช้บริการ ระบบจะจับคู่และคิดค่าคอมให้', 'success', 5000);
    renderDeposits(getPage());
    depShareOffer(shareText, 'แชร์สรุปนัดหมายนี้เข้ากลุ่ม LINE');
  } catch (e) {
    Toast.show('บันทึกไม่สำเร็จ: ' + (/Could not find the function|PGRST202/.test(e.message || '') ? 'ยังไม่ได้ติดตั้งฐานข้อมูลรอบ 5 (SQL ไฟล์ 21)' : (e.hint || e.message || e)), 'error', 6000);
  } finally { btn.disabled = false; }
}

async function depHandleEvidence(event) {
  for (const file of Array.from(event.target.files || [])) {
    const data = await fileToBase64(file);
    depositEvidence.push({ id: 'dep_' + Date.now() + Math.random(), name: file.name, data });
  }
  depRenderEvidence();
  event.target.value = '';
}

function depRenderEvidence() {
  const wrap = document.getElementById('dep-evidence-thumbs');
  const area = document.getElementById('dep-evidence-area');
  if (area) area.className = 'photo-upload-area' + (depositEvidence.length ? ' has-files' : '');
  if (document.getElementById('dep-evidence-count')) document.getElementById('dep-evidence-count').textContent = depositEvidence.length;
  if (!wrap) return;
  wrap.innerHTML = depositEvidence.map(p => `<div class="photo-thumb-wrap"><img src="${p.data}" class="photo-thumb" style="width:80px;height:80px;object-fit:cover;border-radius:var(--radius-md);border:2px solid var(--gray-200);" /><button class="photo-thumb-del" onclick="depRemoveEvidence('${p.id}')">×</button></div>`).join('');
}

function depRemoveEvidence(id) {
  depositEvidence = depositEvidence.filter(p => p.id !== id);
  depRenderEvidence();
}

async function depSubmit() {
  if (depEditState) return depSubmitEdit();   // (คุณออม 14/11) ขอแก้ไขมัดจำเดิม
  if (depKind === 'appt') return depSubmitAppointment();
  const customerName = document.getElementById('dep-customer')?.value.trim();
  const programCode = document.getElementById('dep-program')?.value;
  const channel = document.getElementById('dep-channel')?.value;
  const amount = Number(document.getElementById('dep-amount')?.value || 0);
  const paymentMethod = document.getElementById('dep-payment-method')?.value;
  const branchName = document.getElementById('dep-branch')?.value;
  if (!branchName) { Toast.show('กรุณาเลือกสาขาที่ลูกค้าจะมาใช้บริการ', 'error'); document.getElementById('dep-branch')?.focus(); return; }
  if (!customerName || !programCode || !channel || amount <= 0 || !paymentMethod) { Toast.show('กรุณากรอกข้อมูลที่มีเครื่องหมาย * ให้ครบ', 'error'); return; }
  if (!depositEvidence.length) { Toast.show('กรุณาแนบหลักฐานการรับเงินอย่างน้อย 1 รูป', 'error'); return; }

  const btn = document.getElementById('dep-submit-btn');
  btn.disabled = true; btn.classList.add('loading');
  try {
    const program = depositProgramsCache.find(p => p.code === programCode);
    const shareText = depShareText('deposit', program?.name);   // เก็บก่อนล้างฟอร์ม
    await DB.createDepositSupabase({
      deposit_date: document.getElementById('dep-date').value,
      branch_name: branchName,
      customer_name: customerName,
      customer_phone: document.getElementById('dep-phone').value.trim(),
      hn: document.getElementById('dep-hn').value.trim(),
      channel,
      program_code: programCode,
      program_name: program?.name || '',
      package_price: Number(document.getElementById('dep-package-price').value || 0),
      deposit_amount: amount,
      payment_method: paymentMethod,
      payment_reference: document.getElementById('dep-reference').value.trim(),
      commission_pct: Number(document.getElementById('dep-commission-pct').value || 0),
      appointment_date: document.getElementById('dep-appointment-date').value || null,
      is_surgery: !!document.getElementById('dep-surgery')?.checked,
      note: document.getElementById('dep-note').value.trim(),
      created_by: currentUser.id,
      images: depositEvidence.map(p => ({ name: p.name, data: p.data }))
    });
    Toast.show('ส่งยอดมัดจำแล้ว ✓ รอบัญชียืนยันเงินเข้า', 'success', 4000);
    renderDeposits(getPage());
    depShareOffer(shareText, 'แชร์สรุปยอดนี้เข้ากลุ่ม LINE');
  } catch (e) {
    console.error(e);
    Toast.show('บันทึกไม่สำเร็จ: ' + (e.message || e), 'error', 5000);
  } finally {
    btn.disabled = false; btn.classList.remove('loading');
  }
}
// ---------- ขอแก้ไขมัดจำ (คุณออม 14/11) — SQL ไฟล์ 36 ----------
// ผลงานของฉัน → ⋯ → "ขอแก้ไข" (หรือหน้าเทียบกับ ERP → "ฉันส่งผิดเอง") → เปิดฟอร์มมัดจำเดิมพร้อมข้อมูล
// กดส่ง = แก้ไขมีผลทันที (ค่าคอมคิดใหม่ตามกติกา) แล้วรอผู้ตรวจอนุมัติ · ไม่อนุมัติ = ระบบคืนข้อมูลเดิมให้
let depEditState = null;
const depEditEsc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function depEditOpen(id, reasonPrefill) {
  if (typeof rowMenuClose === 'function') rowMenuClose();
  let d;
  try { d = await DB.getMyDepositSupabase(id); }
  catch (e) { Toast.show('เปิดมัดจำไม่สำเร็จ: ' + ((e && e.hint) || e.message || e), 'error', 5000); return; }
  if (!d) { Toast.show('ไม่พบมัดจำนี้', 'error'); return; }
  if (d.linked_bill_id) { Toast.show('มัดจำนี้เชื่อมกับบิล OPD แล้ว — แจ้งผู้ตรวจ/บัญชีให้แก้', 'warning', 6000); return; }
  if (d.commission_status === 'ยกเลิก' || /^คืน/.test(d.payment_status || '')) { Toast.show('มัดจำนี้ยกเลิก/คืนเงินแล้ว แก้ไขไม่ได้', 'warning', 5000); return; }
  depEditState = { id, d, reason: reasonPrefill || '', fresh: true };
  // ไม่ให้แบบร่างเดิมมาเติมทับฟอร์มแก้ไข
  if (typeof Drafts !== 'undefined' && Drafts) { Drafts.pending = null; if (Drafts.current && Drafts.current.kind === 'deposit') Drafts.current = null; }
  navigate('deposit');
}
// รอให้ฟอร์ม (รวมส่วนที่หน้าจัดรูปแบบเติมทีหลัง) พร้อม แล้วเติมข้อมูลเดิม
async function depEditApply() {
  const st = depEditState; if (!st) return;
  const d = st.d;
  const ready = () => document.getElementById('deposit-preview-form') && document.getElementById('dep-customer');
  for (let i = 0; i < 60 && !ready(); i++) await new Promise(r => setTimeout(r, 100));
  if (!ready() || depEditState !== st) return;
  const set = (id, v) => { const e = document.getElementById(id); if (e && v !== undefined && v !== null) e.value = v; };
  // หัวฟอร์ม: บอกว่ากำลังแก้มัดจำเดิม · ซ่อนตัวเลือกนัดหมาย/ปุ่มร่าง
  const form = document.getElementById('deposit-preview-form');
  form.querySelector('.dep-kind-switch')?.setAttribute('hidden', '');
  form.querySelector('[data-draft-card]')?.remove();
  document.querySelector('[onclick="depSaveDraft()"]')?.remove();
  const banner = document.createElement('div');
  banner.className = 'alert-box alert-warning dep-edit-banner'; banner.style.marginBottom = '16px';
  banner.innerHTML = `<i data-lucide="pencil"></i><span><b>กำลังขอแก้ไขมัดจำ ${depEditEsc(d.deposit_no || '')}</b> — แก้แล้วกด "ส่งคำขอแก้ไข" ข้อมูลใหม่มีผลทันที แล้วรอผู้ตรวจอนุมัติ (ถ้าไม่อนุมัติ ระบบคืนข้อมูลเดิมให้) · รูปหลักฐานเดิมยังอยู่ แนบเพิ่มได้ถ้าต้องการ</span>`;
  form.prepend(banner);
  const btn = document.getElementById('dep-submit-btn');
  if (btn) btn.innerHTML = '<i data-lucide="send"></i> ส่งคำขอแก้ไข';
  const resetBtn = btn?.parentElement?.querySelector('.btn-ghost');
  if (resetBtn) { resetBtn.innerHTML = '<i data-lucide="x"></i> ยกเลิกการแก้ไข'; resetBtn.setAttribute('onclick', 'depEditCancel()'); }
  document.querySelector('#dep-evidence-section .opd-section-head h3 .required')?.remove();
  // เติมข้อมูลเดิม
  set('dep-date', String(d.deposit_date || '').slice(0, 10));
  const br = document.getElementById('dep-branch');
  if (br && d.branch_name) {
    if (![...br.options].some(o => o.value === d.branch_name)) br.insertAdjacentHTML('beforeend', `<option value="${depEditEsc(d.branch_name)}">${depEditEsc(d.branch_name)}</option>`);
    br.value = d.branch_name;
    await depBranchChanged(d.branch_name);
  }
  set('dep-customer', d.customer_name); set('dep-phone', d.customer_phone || ''); set('dep-hn', d.hn || '');
  set('dep-account-name', d.channel_account_name || '');
  const ch = document.getElementById('dep-channel');
  if (ch && d.channel) { if (![...ch.options].some(o => o.value === d.channel)) ch.insertAdjacentHTML('beforeend', `<option>${depEditEsc(d.channel)}</option>`); ch.value = d.channel; }
  const prog = document.getElementById('dep-program');
  if (prog && d.program_name) {
    let o = [...prog.options].find(x => x.text.trim() === String(d.program_name).trim());
    if (!o) { prog.insertAdjacentHTML('beforeend', `<option value="__old__">${depEditEsc(d.program_name)}</option>`); o = prog.options[prog.options.length - 1]; }
    prog.value = o.value;
    if (typeof SelectSearch !== 'undefined' && SelectSearch.scan) SelectSearch.scan();
  }
  const sg = document.getElementById('dep-surgery'); if (sg) sg.checked = !!d.is_surgery;
  set('dep-package-price', d.package_price || ''); set('dep-amount', d.deposit_amount || '');
  set('dep-appointment-date', d.appointment_date ? String(d.appointment_date).slice(0, 10) : '');
  set('dep-note', d.note || '');
  // บัญชีรับโอน: รอรายการบัญชีโหลดเสร็จ · บัญชีเดิมที่ปิดใช้แล้วก็ยังเลือกได้
  const pm = document.getElementById('dep-payment-method');
  for (let i = 0; i < 50 && pm && /กำลังโหลด/.test((pm.options[0] && pm.options[0].text) || ''); i++) await new Promise(r => setTimeout(r, 100));
  if (pm && d.payment_method) {
    if (![...pm.options].some(o => o.value === d.payment_method)) pm.insertAdjacentHTML('beforeend', `<option value="${depEditEsc(d.payment_method)}">${depEditEsc(d.payment_method)}</option>`);
    pm.value = d.payment_method;
  }
  depUpdateCommission();
  lucide.createIcons();
  if (typeof window !== 'undefined' && window.scrollTo) window.scrollTo(0, 0);
}
function depEditCancel() { depEditState = null; navigate('history'); }
// ส่งคำขอแก้ไข: ขอเหตุผลก่อน (บังคับ)
function depSubmitEdit() {
  const val = id => (document.getElementById(id)?.value || '').trim();
  if (!val('dep-branch')) { Toast.show('กรุณาเลือกสาขาที่ลูกค้าจะมาใช้บริการ', 'error'); return; }
  if (!val('dep-customer') || !val('dep-program') || !val('dep-channel') || Number(val('dep-amount') || 0) <= 0 || !val('dep-payment-method')) {
    Toast.show('กรุณากรอกข้อมูลที่มีเครื่องหมาย * ให้ครบ', 'error'); return;
  }
  openModal(`<div class="modal" style="max-width:520px;"><div class="modal-header"><h3 class="modal-title"><i data-lucide="pencil"></i>เหตุผลที่ขอแก้ไขมัดจำ</h3>
    <button class="modal-close btn btn-ghost btn-icon btn-sm" onclick="closeModalDirect()"><i data-lucide="x"></i></button></div>
    <div class="modal-body"><p style="margin:0 0 8px;font-size:.85rem;color:var(--gray-600);">ข้อมูลใหม่มีผลทันที แล้วรอผู้ตรวจอนุมัติ — ถ้าไม่อนุมัติ ระบบคืนข้อมูลเดิมให้</p>
    <textarea id="dep-edit-reason" class="form-input" rows="3" placeholder="เช่น ใส่ยอดมัดจำผิด / เลือกสาขาผิด">${depEditEsc((depEditState && depEditState.reason) || '')}</textarea></div>
    <div class="modal-footer"><button class="btn btn-ghost" onclick="closeModalDirect()">กลับไปแก้ต่อ</button>
    <button class="btn btn-primary" id="dep-edit-send" onclick="depDoSubmitEdit()"><i data-lucide="send"></i> ส่งคำขอแก้ไข</button></div></div>`);
  lucide.createIcons();
  setTimeout(() => document.getElementById('dep-edit-reason')?.focus(), 50);
}
// ข้อผิดพลาดจากฐานข้อมูล → ภาษาง่าย ๆ
function depEditErrorText(e) {
  const m = String((e && (e.message || e.code)) || e || '');
  if (/Could not find the function|PGRST202/.test(m)) return 'ยังไม่ได้ติดตั้งฐานข้อมูลรอบนี้ (SQL ไฟล์ 36)';
  return (e && e.hint) || m || 'ไม่ทราบสาเหตุ';
}
// แปลงฟอร์มเป็นข้อมูลที่ส่งให้ฐานข้อมูล (แยกไว้ให้ทดสอบได้)
function depEditPayload(fallbackProgram) {
  const val = id => (document.getElementById(id)?.value || '').trim();
  const progSel = document.getElementById('dep-program');
  const progName = progSel && progSel.selectedIndex >= 0 && progSel.options[progSel.selectedIndex] ? progSel.options[progSel.selectedIndex].text.trim() : '';
  return {
    deposit_date: val('dep-date'), branch_name: val('dep-branch'), customer_name: val('dep-customer'), customer_phone: val('dep-phone'),
    hn: val('dep-hn'), channel: val('dep-channel'), program_name: progName || fallbackProgram || '',
    package_price: Number(val('dep-package-price') || 0), deposit_amount: Number(val('dep-amount') || 0),
    payment_method: val('dep-payment-method'), appointment_date: val('dep-appointment-date') || null,
    is_surgery: !!document.getElementById('dep-surgery')?.checked, note: val('dep-note')
  };
}
async function depDoSubmitEdit() {
  const st = depEditState; if (!st) return;
  const reason = (document.getElementById('dep-edit-reason')?.value || '').trim();
  if (!reason) { Toast.show('กรุณาระบุเหตุผลที่แก้ไข', 'error'); document.getElementById('dep-edit-reason')?.focus(); return; }
  const payload = depEditPayload(st.d.program_name);
  const btn = document.getElementById('dep-edit-send'); if (btn) btn.disabled = true;
  try {
    let images = depositEvidence.map(p => ({ name: p.name, data: p.data }));
    if (images.length && typeof Photos !== 'undefined' && Photos.store) images = await Photos.store('deposit', payload.branch_name, images);
    await DB.submitDepositEditSupabase(st.id, { ...payload, images }, reason);
    closeModalDirect();
    depEditState = null;
    Toast.show('ส่งคำขอแก้ไขแล้ว ✓ ข้อมูลใหม่มีผลแล้ว รอผู้ตรวจอนุมัติ', 'success', 5000);
    navigate('history');
  } catch (e) {
    console.error(e);
    Toast.show('ส่งคำขอแก้ไขไม่สำเร็จ: ' + depEditErrorText(e), 'error', 6000);
    if (btn) btn.disabled = false;
  }
}
