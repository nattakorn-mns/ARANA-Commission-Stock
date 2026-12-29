/**
 * ARANA CLINIC — Mock Database (localStorage)
 * db.js — Seed data from real APSX exports + employee list
 */

// ค่าคอม = ยอด × % / 100 ตัดเศษทิ้งที่ทศนิยม 2 ตำแหน่ง ไม่ปัดขึ้น (ออม 27/12/2569: 1,999 × 1.5% = 29.985 ต้องได้ 29.98)
// กติกาเดียวกับ trunc(numeric, 2) ในฐานข้อมูล (00564) · คิดเป็นจำนวนเต็มเพื่อไม่ให้เศษทศนิยมของเครื่องทำให้เพี้ยน
function roundCommission(base, pct) {
  const baseSatang = Math.round(Number(base || 0) * 100);
  const pctUnits = Math.round(Number(pct || 0) * 10000);
  const num = baseSatang * pctUnits, den = 1000000;
  const sign = num < 0 ? -1 : 1, abs = Math.abs(num);
  const q = Math.floor(abs / den);
  return sign * q / 100;
}

// Parse a user-typed quantity keeping fractions (0.5 ยูนิต/ซีซี are real usage). Returns null when invalid.
function parseQty(val) {
  const n = Number(String(val ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
}

// Login is remembered on this device for 24 hours, across tabs (the server session also lasts 24h).
const AppSession = {
  KEY: 'arana_session',
  TTL_MS: 24 * 60 * 60 * 1000,
  get() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(this.KEY) || 'null'); } catch { s = null; }
    if (!s) {
      // A tab logged in before this change kept the session in sessionStorage: move it over.
      try {
        const old = sessionStorage.getItem(this.KEY);
        if (old) { s = JSON.parse(old); this.set(s); sessionStorage.removeItem(this.KEY); }
      } catch (e) { /* storage blocked */ }
    }
    if (!s) return null;
    if (s.expires && s.expires < Date.now()) { this.remove(); return null; }
    return s;
  },
  set(s) {
    try { localStorage.setItem(this.KEY, JSON.stringify({ ...s, expires: s.expires || Date.now() + this.TTL_MS })); } catch (e) { /* storage blocked */ }
  },
  remove() {
    try { localStorage.removeItem(this.KEY); sessionStorage.removeItem(this.KEY); } catch (e) { /* storage blocked */ }
  }
};

const DB = {

  // ── Helpers ──────────────────────────────────────────────
  _get(key) { try { return JSON.parse(localStorage.getItem('arana_' + key) || 'null'); } catch { return null; } },
  _set(key, val) { localStorage.setItem('arana_' + key, JSON.stringify(val)); },
  _genId() { return Date.now().toString(36) + Math.random().toString(36).slice(2,7); },

  _sessionToken() {
    return (AppSession.get() || {}).token || null;
  },

  async _appRpc(action, payload = {}) {
    const token = this._sessionToken();
    if (!token) throw new Error('SESSION_REQUIRED');
    const { data, error } = await sb.rpc('arana_app_rpc', {
      p_session_token: token,
      p_action: action,
      p_payload: payload
    });
    if (error) {
      if (/SESSION_(INVALID|EXPIRED|REQUIRED)/.test(error.message || '')) {
        AppSession.remove();
      }
      throw error;
    }
    return data;
  },

  // ── Init ─────────────────────────────────────────────────
  init() {
    if (!this._get('initialized')) {
      this._seedAll();
      this._set('initialized', true);
    }
  },

  reset() {
    const keys = Object.keys(localStorage).filter(k => k.startsWith('arana_'));
    keys.forEach(k => localStorage.removeItem(k));
    this.init();
  },

  _seedAll() {
    this._set('users', SEED_USERS);
    this._set('products', SEED_PRODUCTS);
    this._set('programs', SEED_PROGRAMS);
    this._set('bills', SEED_BILLS);
    this._set('bill_services', SEED_BILL_SERVICES);
    this._set('bill_sales', SEED_BILL_SALES);
    this._set('bill_supplies', SEED_BILL_SUPPLIES);
    this._set('bill_images', SEED_BILL_IMAGES);
    this._set('stock_logs', SEED_STOCK_LOGS);
    this._set('weekly_counts', []);
    this._set('audit_logs', SEED_AUDIT_LOGS);
    this._set('edit_requests', SEED_EDIT_REQUESTS);
    this._set('apsx_imports', []);
    this._set('hn_counter', 1);
  },

  // ── HN Generator ─────────────────────────────────────────
  nextHN() {
    const n = (this._get('hn_counter') || 1);
    this._set('hn_counter', n + 1);
    return 'HN-' + String(n).padStart(4, '0');
  },

  // ── USERS ─────────────────────────────────────────────────
  getUsers() { return this._get('users') || []; },
  getUserById(id) { return this.getUsers().find(u => u.id === id); },
  getUserByUsername(username) { return this.getUsers().find(u => u.username === username); },
  authenticate(username, password) {
    const user = this.getUserByUsername(username);
    if (user && user.password === password) return user;
    return null;
  },

  // ── LOGIN ผ่านฐานข้อมูลกลาง (Supabase) ─────────────────────
  // ใช้แทน authenticate() แบบเดิม — ตรวจรหัสผ่านฝั่งเซิร์ฟเวอร์ ปลอดภัยกว่า
  async authenticateSupabase(username, password) {
    const { data, error } = await sb.rpc('create_app_session', {
      p_username: username,
      p_password: password
    });
    if (error) {
      console.error('Login error:', error);
      return null;
    }
    if (!data || !data.session_token) return null;
    return {
      id: data.id,
      username: data.username,
      name: data.name,
      nickname: data.nickname,
      role: data.role,
      branch: data.branch_name,
      position: data.position,
      sessionToken: data.session_token
    };
  },

  async logoutSupabase() {
    try { await this._appRpc('logout'); }
    catch (error) { console.warn('Logout session error:', error); }
  },

  // ── จัดการพนักงานผ่านฐานข้อมูลกลาง (Supabase) ───────────────
  async getUsersSupabase() {
    try { var data = await this._appRpc('admin_list_users'); }
    catch (error) { console.error('getUsersSupabase error:', error); return []; }
    return (data || []).map(row => ({
      id: row.id,
      username: row.username,
      name: row.name,
      nickname: row.nickname,
      role: row.role,
      branch: row.branch_name,
      position: row.position,
      isActive: row.is_active
    }));
  },

  async createUserSupabase({ username, password, name, nickname, role, branch, position }) {
    try { return await this._appRpc('admin_create_user', {
      p_username: username,
      p_password: password,
      p_name: name,
      p_nickname: nickname,
      p_role: role,
      p_branch_name: branch,
      p_position: position || null
    }); } catch (error) {
      if (error.message && error.message.includes('USERNAME_EXISTS')) {
        throw new Error('USERNAME_EXISTS');
      }
      throw error;
    }
    return data;
  },

  async setUserActiveSupabase(userId, isActive) {
    await this._appRpc('admin_set_user_active', { p_user_id: userId, p_active: isActive });
  },

  // ── ตำแหน่งและสิทธิ์เมนู (ฟังก์ชันแยก ไม่ผ่าน arana_app_rpc) ──────
  async _positionRpc(fnName, payload = {}) {
    const token = this._sessionToken();
    if (!token) throw new Error('SESSION_REQUIRED');
    const { data, error } = await sb.rpc(fnName, { p_session_token: token, ...payload });
    if (error) {
      if (/SESSION_(INVALID|EXPIRED|REQUIRED)/.test(error.message || '')) {
        AppSession.remove();
      }
      throw error;
    }
    return data;
  },

  async getMenuPermissionsForMeSupabase() {
    try { return await this._positionRpc('get_menu_permissions_for_me'); }
    catch (error) { console.error('getMenuPermissionsForMeSupabase error:', error); return []; }
  },

  async adminListPositionsSupabase() {
    try { return await this._positionRpc('admin_list_positions'); }
    catch (error) { console.error('adminListPositionsSupabase error:', error); return []; }
  },

  async adminCreatePositionSupabase(name, description) {
    return await this._positionRpc('admin_create_position', { p_name: name, p_description: description || null });
  },

  async adminListMenuPermissionsSupabase(positionName) {
    try { return await this._positionRpc('admin_list_menu_permissions', { p_position_name: positionName }); }
    catch (error) { console.error('adminListMenuPermissionsSupabase error:', error); return []; }
  },

  async adminSetMenuPermissionSupabase(positionName, pageKey, canView, canEdit, pageLabel) {
    await this._positionRpc('admin_set_menu_permission', {
      p_position_name: positionName, p_page_key: pageKey,
      p_can_view: canView, p_can_edit: canEdit, p_page_label: pageLabel || null
    });
  },

  async adminSetUserPositionSupabase(userId, positionName) {
    await this._positionRpc('admin_set_user_position', { p_user_id: userId, p_position_name: positionName });
  },

  async listStockLogsErpSyncSupabase(status) {
    try { return await this._positionRpc('list_stock_logs_erp_sync', { p_status: status || null }); }
    catch (error) { console.error('listStockLogsErpSyncSupabase error:', error); return []; }
  },

  // ── รับของตาม PO / ของใช้อื่นๆ / นำส่ง ERP / เทียบเบิก (SQL ไฟล์ 12) ──────
  async listOpenPosForReceivingSupabase(branch) {
    return (await this._positionRpc('list_open_pos_for_receiving', { p_branch_name: branch })) || [];
  },
  async listReceiveOtherItemsSupabase(pendingOnly) {
    return (await this._positionRpc('list_receive_other_items', { p_pending_only: pendingOnly !== false })) || [];
  },
  async decideReceiveOtherItemSupabase(id, decision, note) {
    return this._requireAffected(await this._positionRpc('decide_receive_other_item', { p_id: id, p_decision: decision, p_note: note || null }));
  },
  // มัดจำที่ยังไม่ได้เชื่อม OPD ของลูกค้า (SQL ไฟล์ 15) — ก่อนติดตั้ง SQL ใช้การค้นแบบเดิม (เฉพาะยืนยันแล้ว สาขาตัวเอง)
  async listCustomerDepositsSupabase({ query, hn, name, branch }) {
    try {
      return (await this._positionRpc('list_customer_deposits', { p_query: query || null, p_hn: hn || null, p_name: name || null })) || [];
    } catch (error) {
      const q = query || hn || name;
      return q ? (await this.searchConfirmedDepositsSupabase(q, branch)).map(d => ({ ...d, payment_status: 'ยืนยันแล้ว', branch_name: branch })) : [];
    }
  },
  // ตรวจมัดจำออนไลน์ของ Beauty Consult (00530)
  async onlineDepositCheckSupabase(hn, date) {
    return await this._positionRpc('opd_online_deposit_check', { p_hn: hn, p_date: date || null });
  },
  async depositCheckNoteSupabase(billId, kind, note) {
    return await this._positionRpc('opd_deposit_check_note', { p_bill_id: billId, p_kind: kind, p_note: note });
  },
  // ตรวจ Walk-in กับมัดจำออนไลน์/นัดใน ERP (00537)
  async walkinCheckSupabase(hn, name, date, branch) {
    return await this._positionRpc('opd_walkin_check', { p_hn: hn, p_name: name || null, p_date: date || null, p_branch: branch || null });
  },
  // ใบมัดจำที่ยังไม่ใช้ + นัดแอดมินของวันนั้น ของลูกค้าคนนี้ ให้กดเลือกในรายการขาย (00556)
  async depositPickSupabase(hn, name, date, branch) {
    return await this._positionRpc('opd_deposit_pick', { p_hn: hn, p_name: name || null, p_date: date || null, p_branch: branch || null });
  },
  async pickMismatchNoteSupabase(billId, note) {
    return await this._positionRpc('opd_pick_mismatch_note', { p_bill_id: billId, p_note: note });
  },
  async lookupErpCustomerSupabase(hn) {
    return await this._positionRpc('lookup_erp_customer', { p_hn: hn });
  },
  async dispenseCompareSupabase(from, to, branch) {
    return (await this._positionRpc('dispense_compare', { p_from: from, p_to: to, p_branch: branch || null })) || [];
  },
  // Sends one approved document to ERP (op 'send') or cancels it there after a revert (op 'reverse').
  // The ERP keys live only in the Edge Function; the database checks this session's role.
  // op 'revert' (คุณออม 14/11, SQL ไฟล์ 30): ถอยการอนุมัติใบที่ส่ง ERP แล้ว — ERP ยกเลิกก่อน สำเร็จแล้วค่อยคืนของ (note = เหตุผล)
  async erpPushSupabase(requestId, op, note) {
    const token = this._sessionToken();
    if (!token) throw new Error('SESSION_REQUIRED');
    const r = await fetch(`${SUPABASE_URL}/functions/v1/cs-erp-pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ action: 'push', session_token: token, request_id: requestId, op: op || 'send', note: note || '' })
    });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) { const err = new Error(j.error || `ส่งไม่สำเร็จ (${r.status})`); err.stage = j.stage || ''; throw err; }
    return j;
  },
  // ผู้ตรวจยกเลิกเอกสารใน ERP ด้วยมือแล้ว → ปิด "ต้องยกเลิกที่ ERP" (คุณออม 14/11, SQL ไฟล์ 30)
  async markErpCancelledByHandSupabase(requestId) {
    return this._requireAffected(await this._positionRpc('mark_erp_cancelled_by_hand', { p_request_id: requestId }));
  },

  // ── เทียบกับ ERP (คุณออม 14/11, SQL ไฟล์ 33) ──
  // ยังไม่รันไฟล์ 33 → คืน null (หน้าเว็บขึ้น "ยังไม่เปิดใช้" แทน error)
  _isMissingRpc(error) {
    return !!error && (error.code === 'PGRST202' || error.code === '42883' || /Could not find the function|does not exist/i.test(error.message || ''));
  },
  async erpCompareDataSupabase(from, to, staffId) {
    try { return await this._positionRpc('erp_compare_data', { p_from: from, p_to: to, p_staff: staffId || null }); }
    catch (error) { if (this._isMissingRpc(error)) return null; throw error; }
  },
  // (คุณออม 20/12) แถวจากชีตที่ตัวรับอัตโนมัติรับเข้าไม่ได้ — เฉพาะผู้ตรวจ · ยังไม่ลง SQL → คืน null
  async sheetIngestProblemsSupabase() {
    try { return await this._positionRpc('sheet_ingest_problems', {}); }
    catch (error) { if (this._isMissingRpc(error)) return null; throw error; }
  },
  async dailyHandfeeCompareSupabase(from, to) {
    try { return await this._positionRpc('daily_handfee_compare', { p_from: from, p_to: to }); }
    catch (error) { if (this._isMissingRpc(error)) return null; throw error; }
  },
  async erpCompareMeWrongSupabase(payload) {
    return await this._positionRpc('erp_compare_report_me_wrong', { p_payload: payload });
  },
  // แก้ยอดค่ามือ/ค่าคอมของตัวเองที่แถวเดิม (00510) → { state, erp_amount, cs_amount }
  async fixMyFeeSupabase(payload) { return await this._positionRpc('fix_my_fee', { p_payload: payload }); },
  async myFeeFixesSupabase(from, to) { return (await this._positionRpc('my_fee_fixes', { p_from: from, p_to: to })) || []; },
  async opdUseDaySupabase(date, share, grp) { return await this._positionRpc('opd_use_day', { p_date: date || null, p_share: !!share, ...(grp ? { p_grp: grp } : {}) }); },
  async erpCompareAckSupabase(reportId, note, undo) {
    return await this._positionRpc('erp_compare_ack', { p_report_id: reportId, p_note: note || null, p_undo: !!undo });
  },
  // "ERP ผิด แจ้งหน้าร้านแก้" / ยกเลิกเรื่อง — ผ่าน Edge Function erp-pull (คีย์ ERP อยู่ที่นั่นเท่านั้น)
  async _erpCompareCall(body) {
    const token = this._sessionToken();
    if (!token) throw new Error('SESSION_REQUIRED');
    const r = await fetch(`${SUPABASE_URL}/functions/v1/cs-erp-pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
      body: JSON.stringify({ ...body, session_token: token })
    });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(j.error || `ส่งไม่สำเร็จ (${r.status})`);
    return j;
  },
  async erpCompareReportSupabase(payload) { return await this._erpCompareCall({ action: 'compare_report', payload }); },
  // ยกเลิกเรื่อง: เรื่องที่ยังไม่ถึง ERP ยกเลิกในระบบนี้ได้เลย · ถึง ERP แล้วให้ Edge Function ยกเลิกที่ ERP ก่อน
  async erpCompareCancelSupabase(reportId) {
    const res = await this._positionRpc('erp_compare_report_cancel', { p_report_id: reportId });
    if (res && res.needs_erp) return await this._erpCompareCall({ action: 'compare_cancel', report_id: reportId });
    return res;
  },
  // ── สำเนาเข้ากูเกิ้ลชีตเดิม (คุณออม 14/11, SQL ไฟล์ 34) — ผู้ดูแลระบบเท่านั้น ──
  // ลิงก์/รหัสลับของ Apps Script อยู่ใน Secrets ของ Edge Function sheet-mirror เท่านั้น หน้าเว็บไม่เคยเห็น
  // ยังไม่รันไฟล์ 34 → คืน null (หน้าตั้งค่าขึ้น "ยังไม่ติดตั้ง")
  async sheetMirrorStatusSupabase() {
    try { return await this._positionRpc('admin_sheet_mirror_status'); }
    catch (error) { if (this._isMissingRpc(error)) return null; throw error; }
  },
  async sheetMirrorSaveSupabase(enabled, branchLabels) {
    return await this._positionRpc('admin_sheet_mirror_save', { p_enabled: !!enabled, p_branch_labels: branchLabels || null });
  },
  async sheetMirrorRetrySupabase(id) { return await this._positionRpc('admin_sheet_mirror_retry', { p_id: id || null }); },
  async sheetMirrorTestSupabase() { return await this._positionRpc('admin_sheet_mirror_test'); },
  // ยอดคงเหลือติดลบหลังอนุมัติ/ถอย (คุณออม 14/11, SQL ไฟล์ 30) — ไม่ห้าม แต่บอกผู้ตรวจ · คืน '' ถ้าไม่มี
  negativeStockText(res) {
    const list = (res && Array.isArray(res.negative)) ? res.negative : [];
    if (!list.length) return '';
    const fmt = n => String(Math.round(Number(n) * 1000) / 1000);
    return 'ยอดคงเหลือติดลบ: ' + list.map(x => `${x.product_name || x.product_code}${x.branch ? ' (' + x.branch + ')' : ''} ${fmt(x.qty_on_hand)}${x.unit ? ' ' + x.unit : ''}`).join(', ');
  },

  // สร้างข้อมูลที่จะส่งให้ ERP ตามสเปคที่ยืนยันแล้ว (2026-09-20)
  // ไม่รวม source_system เพราะ ERP รู้เองจาก URL ปลายทาง
  buildErpSyncPayload(row, approvedByName) {
    const payload = {
      source_ref_id: row.id,
      move_type: row.move_type,
      move_date: row.log_date,
      from_branch_name: row.branch_name,
      product_code: row.product_code,
      qty: row.qty,
      note: row.note || '',
      // The accountant who approved and when (from the server), not whoever presses "send".
      approved_by_name: row.approved_by_name || approvedByName || currentUser?.name || '',
      approved_at: row.approved_at || new Date().toISOString(),
      photo_urls: []
    };
    if (row.move_type === 'TRANSFER') payload.to_branch_name = row.to_branch_name;
    if (row.move_type === 'OUT') payload.source_department = row.source || '';
    return payload;
  },

  // TODO: ยังใช้ส่งจริงไม่ได้ — รอ URL ปลายทางจริง + ต้องย้ายการเซ็นลายเซ็น
  // ไปทำฝั่งเซิร์ฟเวอร์ก่อน (ห้ามฝังคีย์ลับไว้ในโค้ดเบราว์เซอร์เด็ดขาด
  // เพราะเปิด Developer Tools ดูได้) — ตอนนี้แค่เตรียมโครงไว้
  async syncStockLogToErpSupabase(row) {
    const payload = this.buildErpSyncPayload(row);
    try {
      await this._positionRpc('set_stock_log_erp_sync_result', {
        p_log_id: row.id, p_status: 'ส่งไม่สำเร็จ',
        p_error: 'ยังไม่ได้เชื่อมช่องทางรับข้อมูลจริงจาก ERP (รอ URL และคีย์ลับ)'
      });
    } catch (error) {
      console.error('syncStockLogToErpSupabase error:', error);
    }
    return { ok: false, payload, reason: 'NOT_CONFIGURED_YET' };
  },

  // ── แจ้งเตือน Telegram/LINE (SQL ไฟล์ 05 รอบ 12/10) ──────────────
  async adminNotifyChannelsSupabase() { return (await this._positionRpc('admin_notify_channels')) || []; },
  async adminNotifySetChannelSupabase(key, targetId, isActive) {
    await this._positionRpc('admin_notify_set_channel', { p_key: key, p_target_id: targetId || null, p_is_active: !!isActive });
  },
  async adminNotifyQueueSupabase(limit) { return (await this._positionRpc('admin_notify_queue', { p_limit: limit || 100 })) || []; },
  async adminNotifyTestSupabase(key) { return await this._positionRpc('admin_notify_test', { p_key: key }); },
  async adminNotifyBuildSupabase(kind, date) { return Number(await this._positionRpc('admin_notify_build', { p_kind: kind, p_date: date || null })) || 0; },
  // สมุดรายชื่อห้อง + เลือกห้องต่อเรื่อง + รูปแบบข้อความ (SQL ไฟล์ 23)
  async adminNotifyRoomsSupabase() { return (await this._positionRpc('admin_notify_rooms')) || []; },
  async adminNotifySaveRoomSupabase(room) { return await this._positionRpc('admin_notify_save_room', { p_room: room }); },
  async adminNotifyDeleteRoomSupabase(id) { await this._positionRpc('admin_notify_delete_room', { p_id: id }); },
  async adminNotifySetTopicSupabase(key, roomIds, isActive) {
    await this._positionRpc('admin_notify_set_topic', { p_key: key, p_room_ids: roomIds || [], p_is_active: !!isActive });
  },
  async adminNotifyTestRoomSupabase(id) { return await this._positionRpc('admin_notify_test_room', { p_room_id: id }); },
  async adminNotifyTemplateDefaultsSupabase() { return (await this._positionRpc('admin_notify_template_defaults')) || {}; },

  // ดึงข้อมูลจาก ERP (SQL ไฟล์ 09)
  async adminErpSyncStatusSupabase() { return await this._positionRpc('admin_erp_sync_status'); },
  async adminErpSyncNowSupabase() { return await this._positionRpc('admin_erp_sync_now'); },
  // ยืนยันยอดส่งสรุปรายวัน (SQL ไฟล์ 27)
  async confirmDailySummarySupabase(date) { return (await this._positionRpc('confirm_daily_summary', { p_date: date || null })) || []; },
  // (คุณออม 19/12) ค่ามือรวมรายวันจากชีตของตัวเอง — ใช้แสดงในผลงานของฉันระหว่างที่ยังส่งค่ามือทางชีต
  async myLegacyHandfeeSupabase() { try { return (await this._positionRpc('my_legacy_handfee')) || []; } catch (e) { console.error('myLegacyHandfeeSupabase error:', e); return []; } },
  // (คุณออม 26/12) ใบสรุปแบบเดิม — รายการของตัวเอง 1 วัน (00531)
  async oldSheetSupabase(date) { return await this._positionRpc('opd_old_sheet', { p_date: date || null }); },
  async myDailyConfirmSupabase(date) { return (await this._positionRpc('my_daily_confirm', { p_date: date || null })) || []; },
  // ใบของฉัน / ยกเลิกเอง / ติดตามการแชร์ (SQL ไฟล์ 26)
  async listMyStockRequestsSupabase(kind, days) { return (await this._positionRpc('list_my_stock_requests', { p_kind: kind, p_days: days || 7 })) || []; },
  async cancelMyStockRequestSupabase(id, reason) { return await this._positionRpc('cancel_my_stock_request', { p_request_id: id, p_reason: reason }); },
  async markStockSharedSupabase(id, kind, method) { await this._positionRpc('mark_stock_shared', { p_request_id: id, p_kind: kind, p_method: method }); },
  async getMyDepositSupabase(id) { return await this._positionRpc('get_my_deposit', { p_id: id }); },
  async cancelMyDepositSupabase(id, reason) { await this._positionRpc('cancel_my_deposit', { p_id: id, p_reason: reason }); },
  async listShareReportSupabase(from, to, branch) { return (await this._positionRpc('list_share_report', { p_from: from, p_to: to, p_branch: branch || null })) || []; },
  // บันทึกร่าง (SQL ไฟล์ 25)
  async listMyDraftsSupabase() { return (await this._positionRpc('list_my_drafts')) || []; },
  async saveStaffDraftSupabase(p) { return await this._positionRpc('save_staff_draft', p); },
  async getStaffDraftSupabase(id) { return await this._positionRpc('get_staff_draft', { p_id: id }); },
  async deleteStaffDraftSupabase(id) { await this._positionRpc('delete_staff_draft', { p_id: id }); },
  async listOpenDraftsSupabase() { return (await this._positionRpc('list_open_drafts')) || []; },
  // ตั้งยอดสต๊อกตาม ERP ใหม่ รายสาขา (SQL ไฟล์ 24)
  async adminStockResyncPreviewSupabase(branch) { return await this._positionRpc('admin_stock_resync_preview', { p_branch_name: branch }); },
  async adminStockResyncApplySupabase(branch, snapshot) { return Number(await this._positionRpc('admin_stock_resync_apply', { p_branch_name: branch, p_snapshot: snapshot })) || 0; },

  async setStockLogErpSyncResultSupabase(logId, status, ref, error) {
    await this._positionRpc('set_stock_log_erp_sync_result', { p_log_id: logId, p_status: status, p_ref: ref || null, p_error: error || null });
  },

  async adminListUsersWithPositionSupabase() {
    try { return await this._positionRpc('admin_list_users_with_position'); }
    catch (error) { console.error('adminListUsersWithPositionSupabase error:', error); return []; }
  },

  async changeOwnPasswordSupabase(username, oldPassword, newPassword) {
    const data = await this._appRpc('change_own_password', {
      p_old_password: oldPassword,
      p_new_password: newPassword
    });
    return data === true;
  },

  // ── สต็อก ผ่านฐานข้อมูลกลาง (Supabase) ─────────────────────
  async getProductsSupabase() {
    try { var data = await this._appRpc('get_active_products'); }
    catch (error) { console.error('getProductsSupabase error:', error); return []; }
    return data || [];
  },

  async getBranchStockSupabase(branchName) {
    try { var data = await this._appRpc('get_branch_stock', { p_branch_name: branchName }); }
    catch (error) { console.error('getBranchStockSupabase error:', error); return []; }
    return data || [];
  },

  async saveStockLogSupabase({ branch, toBranch, productCode, direction, type, qty, note, createdBy, source, requestId }) {
    const data = await this._appRpc('save_stock_log', {
      p_branch_name: branch,
      p_to_branch_name: toBranch || null,
      p_product_code: productCode,
      p_direction: direction,
      p_move_type: type,
      p_qty: qty,
      p_note: note,
      p_source: source || null, p_request_id: requestId || null
    });
    return data; // log id
  },

  async saveStockLogImageSupabase(logId, base64Data) {
    // Evidence is required for audit: let the caller see a failed upload instead of reporting success.
    await this._appRpc('save_stock_log_image', { p_log_id: logId, p_data: base64Data });
  },

  // The old gateway answers UNKNOWN_ACTION until the 26/09 stock SQL has been run.
  _isMissingAction(error) { return /UNKNOWN_ACTION/.test((error && error.message) || ''); },

  stockErrorText(error) {
    const msg = (error && (error.message || error.hint)) || String(error || '');
    const map = {
      EVIDENCE_REQUIRED: 'กรุณาแนบรูปอย่างน้อย 1 รูป', FUTURE_DATE: 'วันที่ต้องไม่เกินวันนี้',
      INVALID_QTY: 'จำนวนต้องมากกว่า 0', UNKNOWN_PRODUCT: 'มีรหัสสินค้าที่ไม่พบในระบบ',
      INVALID_TO_BRANCH: 'กรุณาเลือกสาขาปลายทางให้ถูกต้อง', FORBIDDEN_BRANCH: 'บันทึกได้เฉพาะสาขาของตัวเอง',
      NOTE_REQUIRED: 'กรุณาระบุเหตุผล', LATE_REASON_REQUIRED: 'บันทึกย้อนหลัง กรุณาใส่สาเหตุ', OPD_REVERT_NOT_SUPPORTED: 'รายการเบิกจาก OPD ยังถอยการอนุมัติจากหน้านี้ไม่ได้',
      LEGACY_TRANSFER_NEEDS_MANUAL_FIX: 'รายการโอนสาขารุ่นเก่า ต้องปรับสต็อกด้วยมือ',
      REQUEST_ID_CONFLICT: 'เลขใบเบิกซ้ำ กรุณากดบันทึกใหม่อีกครั้ง', NOTHING_CHANGED: 'ไม่พบรายการที่ต้องทำ (อาจมีคนทำไปแล้ว) กรุณารีเฟรชหน้า',
      EDIT_REQUEST_REQUIRED: 'ส่วนที่อนุมัติแล้วต้องขอแก้ไขและรอแอดมิน/บัญชีอนุมัติก่อน', NOT_YOUR_BILL: 'แก้ไขได้เฉพาะรายการที่ตัวเองบันทึก',
      REQUEST_ALREADY_OPEN: 'มีคำขอแก้ไขบิลนี้ค้างอยู่แล้ว', EDIT_WITHOUT_REQUEST: 'บิลนี้ยังไม่อนุมัติ กดแก้ไขได้เลยไม่ต้องขอ',
      EMPTY_BILL: 'กรุณาเพิ่มอย่างน้อย 1 รายการ (ค่ามือหรือรายการขาย)', UNKNOWN_PROGRAM: 'มีโปรแกรมที่ไม่พบหรือปิดใช้แล้ว',
      INVALID_DATE: 'วันที่ไม่ถูกต้อง (ต้องไม่เกินวันนี้)', EXPIRED_ON_RECEIPT: 'วันหมดอายุต้องไม่ก่อนวันที่รับของ', HN_AND_CUSTOMER_REQUIRED: 'กรุณากรอก HN และชื่อลูกค้า',
      PO_REQUIRED: 'กรุณาเลือกใบสั่งซื้อ (PO)', PO_NOT_OPEN: 'PO นี้ไม่อยู่ในรายการค้างรับแล้ว (อาจรับครบหรือปิดไปแล้ว) กรุณารีเฟรชหน้า',
      QTY_MUST_BE_WHOLE: 'จำนวนรับเข้าต้องเป็นจำนวนเต็ม', NOT_IN_PO: 'มีสินค้าที่ไม่อยู่ในใบสั่งซื้อนี้',
      EXPIRY_REQUIRED: 'สินค้านี้ต้องกรอกวันหมดอายุ', INVALID_OTHER_ITEM: 'ของใช้อื่นๆ ต้องมีชื่อและจำนวนมากกว่า 0',
      INVALID_LINES: 'ต้องมีอย่างน้อย 1 รายการที่จำนวนมากกว่า 0',
      TRANSFER_ALREADY_RECEIVED: 'สาขาปลายทางรับของแล้ว ถอยไม่ได้ — ให้ทำใบโอนกลับแทน',
      // (คุณออม 14/11, SQL ไฟล์ 30)
      ERP_REVERSE_FIRST: 'ใบนี้ส่งเข้า ERP แล้ว ต้องให้ ERP ยกเลิกก่อน — กด "ถอยการอนุมัติ" ในห้องตรวจ',
      MANUAL_ERP_CANCEL_REQUIRED: 'ใบนี้คีย์มือใน ERP — ยกเลิกเอกสารใน ERP ด้วยมือก่อน แล้วติ๊กยืนยัน',
      CANNOT_REPLACE: 'ใบเดิมถูกผู้ตรวจตรวจไปแล้ว หรือถูกยกเลิกแล้ว — แก้แทนไม่ได้ กรุณารีเฟรชหน้าแล้วดูสถานะใบเดิม',
      INVALID_REPLACE: 'ข้อมูลใบที่จะแก้ไม่ถูกต้อง กรุณาเปิดใบเดิมมาแก้ใหม่'
    };
    const code = Object.keys(map).find(k => msg.includes(k));
    return code ? map[code] : msg;
  },

  // One request = all lines + photos in one database transaction (all saved or none).
  // replaceRequest (คุณออม 14/11, SQL ไฟล์ 30) = แก้ใบเดิมที่ยังไม่ตรวจ: ยกเลิกใบเดิม + บันทึกใบนี้ ในครั้งเดียวที่ฐานข้อมูล
  async saveStockRequestSupabase({ requestId, branch, toBranch, moveType, source, date, lines, images, poNo, supplier, others, replaceRequest, photoHashes }) {
    const payload = {
      p_request_id: requestId, p_branch_name: branch, p_to_branch_name: toBranch || null,
      p_move_type: moveType, p_source: source || null, p_log_date: date,
      p_po_no: poNo || null, p_supplier_name: supplier || null,
      p_lines: lines, p_images: images, p_others: others || []
    };
    // ลายนิ้วมือรูป (เรียงตามรูป) ไว้เทียบรูปซ้ำ — SQL ไฟล์ 31; ก่อนรันไฟล์ 31 ฐานข้อมูลไม่สนใจช่องนี้ (คุณออม 14/11)
    if (Array.isArray(photoHashes) && photoHashes.some(Boolean)) payload.p_photo_hashes = photoHashes.map(h => h || null);
    if (replaceRequest) {
      try {
        return await this._positionRpc('replace_my_stock_request', { p_old_request_id: replaceRequest, p_payload: payload });
      } catch (error) {
        if (!/replace_my_stock_request|Could not find the function|PGRST202/i.test((error && (error.message || error.code)) || '')) throw error;
      }
      // ยังไม่ได้รัน SQL ไฟล์ 30: ทำแบบเดิม (บันทึกใบใหม่ แล้วยกเลิกใบเดิม)
      const res = await this._appRpc('save_stock_request', payload);
      try { await this.cancelMyStockRequestSupabase(replaceRequest, 'แก้ไขแล้วส่งใหม่'); }
      catch (e) { if (typeof Toast !== 'undefined') Toast.show('ส่งใบใหม่แล้ว แต่ยกเลิกใบเดิมไม่สำเร็จ — กรุณากดยกเลิกใบเดิมเอง', 'warning', 8000); }
      return res;
    }
    try {
      return await this._appRpc('save_stock_request', payload);
    } catch (error) {
      if (!this._isMissingAction(error)) throw error;
    }
    // Fallback until the SQL is installed: old per-line save (not all-or-nothing, date set by the server).
    const ids = [];
    for (const l of lines) {
      ids.push(await this.saveStockLogSupabase({ branch, toBranch, productCode: l.product_code,
        direction: moveType === 'IN' ? 'IN' : 'OUT', type: moveType, qty: l.qty, note: l.note, source, requestId }));
    }
    for (const img of images) await this.saveStockLogImageSupabase(ids[0], img);
    return { request_id: requestId, log_ids: ids, line_count: ids.length, duplicate: false, legacy: true };
  },

  _requireAffected(result) {
    // New server functions report how many rows changed; the old ones return true.
    if (result && typeof result === 'object' && Number(result.affected) === 0) throw new Error('NOTHING_CHANGED');
    return result;
  },

  // ── แก้ไขบิล OPD / คำขอแก้ไข (ต้องรัน SQL ไฟล์ 04) ─────────────
  async editOpdBillSupabase(billId, payload) {
    return await this._appRpc('edit_opd_bill', { p_bill_id: billId, p_payload: payload });
  },

  async requestBillEditSupabase(billId, reason) {
    return await this._appRpc('request_bill_edit', { p_bill_id: billId, p_reason: reason });
  },

  async listBillEditRequestsSupabase(status) {
    return (await this._appRpc('list_bill_edit_requests', { p_status: status || null })) || [];
  },

  // (คุณออม 26/12) หน้าเว็บนี้ไม่มีปุ่มอนุมัติคำขอแก้บิลแล้ว — อนุมัติที่ ERP เมนู "ตรวจค่าคอม/ค่ามือ" แท็บ "รอยืนยัน" (public.cs_request_decide)
  async decideBillEditRequestSupabase(requestId, approve, note) {
    return this._requireAffected(await this._appRpc('decide_bill_edit_request', { p_request_id: requestId, p_approve: !!approve, p_note: note || null }));
  },

  async revertOpdStockRequestSupabase(billId, note) {
    return this._requireAffected(await this._appRpc('revert_opd_stock_request', { p_bill_id: billId, p_note: note }));
  },

  // manualErpCancelled (คุณออม 14/11): ใบคีย์มือใน ERP — ผู้ตรวจยืนยันว่ายกเลิกเอกสารใน ERP ด้วยมือแล้ว
  async revertStockRequestSupabase(requestId, note, manualErpCancelled) {
    return this._requireAffected(await this._appRpc('revert_stock_request', { p_request_id: requestId, p_note: note, p_manual_erp_cancelled: !!manualErpCancelled }));
  },

  // Weekly count lives in the central database. Returns null while the SQL is not installed yet.
  async getWeeklyCountSupabase(branchName, weekStart) {
    try { return await this._appRpc('get_weekly_count', { p_branch_name: branchName, p_week_start: weekStart }); }
    catch (error) { if (this._isMissingAction(error)) return null; throw error; }
  },

  async saveWeeklyCountSupabase(branchName, weekStart, items) {
    try { return await this._appRpc('save_weekly_count', { p_branch_name: branchName, p_week_start: weekStart, p_items: items }); }
    catch (error) { if (this._isMissingAction(error)) return null; throw error; }
  },

  // ── OPD ผ่านฐานข้อมูลกลาง (Supabase) ────────────────────────
  // โปรแกรมของสาขา (SQL ไฟล์ 16: ดึงจาก ERP แยกสาขา) — ก่อนติดตั้งใช้รายการเดิมทั้งหมด
  async getProgramsSupabase(branch) {
    // แสดงเฉพาะ "คอร์ส" (คุณออม 18/10) — "บริการ" ของ ERP ส่วนใหญ่ซ้ำกับคอร์ส เก็บไว้ในฐานข้อมูลแต่ไม่ให้เลือก
    if (branch) { try { return ((await this._positionRpc('list_programs_for_branch', { p_branch_name: branch })) || []).filter(p => p.kind !== 'S'); } catch (e) { /* ใช้รายการเดิม */ } }
    try { var data = await this._appRpc('get_active_programs'); }
    catch (error) { console.error('getProgramsSupabase error:', error); return []; }
    return data || [];
  },

  async createOpdBillSupabase(payload) {
    const data = await this._appRpc('create_opd_bill', { p_payload: payload });
    return data; // bill id
  },

  async searchOpenOpdBillsSupabase(query, branchName) {
    try { var data = await this._appRpc('search_open_opd_bills', { p_query: query, p_branch_name: branchName }); }
    catch (error) { console.error('searchOpenOpdBillsSupabase error:', error); return []; }
    return (data || []).map(r => ({ id: r.id, hn: r.hn, customerName: r.customer_name, date: r.bill_date, branch: r.branch_name }));
  },

  async appendOpdBillSupabase(billId, payload) {
    const data = await this._appRpc('append_opd_bill', { p_bill_id: billId, p_payload: payload });
    return data;
  },

  // ── มัดจำ/ปิดการขายออนไลน์ ──────────────────────────────
  // มัดจำบันทึกให้สาขาไหนก็ได้ (SQL ไฟล์ 18) — ก่อนติดตั้ง ใช้แบบเดิม (สาขาตัวเอง)
  async createDepositSupabase(payload) {
    try { return await this.createDepositAnyBranchSupabase(payload); }
    catch (error) {
      if (!(error && (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || '')))) throw error;
    }
    return await this._appRpc('create_deposit', { p_payload: payload });
  },

  async getPendingDepositsSupabase() {
    try { var data = await this._appRpc('get_pending_deposits'); }
    catch (error) { console.error('getPendingDepositsSupabase error:', error); return []; }
    return data || [];
  },

  async getDepositDetailSupabase(depositId) {
    const data = await this._appRpc('get_deposit_detail', { p_deposit_id: depositId });
    return data;
  },

  async auditDepositSupabase(depositId, status, auditBy, note) {
    await this._appRpc('audit_deposit', { p_deposit_id: depositId, p_status: status, p_note: note || null });
  },

  async searchConfirmedDepositsSupabase(query, branchName) {
    try { var data = await this._appRpc('search_confirmed_deposits', { p_query: query, p_branch_name: branchName }); }
    catch (error) { console.error('searchConfirmedDepositsSupabase error:', error); return []; }
    return data || [];
  },

  // ── Audit ผ่านฐานข้อมูลกลาง (Supabase) ──────────────────────
  async getPendingBillsSupabase() {
    try { var data = await this._appRpc('get_pending_bills'); }
    catch (error) { console.error('getPendingBillsSupabase error:', error); return []; }
    return (data || []).map(r => ({
      id: r.id, hn: r.hn, customerName: r.customer_name, date: r.bill_date,
      branch: r.branch_name, createdByName: r.created_by_name, status: r.status
    }));
  },

  async getBillDetailSupabase(billId) {
    try { var data = await this._appRpc('get_bill_detail', { p_bill_id: billId }); }
    catch (error) { console.error('getBillDetailSupabase error:', error); return null; }
    return data;
  },

  // ตารางคัดกรองค่าคอมของผู้ตรวจ (คุณออม 14/11, SQL ไฟล์ 32): ทุกบิลที่รอตรวจ + ทุกช่องที่พนักงานกรอก ในครั้งเดียว
  // ยังไม่รันไฟล์ 32 → ใช้รายการบิลรอตรวจเดิม แล้วดึงรายละเอียดทีละบิล (ช้ากว่า และไม่มีช่อง "ช่องทาง")
  async getPendingCommissionLinesSupabase() {
    try {
      return { bills: (await this._positionRpc('list_pending_commission_lines')) || [], full: true };
    } catch (error) {
      if (!(error && (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || '')))) throw error;
    }
    const heads = await this.getPendingBillsSupabase();
    const bills = [];
    for (let i = 0; i < heads.length; i += 6) {
      const part = heads.slice(i, i + 6);
      const details = await Promise.all(part.map(h => this.getBillDetailSupabase(h.id)));
      part.forEach((h, n) => {
        const d = details[n] || {};
        bills.push({ id: h.id, hn: h.hn, customer_name: h.customerName, bill_date: h.date, branch_name: h.branch,
          created_by_name: h.createdByName, created_by_label: h.createdByName, status: h.status, customer_source: null,
          image_count: (d.images || []).length,
          services: (d.services || []).map(s => ({ ...s, created_by_label: s.created_by_name })),
          sales: (d.sales || []).map(s => ({ ...s, sale_type: String(s.sale_type || '').toLowerCase(), created_by_label: s.created_by_name })) });
      });
    }
    return { bills, full: false };
  },

  async auditBillSupabase(billId, status, auditBy, note) {
    await this._appRpc('audit_bill', { p_bill_id: billId, p_status: status, p_note: note || null });
  },

  async getPendingOpdStockRequestsSupabase() {
    try { var data = await this._appRpc('get_pending_opd_stock_requests'); }
    catch (error) { console.error('getPendingOpdStockRequestsSupabase error:', error); return []; }
    return (data || []).map(r => ({
      billId: r.bill_id, date: r.bill_date, branch: r.branch_name, hn: r.hn,
      customerName: r.customer_name, programSummary: r.program_summary,
      supplyCount: Number(r.supply_count || 0), createdByName: r.created_by_name,
      auditStatus: r.audit_status
    }));
  },

  async auditOpdStockRequestSupabase(billId, status, auditBy, note) {
    return this._requireAffected(await this._appRpc('audit_opd_stock_request', {
      p_bill_id: billId, p_status: status, p_note: note || null
    }));
  },

  async getPendingStockLogsSupabase() {
    try { var data = await this._appRpc('get_pending_stock_logs'); }
    catch (error) { console.error('getPendingStockLogsSupabase error:', error); return []; }
    return (data || []).map(r => ({
      id: r.id, requestId: r.request_id || r.id, createdAt: r.created_at, date: r.log_date, branch: r.branch_name, toBranch: r.to_branch_name, type: r.move_type,
      productCode: r.product_code, productName: r.product_name, qty: r.qty, unit: r.unit,
      createdByName: r.created_by_name, auditStatus: r.audit_status, note: r.note, source: r.source,
      poNo: r.po_no || '', supplierName: r.supplier_name || '', lotNo: r.lot_no || '', expireDate: r.expire_date || '',
      poQtyExpected: r.po_qty_expected == null ? null : Number(r.po_qty_expected)
    }));
  },

  async getPendingStockLogImagesSupabase() {
    try { var data = await this._appRpc('get_pending_stock_log_images'); }
    catch (error) { console.error('getPendingStockLogImagesSupabase error:', error); return []; }
    return (data || []).map(r => ({ logId: r.stock_log_id, fileUrl: r.file_url, uploadedAt: r.uploaded_at }));
  },

  // คืนผลกลับ (มี negative = สินค้าที่ยอดติดลบหลังอนุมัติ — คุณออม 14/11)
  async auditStockRequestSupabase(requestId, status, auditBy, note) {
    return this._requireAffected(await this._appRpc('audit_stock_request', { p_request_id: requestId, p_status: status, p_note: note || null }));
  },

  async auditStockLogSupabase(logId, status, auditBy, note) {
    return this._requireAffected(await this._appRpc('audit_stock_log', { p_log_id: logId, p_status: status, p_note: note || null }));
  },

  // ── Stock Card ผ่านฐานข้อมูลกลาง (Supabase) ─────────────────
  async getStockMovementSupabase(branchName, range = {}) {
    try {
      const rows = await this._appRpc('get_stock_movement_v2', {
        p_branch_name: branchName, p_date_from: range.from || null, p_date_to: range.to || null });
      return (rows || []).map(r => ({
        id: r.id, requestId: r.request_id, date: r.log_date, createdAt: r.created_at, type: r.move_type,
        direction: r.direction, isIncoming: !!r.is_incoming, otherBranch: r.other_branch,
        productCode: r.product_code, productName: r.product_name, unit: r.unit, qty: Number(r.qty),
        auditStatus: r.audit_status, createdByName: r.created_by_name, source: r.source, isOpd: !!r.is_opd,
        appliesToBalance: !!r.applies_to_balance, balanceAfter: r.balance_after == null ? null : Number(r.balance_after)
      }));
    } catch (error) {
      if (!this._isMissingAction(error)) { console.error('getStockMovementSupabase error:', error); return []; }
    }
    try { var data = await this._appRpc('get_stock_movement', { p_branch_name: branchName }); }
    catch (error) { console.error('getStockMovementSupabase error:', error); return []; }
    return (data || []).map(r => ({
      date: r.log_date, type: r.move_type, direction: r.direction,
      productCode: r.product_code, productName: r.product_name, unit: r.unit,
      qty: r.qty, auditStatus: r.audit_status, createdByName: r.created_by_name, source: r.source
    }));
  },

  async getAllBranchBalancesSupabase() {
    try { var data = await this._appRpc('get_all_branch_balances'); }
    catch (error) { console.error('getAllBranchBalancesSupabase error:', error); return []; }
    return data || [];
  },

  // ── สรุปยอดของฉัน ผ่านฐานข้อมูลกลาง (Supabase) ──────────────
  async getMyBillsSupabase() {
    const token = this._sessionToken();
    if (!token) throw new Error('SESSION_REQUIRED');
    const { data, error } = await sb.rpc('arana_my_bills', { p_session_token: token });
    if (error) throw error;
    const camel = (k) => k.replace(/_([a-z])/g, (m, c) => c.toUpperCase());
    const norm = (row) => {
      const out = {};
      Object.keys(row || {}).forEach(k => { out[camel(k)] = row[k]; });
      if (out.saleType && !out.type) out.type = String(out.saleType).toLowerCase();
      if (out.type) out.type = String(out.type).toLowerCase();
      if (out.billId == null && out.bill_id != null) out.billId = out.bill_id;
      // Screens filter on the snake_case flag; keep it after camel-casing so replaced lines stay hidden.
      if (out.isSuperseded != null) out.is_superseded = out.isSuperseded;
      return out;
    };
    const arr = (v) => Array.isArray(v) ? v.map(norm) : [];
    const res = {
      bills: arr(data && data.bills),
      services: arr(data && data.services),
      sales: arr(data && data.sales)
    };
    console.log('[arana_my_bills] raw:', data, 'normalized:', res);
    return res;
  },

  // Deposit receiving accounts. Returns null until the 26/09 SQL file 03 has been run.
  async listDepositAccountsSupabase() {
    try { return await this._positionRpc('list_deposit_accounts'); }
    catch (error) {
      if (error && (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || ''))) return null;
      throw error;
    }
  },

  async saveDepositAccountSupabase(a) {
    return await this._positionRpc('admin_save_deposit_account', {
      p_id: a.id || null, p_bank_name: a.bank_name, p_account_no: a.account_no, p_account_name: a.account_name,
      p_note: a.note || null, p_is_active: a.is_active !== false, p_sort_order: Number(a.sort_order || 0)
    });
  },

  // ── รอบ 2 (SQL ไฟล์ 18): ตั้งค่า / มัดจำข้ามสาขา / ขอแก้ไข / ปิดรอบ / ประวัติการใช้งาน ──
  async getAppSettingsSupabase() {
    try { return (await this._positionRpc('get_app_settings')) || null; }
    catch (error) { console.warn('get_app_settings:', error && error.message); return null; }
  },
  async saveAppSettingSupabase(key, value) {
    return await this._positionRpc('admin_save_app_setting', { p_key: key, p_value: value });
  },
  async createDepositAnyBranchSupabase(payload) {
    return await this._positionRpc('create_deposit_any_branch', { p_payload: payload });
  },
  async submitBillEditSupabase(billId, payload, reason) {
    return await this._positionRpc('submit_bill_edit', { p_bill_id: billId, p_payload: payload, p_reason: reason });
  },
  async myReturnedLinesSupabase() { return await this._positionRpc('my_returned_lines'); },
  async replyReturnedLineSupabase(id, note) { return await this._positionRpc('reply_returned_line', { p_id: id, p_note: note }); },
  async myReturnedSuppliesSupabase() { return await this._positionRpc('my_returned_supplies'); },
  async resendReturnedSuppliesSupabase(billId, payload) {
    return await this._positionRpc('resend_returned_supplies', { p_bill_id: billId, p_payload: { note: payload.note || '', images: payload.images || [] } });
  },
  async listBillEditsSupabase(status) {
    return (await this._positionRpc('list_bill_edits', { p_status: status === undefined ? 'รออนุมัติ' : status })) || [];
  },
  async decideBillEditSupabase(requestId, approve, note) {
    return await this._positionRpc('decide_bill_edit', { p_request_id: requestId, p_approve: !!approve, p_note: note || null });
  },
  async commissionPeriodStatusSupabase() { return await this._positionRpc('commission_period_status'); },
  async closeCommissionPeriodSupabase(periodEnd) {
    return await this._positionRpc('close_commission_period', { p_period_end: periodEnd });
  },
  async adminActivityLogSupabase({ from, to, user, action } = {}) {
    return (await this._positionRpc('admin_activity_log', { p_from: from || null, p_to: to || null, p_user: user || null, p_action: action || null })) || [];
  },

  // ── ค่าคอมปิดจากแชท / นัดหมายไม่วางมัดจำ (SQL ไฟล์ 21) ──
  async createChatAppointmentSupabase(payload) {
    return await this._positionRpc('create_chat_appointment', { p_payload: payload });
  },
  async listChatVisitsSupabase(status, runMatch) {
    return (await this._positionRpc('list_chat_visits', { p_status: status || null, p_run_match: !!runMatch })) || [];
  },
  async decideChatVisitSupabase(kind, id, decision, visitPaid) {
    return this._requireAffected(await this._positionRpc('decide_chat_visit', { p_kind: kind, p_id: id, p_decision: decision,
      p_visit_paid: visitPaid == null || visitPaid === '' ? null : Number(visitPaid) }));
  },
  async listMyChatCommissionsSupabase() {
    try { return (await this._positionRpc('list_my_chat_commissions')) || []; } catch (e) { return []; }
  },

  // ── รูป OPD ของตัวเอง (คุณออม 26/12): ได้เฉพาะรูปที่ตัวเองแนบ ภายในวันที่แนบ + 3 วัน · ระบบจดทุกครั้งที่เรียก ──
  async getMyOpdPhotosSupabase(billId) {
    try { return await this._positionRpc('my_opd_photos', { p_bill_id: billId }); }
    catch (error) { console.error('getMyOpdPhotosSupabase error:', error); return null; }
  },

  // ── คลังรูป (SQL ไฟล์ 20) ──
  async listPhotosSupabase(kind, branch, month) {
    return (await this._positionRpc('list_photos', { p_kind: kind, p_branch_name: branch, p_month: month })) || [];
  },

  // ── โอนข้ามสาขา 2 ขั้น (SQL ไฟล์ 19) ──
  async listIncomingTransfersSupabase(branch) {
    return (await this._positionRpc('list_incoming_transfers', { p_branch_name: branch })) || [];
  },
  // opts = { receiveDate, photoHashes } (คุณออม 14/11, SQL ไฟล์ 31) — ก่อนรันไฟล์ 31 ส่งแบบเดิม
  async receiveTransferSupabase(requestId, lines, images, note, opts) {
    const base = { p_request_id: requestId, p_lines: lines, p_images: images, p_note: note || null };
    const o = opts || {};
    const extra = {};
    if (o.receiveDate) extra.p_receive_date = o.receiveDate;
    if (Array.isArray(o.photoHashes) && o.photoHashes.some(Boolean)) extra.p_photo_hashes = o.photoHashes.map(h => h || null);
    if (Object.keys(extra).length) {
      try { return await this._positionRpc('receive_transfer', { ...base, ...extra }); }
      catch (error) {
        if (!(error && (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || '')))) throw error;
      }
    }
    return await this._positionRpc('receive_transfer', base);
  },
  // ผู้ตรวจ: จำนวนรูป + ป้าย "รูปซ้ำใบก่อน" ของหลายใบ (SQL ไฟล์ 31) — ยังไม่รันไฟล์ 31 → null
  async listSlipPhotoFlagsSupabase(requestIds, kind) {
    try { return await this._positionRpc('list_slip_photo_flags', { p_request_ids: requestIds, p_kind: kind === 'receive' ? 'receive' : 'slip' }); }
    catch (error) {
      if (error && (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || ''))) return null;
      throw error;
    }
  },
  async listTransferReceiptsSupabase(status) {
    return (await this._positionRpc('list_transfer_receipts', { p_status: status === undefined ? 'รอตรวจรับ' : status })) || [];
  },
  async decideTransferReceiptSupabase(requestId, decision, note) {
    return this._requireAffected(await this._positionRpc('decide_transfer_receipt', { p_request_id: requestId, p_decision: decision, p_note: note || null }));
  },
  async listTransfersToFixSupabase(branch) {
    return (await this._positionRpc('list_transfers_to_fix', { p_branch_name: branch })) || [];
  },
  async fixTransferDispatchSupabase(requestId, lines, reason) {
    return await this._positionRpc('fix_transfer_dispatch', { p_request_id: requestId, p_lines: lines, p_reason: reason });
  },

  // Own deposit commissions for "สรุปยอดของฉัน". Empty until the get_my_deposits SQL has been run.
  async getMyDepositsSupabase() {
    try { return (await this._positionRpc('get_my_deposits')) || []; }
    catch (error) { console.error('getMyDepositsSupabase error:', error); return []; }
  },

  addUser(user) {
    const users = this.getUsers();
    user.id = this._genId();
    users.push(user);
    this._set('users', users);
    return user;
  },

  // ── PROGRAMS ──────────────────────────────────────────────
  getPrograms() { return this._get('programs') || []; },
  getProgramByCode(code) { return this.getPrograms().find(p => p.code === code); },

  // ── PRODUCTS ──────────────────────────────────────────────
  getProducts() { return this._get('products') || []; },
  getProductByCode(code) { return this.getProducts().find(p => p.code === code); },
  updateProductStock(code, delta) {
    const products = this.getProducts();
    const p = products.find(x => x.code === code);
    if (p) {
      p.stockQty = (p.stockQty || 0) + delta;
      this._set('products', products);
    }
  },

  // ── BILLS ─────────────────────────────────────────────────
  getBills() { return this._get('bills') || []; },
  getBillById(id) { return this.getBills().find(b => b.id === id); },
  saveBill(bill) {
    const bills = this.getBills();
    if (!bill.id) {
      bill.id = this._genId();
      bill.createdAt = new Date().toISOString();
      bill.status = bill.status || 'รอตรวจสอบ';
      bills.push(bill);
    } else {
      const idx = bills.findIndex(b => b.id === bill.id);
      if (idx >= 0) bills[idx] = bill;
    }
    this._set('bills', bills);
    return bill;
  },
  getBillsByUser(userId) {
    return this.getBills().filter(b =>
      b.createdBy === userId || (b.sharedWith || []).includes(userId)
    );
  },
  getBillsPendingAudit() {
    return this.getBills().filter(b => b.status === 'รอตรวจสอบ');
  },

  // ── BILL SERVICES ────────────────────────────────────────
  getBillServices(billId) { return (this._get('bill_services') || []).filter(s => s.billId === billId); },
  saveBillService(svc) {
    const list = this._get('bill_services') || [];
    if (!svc.id) { svc.id = this._genId(); list.push(svc); }
    else { const i = list.findIndex(x => x.id === svc.id); if (i >= 0) list[i] = svc; }
    this._set('bill_services', list);
    return svc;
  },
  deleteBillService(id, userId) {
    let list = this._get('bill_services') || [];
    const svc = list.find(s => s.id === id);
    if (!svc || svc.createdBy !== userId) return false;
    list = list.filter(s => s.id !== id);
    this._set('bill_services', list);
    return true;
  },

  // ── BILL SALES ───────────────────────────────────────────
  getBillSales(billId) { return (this._get('bill_sales') || []).filter(s => s.billId === billId); },
  saveBillSale(sale) {
    const list = this._get('bill_sales') || [];
    if (!sale.id) { sale.id = this._genId(); list.push(sale); }
    else { const i = list.findIndex(x => x.id === sale.id); if (i >= 0) list[i] = sale; }
    this._set('bill_sales', list);
    return sale;
  },
  deleteBillSale(id, userId) {
    let list = this._get('bill_sales') || [];
    const s = list.find(x => x.id === id);
    if (!s || s.createdBy !== userId) return false;
    list = list.filter(x => x.id !== id);
    this._set('bill_sales', list);
    return true;
  },

  // ── BILL SUPPLIES ────────────────────────────────────────
  getBillSupplies(billId) { return (this._get('bill_supplies') || []).filter(s => s.billId === billId); },
  saveBillSupply(sup) {
    const list = this._get('bill_supplies') || [];
    if (!sup.id) { sup.id = this._genId(); list.push(sup); }
    else { const i = list.findIndex(x => x.id === sup.id); if (i >= 0) list[i] = sup; }
    this._set('bill_supplies', list);
    return sup;
  },
  deleteBillSupply(id, userId) {
    let list = this._get('bill_supplies') || [];
    const s = list.find(x => x.id === id);
    if (!s || s.createdBy !== userId) return false;
    list = list.filter(x => x.id !== id);
    this._set('bill_supplies', list);
    return true;
  },

  // ── BILL IMAGES ──────────────────────────────────────────
  getBillImages(billId) { return (this._get('bill_images') || []).filter(i => i.billId === billId); },
  saveBillImage(img) {
    const list = this._get('bill_images') || [];
    img.id = this._genId();
    list.push(img);
    this._set('bill_images', list);
    return img;
  },
  deleteBillImage(id) {
    let list = this._get('bill_images') || [];
    list = list.filter(i => i.id !== id);
    this._set('bill_images', list);
  },

  // ── STOCK IMAGES ─────────────────────────────────────────
  getStockLogImages(logId) { return (this._get('stock_images') || []).filter(i => i.logId === logId); },
  saveStockLogImage(img) {
    const list = this._get('stock_images') || [];
    img.id = this._genId();
    list.push(img);
    this._set('stock_images', list);
    return img;
  },

  // ── STOCK IMAGES ─────────────────────────────────────────
  getStockLogImages(logId) { return (this._get('stock_images') || []).filter(i => i.logId === logId); },
  saveStockLogImage(img) {
    const list = this._get('stock_images') || [];
    img.id = this._genId();
    list.push(img);
    this._set('stock_images', list);
    return img;
  },

  // ── STOCK LOGS ───────────────────────────────────────────
  getStockLogs(filters = {}) {
    let logs = this._get('stock_logs') || [];
    if (filters.branch) logs = logs.filter(l => l.branch === filters.branch);
    if (filters.productCode) logs = logs.filter(l => l.productCode === filters.productCode);
    if (filters.type) logs = logs.filter(l => l.type === filters.type);
    if (filters.auditStatus) logs = logs.filter(l => l.auditStatus === filters.auditStatus);
    if (filters.dateFrom) logs = logs.filter(l => l.date >= filters.dateFrom);
    if (filters.dateTo) logs = logs.filter(l => l.date <= filters.dateTo);
    return logs.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  },
  saveStockLog(log) {
    const list = this._get('stock_logs') || [];
    if (!log.id) {
      log.id = this._genId();
      log.createdAt = new Date().toISOString();
      log.auditStatus = log.auditStatus || 'รอตรวจสอบ';
      list.push(log);
    } else {
      const i = list.findIndex(x => x.id === log.id);
      if (i >= 0) list[i] = log;
    }
    this._set('stock_logs', list);
    return log;
  },
  getStockBalance(branch) {
    const logs = this.getStockLogs(branch ? { branch } : {});
    const balance = {};
    logs.forEach(log => {
      if (!balance[log.productCode]) balance[log.productCode] = 0;
      if (log.direction === 'IN') balance[log.productCode] += (log.qty || 0);
      else if (log.direction === 'OUT') balance[log.productCode] -= (log.qty || 0);
    });
    return balance;
  },

  // ── WEEKLY COUNT ────────────────────────────────────────
  getWeeklyCounts(weekStart, branch) {
    return (this._get('weekly_counts') || []).filter(w =>
      w.weekStart === weekStart && w.branch === branch
    );
  },
  saveWeeklyCount(count) {
    const list = this._get('weekly_counts') || [];
    const existing = list.findIndex(w =>
      w.weekStart === count.weekStart && w.branch === count.branch && w.productCode === count.productCode
    );
    if (existing >= 0) list[existing] = { ...list[existing], ...count };
    else { count.id = this._genId(); list.push(count); }
    this._set('weekly_counts', list);
    return count;
  },

  // ── AUDIT LOGS ───────────────────────────────────────────
  getAuditLogs(filters = {}) {
    let logs = this._get('audit_logs') || [];
    if (filters.dateFrom) logs = logs.filter(l => l.date >= filters.dateFrom);
    if (filters.dateTo) logs = logs.filter(l => l.date <= filters.dateTo);
    if (filters.auditBy) logs = logs.filter(l => l.auditBy === filters.auditBy);
    return logs.sort((a, b) => b.date.localeCompare(a.date));
  },
  saveAuditLog(log) {
    const list = this._get('audit_logs') || [];
    log.id = this._genId();
    log.date = new Date().toISOString();
    list.push(log);
    this._set('audit_logs', list);
    return log;
  },

  // ── EDIT REQUESTS ────────────────────────────────────────
  getEditRequests() { return this._get('edit_requests') || []; },
  getEditRequestsByUser(userId) { return this.getEditRequests().filter(r => r.requestedBy === userId); },
  saveEditRequest(req) {
    const list = this._get('edit_requests') || [];
    if (!req.id) {
      req.id = this._genId();
      req.requestDate = new Date().toISOString();
      req.status = 'รอการอนุมัติ';
      list.push(req);
    } else {
      const i = list.findIndex(x => x.id === req.id);
      if (i >= 0) list[i] = req;
    }
    this._set('edit_requests', list);
    return req;
  },

  // ── AUDIT ACTIONS ────────────────────────────────────────
  auditBill(billId, action, auditUserId, note = '') {
    const bills = this.getBills();
    const bill = bills.find(b => b.id === billId);
    if (!bill) return false;
    const oldStatus = bill.status;
    bill.status = action === 'approve' ? 'อนุมัติแล้ว' : 'ตีกลับ';
    bill.auditBy = auditUserId;
    bill.auditDate = new Date().toISOString();
    bill.auditNote = note;
    this._set('bills', bills);
    this.saveAuditLog({
      action: action === 'approve' ? 'อนุมัติ OPD' : 'ตีกลับ OPD',
      targetType: 'bill', targetId: billId,
      auditBy: auditUserId, oldStatus, newStatus: bill.status, note
    });
    return true;
  },
  auditStockLog(logId, action, auditUserId, note = '') {
    const logs = this._get('stock_logs') || [];
    const log = logs.find(l => l.id === logId);
    if (!log) return false;
    const oldStatus = log.auditStatus;
    log.auditStatus = action === 'approve' ? 'อนุมัติแล้ว' : 'ตีกลับ';
    log.auditBy = auditUserId;
    log.auditDate = new Date().toISOString();
    log.auditNote = note;
    // Auto-transfer logic
    if (action === 'approve' && log.type === 'TRANSFER') {
      this.saveStockLog({
        date: log.date, branch: log.toBranch, type: 'IN', direction: 'IN',
        productCode: log.productCode, productName: log.productName,
        qty: log.qty, unit: log.unit, note: `รับโอนจากสาขา ${log.branch}`,
        createdBy: log.createdBy, auditStatus: 'อนุมัติแล้ว'
      });
    }
    this._set('stock_logs', logs);
    this.saveAuditLog({
      action: action === 'approve' ? 'อนุมัติสต๊อก' : 'ตีกลับสต๊อก',
      targetType: 'stock_log', targetId: logId,
      auditBy: auditUserId, oldStatus, newStatus: log.auditStatus, note
    });
    return true;
  },
  revertAuditStatus(type, targetId, auditUserId) {
    if (type === 'bill') {
      const bills = this.getBills();
      const bill = bills.find(b => b.id === targetId);
      if (!bill) return false;
      const old = bill.status;
      bill.status = 'รอตรวจสอบ';
      this._set('bills', bills);
      this.saveAuditLog({ action: 'คืนสถานะ OPD', targetType: 'bill', targetId, auditBy: auditUserId, oldStatus: old, newStatus: 'รอตรวจสอบ' });
    } else {
      const logs = this._get('stock_logs') || [];
      const log = logs.find(l => l.id === targetId);
      if (!log) return false;
      const old = log.auditStatus;
      log.auditStatus = 'รอตรวจสอบ';
      this._set('stock_logs', logs);
      this.saveAuditLog({ action: 'คืนสถานะสต๊อก', targetType: 'stock_log', targetId, auditBy: auditUserId, oldStatus: old, newStatus: 'รอตรวจสอบ' });
    }
    return true;
  },

  // ── Reports ───────────────────────────────────────────────
  getReports(userId, role, dateFrom, dateTo) {
    let sales = this._get('bill_sales') || [];
    let services = this._get('bill_services') || [];
    const bills = this.getBills();

    if (role === 'Frontdesk') {
      sales = sales.filter(s => s.createdBy === userId && !s.is_superseded);
      services = services.filter(s => s.createdBy === userId && !s.is_superseded);
    } else {
      sales = sales.filter(s => !s.is_superseded);
      services = services.filter(s => !s.is_superseded);
    }

    const billMap = {};
    bills.forEach(b => { billMap[b.id] = b; });

    const rows = [];
    sales.forEach(s => {
      const bill = billMap[s.billId];
      if (!bill) return;
      if (dateFrom && bill.date < dateFrom) return;
      if (dateTo && bill.date > dateTo) return;
      rows.push({
        date: bill.date,
        branch: bill.branch,
        employeeId: s.createdBy,
        customerName: bill.customerName,
        oldProgram: s.oldProgram || '',
        oldPrice: s.oldPrice || 0,
        saleType: s.type,
        newProgram: s.newProgram,
        amountPaid: s.amountPaid || 0,
        commissionBase: s.commissionBase || 0,
        commissionPct: s.commissionPct || 0,
        commissionAmt: s.commissionAmt || 0,
        category: 'commission'
      });
    });
    services.forEach(sv => {
      const bill = billMap[sv.billId];
      if (!bill) return;
      if (dateFrom && bill.date < dateFrom) return;
      if (dateTo && bill.date > dateTo) return;
      rows.push({
        date: bill.date,
        branch: bill.branch,
        employeeId: sv.createdBy,
        customerName: bill.customerName,
        oldProgram: '', oldPrice: 0, saleType: 'service',
        newProgram: sv.programName,
        amountPaid: sv.price || 0,
        commissionBase: sv.price || 0,
        commissionPct: 0,
        commissionAmt: sv.commission || 0,
        category: 'service'
      });
    });
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  },

  // ── Shortcut helpers for modules ─────────────────────────
  updateBillStatus(billId, status, auditUserId, note = '') {
    const bills = this.getBills();
    const bill = bills.find(b => b.id === billId);
    if (!bill) return false;
    const oldStatus = bill.status;
    bill.status = status;
    bill.auditBy = auditUserId;
    bill.auditDate = new Date().toISOString();
    bill.auditNote = note;
    this._set('bills', bills);
    this.saveAuditLog({ action: status === 'อนุมัติแล้ว' ? 'อนุมัติ' : 'ตีกลับ', targetType: 'bill', targetId: billId, auditBy: auditUserId, oldStatus, newStatus: status, note, createdAt: new Date().toISOString() });
    this._logSystem(auditUserId, `${status === 'อนุมัติแล้ว' ? 'อนุมัติ' : 'ตีกลับ'} OPD`, `บิล ${billId}`);
    return true;
  },

  updateStockLogStatus(logId, status, auditUserId, note = '') {
    const logs = this._get('stock_logs') || [];
    const log = logs.find(l => l.id === logId);
    if (!log) return false;
    const oldStatus = log.auditStatus;
    log.auditStatus = status;
    log.auditBy = auditUserId;
    log.auditDate = new Date().toISOString();
    log.auditNote = note || '';
    if (status === 'อนุมัติแล้ว' && log.type === 'TRANSFER') {
      this.saveStockLog({ date: log.date, branch: log.toBranch, type: 'IN', direction: 'IN', productCode: log.productCode, productName: log.productName, qty: log.qty, unit: log.unit, note: `รับโอนจากสาขา ${log.branch}`, createdBy: log.createdBy, auditStatus: 'อนุมัติแล้ว' });
    }
    this._set('stock_logs', logs);
    this.saveAuditLog({ action: status === 'อนุมัติแล้ว' ? 'อนุมัติ' : 'ตีกลับ', targetType: 'stock_log', targetId: logId, auditBy: auditUserId, oldStatus, newStatus: status, note: note || '', createdAt: new Date().toISOString() });
    return true;
  },

  saveUser(user) {
    const users = this.getUsers();
    if (!user.id) { user.id = this._genId(); user.createdAt = new Date().toISOString(); }
    users.push(user);
    this._set('users', users);
    this._logSystem(user.id, 'เพิ่มผู้ใช้', `${user.name} (${user.role})`);
    return user;
  },

  updateEditRequest(reqId, status, approvedBy, note = '') {
    const list = this._get('edit_requests') || [];
    const req = list.find(r => r.id === reqId);
    if (!req) return false;
    req.status = status;
    req.approvedBy = approvedBy;
    req.approvedAt = new Date().toISOString();
    req.auditNote = note;
    this._set('edit_requests', list);
    return true;
  },

  revertAuditLog(logId) {
    const auditLogs = this._get('audit_logs') || [];
    const al = auditLogs.find(l => l.id === logId);
    if (!al) return false;
    if (al.targetType === 'bill') this.updateBillStatus(al.targetId, 'รอตรวจสอบ', al.auditBy);
    else this.updateStockLogStatus(al.targetId, 'รอตรวจสอบ', al.auditBy);
    return true;
  },

  getSystemLogs() { return this._get('system_logs') || []; },

  _logSystem(userId, action, detail = '') {
    const list = this._get('system_logs') || [];
    list.unshift({ id: this._genId(), userId, branch: '', action, detail, createdAt: new Date().toISOString() });
    if (list.length > 500) list.pop();
    this._set('system_logs', list);
  },
};

// ── SEED DATA ─────────────────────────────────────────────────

const SEED_USERS = [
  { id:'u001', username:'admin', password:'admin', name:'ณัฎฐากร หิรัญวัฒนะ', nickname:'ออม', role:'Admin', branch:'พิษณุโลก', position:'หัวหน้าฝ่ายปฏิบัติการ' },
  { id:'u002', username:'audit1', password:'1234', name:'กุลวรินทร์ กุลทวีพรพัฒน์', nickname:'กุญแจ', role:'Audit', branch:'พิษณุโลก', position:'ผู้อำนวยการ' },
  { id:'u003', username:'audit2', password:'1234', name:'นันติยา จันทร์อยู่', nickname:'วิว', role:'Audit', branch:'พิษณุโลก', position:'บัญชี' },
  { id:'u004', username:'audit3', password:'1234', name:'น้ำฝน กันยาประสิทธิ์', nickname:'ฝน', role:'Audit', branch:'พิษณุโลก', position:'บัญชี' },
  { id:'u005', username:'frontdesk1', password:'1234', name:'ปาวีณา จันตาเรียน', nickname:'มายด์', role:'Frontdesk', branch:'พิษณุโลก', position:'Beauty Consult' },
  { id:'u006', username:'frontdesk2', password:'1234', name:'ทิพาศรี สุขประเสริฐ', nickname:'โบว์', role:'Frontdesk', branch:'พิษณุโลก', position:'ผู้ช่วยแพทย์' },
  { id:'u007', username:'frontdesk3', password:'1234', name:'ชนัญชิดา ศิริมงคล', nickname:'ทราย', role:'Frontdesk', branch:'พิษณุโลก', position:'พนักงานทรีทเม้นท์' },
  { id:'u008', username:'frontdesk4', password:'1234', name:'ปทิตตา ปริฐากุลตรา', nickname:'นอม', role:'Frontdesk', branch:'พิษณุโลก', position:'Beauty Consult' },
  { id:'u009', username:'frontdesk5', password:'1234', name:'อริศรา หงษ์ดำเนิน', nickname:'ซาย', role:'Frontdesk', branch:'กำแพงเพชร', position:'Beauty Consult' },
  { id:'u010', username:'frontdesk6', password:'1234', name:'กนกพร จันทร์โพธิ์', nickname:'ปอล์หวาย', role:'Frontdesk', branch:'กำแพงเพชร', position:'ผู้ช่วยแพทย์' },
  { id:'u011', username:'frontdesk7', password:'1234', name:'ปุญญิสา บุญศรีกุล', nickname:'หญิง', role:'Frontdesk', branch:'แม่สอด', position:'Beauty Consult' },
  { id:'u012', username:'frontdesk8', password:'1234', name:'ภูริชญา รุ่งสุริญา', nickname:'ฮาเดียร์', role:'Frontdesk', branch:'แม่สอด', position:'ผู้ช่วยแพทย์' },
  { id:'u013', username:'fd_maesod', password:'1234', name:'จันบาล วงค์ปางมูล', nickname:'น้อย', role:'Frontdesk', branch:'แม่สอด', position:'พนักงานทรีทเม้นท์' },
  { id:'u014', username:'fd_kamphaeng', password:'1234', name:'ศิริวิมล มณีเขียว', nickname:'ใบเงิน', role:'Frontdesk', branch:'กำแพงเพชร', position:'พนักงานทรีทเม้นท์' },
  { id:'u015', username:'fd_boon', password:'1234', name:'อุ้มบุญ แก้วเขียว', nickname:'กุ๊กไก่', role:'Frontdesk', branch:'พิษณุโลก', position:'พนักงานทรีทเม้นท์' },
  { id:'u016', username:'fd_yoyo', password:'1234', name:'ณิชกานต์ รักษา', nickname:'โยเกิร์ต', role:'Frontdesk', branch:'พิษณุโลก', position:'เลขา' },
  { id:'u017', username:'fd_nim', password:'1234', name:'สุภาภรณ์ จันทร์พันธ์', nickname:'นิ่ม', role:'Frontdesk', branch:'พิษณุโลก', position:'แอดมิน' },
  { id:'u018', username:'fd_beam', password:'1234', name:'ปัณณพร สุทธิศักดิ์', nickname:'บีม', role:'Frontdesk', branch:'พิษณุโลก', position:'กราฟิก' },
  { id:'u019', username:'fd_prae', password:'1234', name:'แพรวัลย์ ปิ่นสากล', nickname:'แพร', role:'Frontdesk', branch:'กำแพงเพชร', position:'พนักงานทรีทเม้นท์' },
  { id:'u020', username:'fd_may', password:'1234', name:'กันยารัตน์ มหาพนารักษ์', nickname:'เมย์', role:'Frontdesk', branch:'พิษณุโลก', position:'พี่เลี้ยง' },
];

const SEED_PROGRAMS = [
  {code:'00002',name:'Drip Glow Aura Booster 1 ครั้ง',price:699,unit:'ครั้ง',category:'Drip'},
  {code:'00003',name:'Drip Glow Aura Booster 5 ครั้ง',price:599.8,unit:'ครั้ง',category:'Drip'},
  {code:'00005',name:'Drip Vitamin C Bright Boost 1 ครั้ง',price:999,unit:'ครั้ง',category:'Drip'},
  {code:'00007',name:'Drip Put 1 ครั้ง',price:399,unit:'ครั้ง',category:'Drip'},
  {code:'00011',name:'Drip Celebrity Aura Glow Skin 1 ครั้ง',price:1599,unit:'ครั้ง',category:'Drip'},
  {code:'00015',name:'Drip Miracle Glass Skin 1 ครั้ง',price:1999,unit:'ครั้ง',category:'Drip'},
  {code:'00018',name:'Drip Premium Glass Skin 1 ครั้ง',price:2999,unit:'ครั้ง',category:'Drip'},
  {code:'00055',name:'P-cell 1 ครั้ง',price:1899,unit:'ครั้ง',category:'Treatment'},
  {code:'00071',name:'Filler Restylane Vital light 2 cc',price:24999,unit:'ครั้ง',category:'Filler'},
  {code:'00076',name:'Filler Restylane defyne 1 cc',price:12999,unit:'ครั้ง',category:'Filler'},
  {code:'00131',name:'Botox Xeomin 50 U',price:9999,unit:'ครั้ง',category:'Botox'},
  {code:'00164',name:'Botox Nabota 50 u',price:3999,unit:'ครั้ง',category:'Botox'},
  {code:'00189',name:'เมโสคริสตัลไวส์ 1 ครั้ง',price:899,unit:'ครั้ง',category:'Meso'},
  {code:'00190',name:'Glassskin Meso Boost คอร์ส 10 ครั้ง',price:599.9,unit:'ครั้ง',category:'Meso'},
  {code:'00200',name:'เลเซอร์รักแร้ขน+ขาว 1 ครั้ง',price:999,unit:'ครั้ง',category:'Laser'},
  {code:'00203',name:'เลเซอร์บราซิลเลี่ยน+ขาว 1 ครั้ง',price:1599,unit:'ครั้ง',category:'Laser'},
  {code:'00240',name:'รักษาสิวที่หลัง 1 ครั้ง',price:1599,unit:'ครั้ง',category:'Treatment'},
  {code:'00243',name:'Lifting ขนตา+คิ้ว',price:999,unit:'ครั้ง',category:'Treatment'},
  {code:'00254',name:'กดสิวฉายแสง Acne Light',price:299,unit:'ครั้ง',category:'Treatment'},
  {code:'00263',name:'Reju Glow skin 1 ครั้ง',price:999,unit:'ครั้ง',category:'Treatment'},
  {code:'00271',name:'V Ultra Shape Lift 1 ครั้ง',price:999,unit:'ครั้ง',category:'Lift'},
  {code:'00281',name:'Botox Aestox เหมาริ้วรอย',price:3999,unit:'ครั้ง',category:'Botox'},
  {code:'00299',name:'ศัลยกรรมตาสองชั้นกรีดยาว+ตัดไขมันหนังตา',price:15999,unit:'ครั้ง',category:'Surgery'},
  {code:'00301',name:'ศัลยกรรมตา 2 ชั้น+ตัดไขมัน',price:9999,unit:'ครั้ง',category:'Surgery'},
  {code:'00346',name:'ศัลยกรรมจมูก Semi Open Full option',price:19999,unit:'ครั้ง',category:'Surgery'},
  {code:'00418',name:'ฉีดฝ้า Derma glow 2 cc',price:2999,unit:'ครั้ง',category:'Injection'},
  {code:'00419',name:'ฉีดฝ้า 1 ขวด',price:3999,unit:'ครั้ง',category:'Injection'},
  {code:'00431',name:'Botox หน้าเรียวขั้นสุด',price:5999,unit:'ครั้ง',category:'Botox'},
  {code:'00432',name:'Sculptra 1 ขวด',price:29999,unit:'ครั้ง',category:'Filler'},
  {code:'00436',name:'Botox Neuronox 50 u',price:4999,unit:'ครั้ง',category:'Botox'},
  {code:'00467',name:'Fat lipo 100 cc',price:9999,unit:'ครั้ง',category:'Fat'},
  {code:'00479',name:'Signature Milk Bath',price:1999,unit:'ครั้ง',category:'Spa'},
  {code:'00482',name:'เลเซอร์ขาว',price:699,unit:'ครั้ง',category:'Laser'},
  {code:'00495',name:'Botox Hugel 50 unit',price:2999,unit:'ครั้ง',category:'Botox'},
  {code:'00500',name:'ลักยิ้ม',price:5999,unit:'ครั้ง',category:'Surgery'},
  {code:'00567',name:'Arana Signature นวดผ่อนคลาย',price:1599,unit:'ครั้ง',category:'Spa'},
  {code:'00637',name:'ร้อยไหมไม่จำกัดเส้น',price:9999,unit:'ครั้ง',category:'Thread'},
  {code:'00669',name:'Ulthera SPT 400 line',price:39999,unit:'ครั้ง',category:'Lift'},
  {code:'00692',name:'Rejuran 4 cc',price:18999,unit:'ครั้ง',category:'Injection'},
  {code:'00712',name:'ร้อยไหมมิ้น 8 เส้น',price:16999,unit:'ครั้ง',category:'Thread'},
  {code:'00727',name:'Pico หลุมสิว+รูขุมขน 10 ครั้ง',price:2299.9,unit:'ครั้ง',category:'Laser'},
  {code:'00731',name:'Ulthera 400 line',price:39999,unit:'ครั้ง',category:'Lift'},
  {code:'00737',name:'Alyn Signature 5 ครั้ง',price:1399.8,unit:'ครั้ง',category:'Treatment'},
  {code:'00739',name:'Ulthera 600 line',price:59999,unit:'ครั้ง',category:'Lift'},
  {code:'00744',name:'Ulthera 800 line',price:79999,unit:'ครั้ง',category:'Lift'},
];

const SEED_PRODUCTS = [
  // Medical/Clinical (type: 1)
  {code:'ST000001',name:'Botox Hugel 50 unit',unit:'ยูนิต',category:'ยา',type:1,stockQty:500},
  {code:'ST000002',name:'Botox Hugel 200 unit',unit:'ยูนิต',category:'ยา',type:1,stockQty:200},
  {code:'ST000007',name:'Botox Allergen 50 unit',unit:'ยูนิต',category:'ยา',type:1,stockQty:150},
  {code:'ST000009',name:'Filler Neuramis Volume (RP)',unit:'ซีซี',category:'ยา',type:1,stockQty:30},
  {code:'ST000011',name:'Filler Neuramis Deep (ดำยาชา) RP',unit:'ซีซี',category:'ยา',type:1,stockQty:25},
  {code:'ST000016',name:'Filler Eptq S100 (เขียว)',unit:'ซีซี',category:'ยา',type:1,stockQty:20},
  {code:'ST000018',name:'Filler Eptq S300 (สีส้ม)',unit:'ซีซี',category:'ยา',type:1,stockQty:15},
  {code:'ST000020',name:'Filler Eptq S500 (สีน้ำเงิน)',unit:'ซีซี',category:'ยา',type:1,stockQty:10},
  {code:'ST000022',name:'Filler Restylane Kysse (H)',unit:'ซีซี',category:'ยา',type:1,stockQty:20},
  {code:'ST000024',name:'Filler Restylane Vital light (H)',unit:'ซีซี',category:'ยา',type:1,stockQty:18},
  {code:'ST000026',name:'Filler Restylane Lyft (H)',unit:'ซีซี',category:'ยา',type:1,stockQty:12},
  {code:'ST000029',name:'Filler Restylane Classic (A)',unit:'ซีซี',category:'ยา',type:1,stockQty:15},
  {code:'ST000031',name:'Filler Restylane Defyne (A)',unit:'ซีซี',category:'ยา',type:1,stockQty:14},
  {code:'ST000034',name:'Filler Juvederm xcplus (H)',unit:'ซีซี',category:'ยา',type:1,stockQty:20},
  {code:'ST000036',name:'Filler Juvederm Voluma (H)',unit:'ซีซี',category:'ยา',type:1,stockQty:18},
  {code:'ST000038',name:'Filler Juvederm Volbella (H)',unit:'ซีซี',category:'ยา',type:1,stockQty:10},
  {code:'ST000040',name:'Filler Juvederm Volift (H)',unit:'ซีซี',category:'ยา',type:1,stockQty:8},
  {code:'ST000045',name:'Fat เกาหลี (V LINE SOL)',unit:'ขวด',category:'ยา',type:1,stockQty:50},
  {code:'ST000046',name:'Fat Sisi (ขาวชมพู)',unit:'ซีซี',category:'ยา',type:1,stockQty:40},
  {code:'ST000048',name:'Fat Dimond',unit:'ขวด',category:'ยา',type:1,stockQty:80},
  {code:'ST000050',name:'Atomix',unit:'ขวด',category:'ยา',type:1,stockQty:20},
  {code:'ST000055',name:'ยาชา Lidocaine 2%',unit:'ขวด',category:'ยา',type:1,stockQty:100},
  {code:'ST000057',name:'Alpha Arbutin อัลฟ่าอาร์บูติน',unit:'ขวด',category:'ยา',type:1,stockQty:30},
  {code:'ST000058',name:'ไหม 100mm (หน้า)',unit:'เส้น',category:'ยา',type:1,stockQty:500},
  {code:'ST000059',name:'ไหม 60mm (จมูก)',unit:'เส้น',category:'ยา',type:1,stockQty:300},
  {code:'ST000067',name:'วิตามิน สูตร A',unit:'เซ็ท',category:'ยา',type:1,stockQty:80},
  {code:'ST000068',name:'วิตามิน สูตร B',unit:'เซ็ท',category:'ยา',type:1,stockQty:80},
  {code:'ST000069',name:'วิตามิน สูตร Celeb',unit:'เซ็ท',category:'ยา',type:1,stockQty:60},
  {code:'ST000070',name:'วิตามิน สูตร Miracle',unit:'เซ็ท',category:'ยา',type:1,stockQty:60},
  {code:'ST000082',name:'Botox Aestox 100 u',unit:'ยูนิต',category:'ยา',type:1,stockQty:300},
  {code:'ST000085',name:'Rejuran',unit:'หลอด',category:'ยา',type:1,stockQty:25},
  {code:'ST000099',name:'Syring 5 ml.',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:200},
  {code:'ST000101',name:'Syring 20 ml.',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:100},
  {code:'ST000104',name:'เข็ม 18 (1 นิ้ว)',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:50},
  {code:'ST000105',name:'เข็ม 21 (1 นิ้ว)',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:80},
  {code:'ST000106',name:'เข็ม 25 (1 นิ้ว)',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:80},
  {code:'ST000107',name:'เข็ม 27 (ครึ่งนิ้ว)',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:80},
  {code:'ST000108',name:'เข็ม 27 (1 นิ้ว)',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:80},
  {code:'ST000112',name:'เบตาดีน',unit:'ขวด',category:'วัสดุ',type:1,stockQty:60},
  {code:'ST000113',name:'แอลกอฮอล์',unit:'ขวด',category:'วัสดุ',type:1,stockQty:100},
  {code:'ST000115',name:'ยาฉีดสิวอักเสบ V nolone',unit:'ขวด',category:'ยา',type:1,stockQty:20},
  {code:'ST000116',name:'ยาชาแบบทา',unit:'กระปุก',category:'ยา',type:1,stockQty:40},
  {code:'ST000117',name:'เข็มปีกผีเสื้อ (Scalp Vein)',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:30},
  {code:'ST000118',name:'NSS 100 ml.',unit:'ขวด',category:'วัสดุ',type:1,stockQty:200},
  {code:'ST000119',name:'เซ็ทต่อน้ำเกลือ (Set IV)',unit:'อัน',category:'วัสดุ',type:1,stockQty:100},
  {code:'ST000122',name:'เข็มทู่ 23',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:30},
  {code:'ST000123',name:'เข็มทู่ 25',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:30},
  {code:'ST000125',name:'เข็มทู่ 27',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:30},
  {code:'ST000128',name:'เทปแต่งแผล ไมโครปอร์ 1/2นิ้ว',unit:'ม้วน',category:'วัสดุ',type:1,stockQty:100},
  {code:'ST000129',name:'เทปแต่งแผล ไมโครปอร์ 1นิ้ว',unit:'ม้วน',category:'วัสดุ',type:1,stockQty:100},
  {code:'ST000130',name:'ผ้าก็อต 3*3',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:80},
  {code:'ST000131',name:'ผ้าก็อต 4*4',unit:'กล่อง',category:'วัสดุ',type:1,stockQty:80},
  {code:'ST000136',name:'Botox Xeomin 100 unit',unit:'ยูนิต',category:'ยา',type:1,stockQty:200},
  {code:'ST000140',name:'ยาสิว Roacta',unit:'กล่อง',category:'ยา',type:1,stockQty:20},
  {code:'ST000160',name:'เซ็ทยา+ทำแผล 500',unit:'เซ็ท',category:'ยา',type:1,stockQty:50},
  {code:'ST000161',name:'ยา Terramycin',unit:'หลอด',category:'ยา',type:1,stockQty:40},
  {code:'ST000164',name:'ยา Bellatrix (ยาลดบวม)',unit:'กล่อง',category:'ยา',type:1,stockQty:30},
  {code:'ST000168',name:'Ceftriaxone Drip (ฆ่าเชื้อ)',unit:'ขวด',category:'ยา',type:1,stockQty:20},
  {code:'ST000173',name:'ยาชา Dronil-A 2%(ศัลยกรรม)',unit:'ขวด',category:'ยา',type:1,stockQty:30},
  {code:'ST000176',name:'Vit c',unit:'แอมป์',category:'ยา',type:1,stockQty:200},
  {code:'STA00088',name:'Sculptra',unit:'กล่อง',category:'ยา',type:1,stockQty:15},
  {code:'STA00093',name:'Radiesse',unit:'กล่อง',category:'ยา',type:1,stockQty:10},
  {code:'STA00102',name:'Filler Volifil Classic',unit:'ซีซี',category:'ยา',type:1,stockQty:20},
  {code:'STA00181',name:'Tensonez',unit:'ซีซี',category:'ยา',type:1,stockQty:30},
  // General/Office (type: 2)
  {code:'00030',name:'ถุงมือสเตอร์ไลซ์ M',unit:'กล่อง',category:'อุปกรณ์',type:2,stockQty:50},
  {code:'00035',name:'แอลกอฮอล์ล้างมือ',unit:'ขวด',category:'อุปกรณ์',type:2,stockQty:40},
  {code:'00036',name:'สบู่เหลวล้างมือ',unit:'ขวด',category:'อุปกรณ์',type:2,stockQty:30},
  {code:'MN00001',name:'Acne (หลอดเล็ก)',unit:'หลอด',category:'วัสดุ',type:2,stockQty:60},
  {code:'MN00005',name:'แผ่นสื่อ RF',unit:'แผ่น',category:'อุปกรณ์',type:2,stockQty:200},
  {code:'MN00007',name:'เทปแปะขนตา',unit:'ม้วน',category:'วัสดุ',type:2,stockQty:30},
  {code:'MN00008',name:'มาร์คแผ่น',unit:'แผ่น',category:'วัสดุ',type:2,stockQty:100},
  {code:'MN00009',name:'มาร์คคาบอน',unit:'หลอด',category:'วัสดุ',type:2,stockQty:20},
  {code:'MN00011',name:'Detox OXY',unit:'ขวด',category:'วัสดุ',type:2,stockQty:15},
  {code:'MN00012',name:'AHA',unit:'ขวด',category:'วัสดุ',type:2,stockQty:20},
  {code:'MN00013',name:'RF Cream',unit:'ขวด',category:'อุปกรณ์',type:2,stockQty:15},
  {code:'MN00019',name:'สครับสตอเบอร์รี่',unit:'กระปุก',category:'วัสดุ',type:2,stockQty:25},
  {code:'MN00025',name:'กางเกงในสปา',unit:'แพ็ค',category:'วัสดุ',type:2,stockQty:50},
  {code:'MN00026',name:'เสื้อในสปา',unit:'แพ็ค',category:'วัสดุ',type:2,stockQty:50},
  {code:'MN00027',name:'เจล IPL',unit:'กระปุก',category:'อุปกรณ์',type:2,stockQty:20},
  {code:'MN00030',name:'แผ่นรองเลเซอร์',unit:'ม้วน',category:'อุปกรณ์',type:2,stockQty:30},
  {code:'SM000008',name:'คัตตอนบัต',unit:'ห่อ',category:'สำนักงาน',type:2,stockQty:80},
  {code:'SM000012',name:'ถุงขยะม้วนมีกลิ่น 24*28',unit:'แพ็ค',category:'สำนักงาน',type:2,stockQty:40},
  {code:'SM000014',name:'ถุงขยะดำ 30*40',unit:'แพ็ค',category:'สำนักงาน',type:2,stockQty:40},
  {code:'SM000015',name:'ทิชชู่กล่อง',unit:'กล่อง',category:'สำนักงาน',type:2,stockQty:60},
  {code:'SM000017',name:'ทิชชู่ม้วน',unit:'ห่อ',category:'สำนักงาน',type:2,stockQty:60},
  {code:'SM000033',name:'สำลีแผ่น',unit:'ห่อ',category:'วัสดุ',type:2,stockQty:100},
  {code:'SM000035',name:'กระดาษ A4',unit:'รีม',category:'สำนักงาน',type:2,stockQty:20},
  {code:'SM000036',name:'ปากกาน้ำเงิน',unit:'ด้าม',category:'สำนักงาน',type:2,stockQty:50},
];

const SEED_STOCK_LOGS = [
  {id:'sl001',date:'2026-07-10',branch:'พิษณุโลก',type:'IN',direction:'IN',productCode:'ST000001',productName:'Botox Hugel 50 unit',qty:200,unit:'ยูนิต',note:'รับสินค้าจาก Supplier',createdBy:'u001',auditStatus:'อนุมัติแล้ว'},
  {id:'sl002',date:'2026-07-10',branch:'พิษณุโลก',type:'IN',direction:'IN',productCode:'ST000048',productName:'Fat Dimond',qty:50,unit:'ขวด',note:'รับสินค้าจาก Supplier',createdBy:'u001',auditStatus:'อนุมัติแล้ว'},
  {id:'sl003',date:'2026-07-11',branch:'พิษณุโลก',type:'OUT',direction:'OUT',productCode:'ST000001',productName:'Botox Hugel 50 unit',qty:10,unit:'ยูนิต',note:'เบิกใช้ประจำวัน',createdBy:'u005',auditStatus:'อนุมัติแล้ว'},
  {id:'sl004',date:'2026-07-12',branch:'พิษณุโลก',type:'OUT',direction:'OUT',productCode:'ST000048',productName:'Fat Dimond',qty:5,unit:'ขวด',note:'เบิกใช้ประจำวัน',createdBy:'u006',auditStatus:'รอตรวจสอบ'},
  {id:'sl005',date:'2026-07-13',branch:'กำแพงเพชร',type:'IN',direction:'IN',productCode:'ST000055',productName:'ยาชา Lidocaine 2%',qty:30,unit:'ขวด',note:'รับสินค้าจาก Supplier',createdBy:'u009',auditStatus:'อนุมัติแล้ว'},
  {id:'sl006',date:'2026-07-14',branch:'พิษณุโลก',type:'TRANSFER',direction:'OUT',productCode:'ST000082',productName:'Botox Aestox 100 u',qty:50,unit:'ยูนิต',toBranch:'กำแพงเพชร',note:'โอนให้สาขากำแพงเพชร',createdBy:'u005',auditStatus:'รอตรวจสอบ'},
  {id:'sl007',date:'2026-07-15',branch:'พิษณุโลก',type:'OUT',direction:'OUT',productCode:'ST000113',productName:'แอลกอฮอล์',qty:3,unit:'ขวด',note:'เบิกใช้',createdBy:'u007',auditStatus:'อนุมัติแล้ว'},
  {id:'sl008',date:'2026-07-15',branch:'แม่สอด',type:'IN',direction:'IN',productCode:'ST000118',productName:'NSS 100 ml.',qty:100,unit:'ขวด',note:'รับสินค้า',createdBy:'u012',auditStatus:'รอตรวจสอบ'},
];

const SEED_BILLS = [
  { id: 'b001', hn: 'HN-0001', customerName: 'คุณสมชาย ใจดี', date: '2026-07-18', branch: 'พิษณุโลก', createdBy: 'u005', status: 'รอตรวจสอบ' },
  { id: 'b002', hn: 'HN-0002', customerName: 'คุณสมหญิง รักสวย', date: '2026-07-17', branch: 'พิษณุโลก', createdBy: 'u006', status: 'อนุมัติแล้ว', auditBy: 'u002', auditDate: '2026-07-17T18:00:00Z' },
  { id: 'b003', hn: 'HN-0003', customerName: 'คุณวิภาวี ดีพร้อม', date: '2026-07-18', branch: 'พิษณุโลก', createdBy: 'u007', status: 'ตีกลับ', auditBy: 'u002', auditNote: 'รูปไม่ชัดเจน กรุณาถ่ายใหม่' },
  { id: 'b004', hn: 'HN-0004', customerName: 'คุณกิตติชัย พัฒนา', date: '2026-07-18', branch: 'กำแพงเพชร', createdBy: 'u009', status: 'รอแก้ไข', auditBy: 'u002' },
];

const SEED_BILL_SERVICES = [
  { id: 's001', billId: 'b001', programCode: '00131', programName: 'Botox Xeomin 50 U', price: 9999, commission: 200, createdBy: 'u005' },
  { id: 's002', billId: 'b002', programCode: '00200', programName: 'เลเซอร์รักแร้ขน+ขาว 1 ครั้ง', price: 999, commission: 50, createdBy: 'u006' },
  { id: 's003', billId: 'b003', programCode: '00005', programName: 'Drip Vitamin C Bright Boost 1 ครั้ง', price: 999, commission: 100, createdBy: 'u007' },
  { id: 's004', billId: 'b004', programCode: '00637', programName: 'ร้อยไหมไม่จำกัดเส้น', price: 9999, commission: 300, createdBy: 'u009' },
];

const SEED_BILL_SALES = [
  { id: 'sl001', billId: 'b001', type: 'Upsell', oldProgram: 'Botox Nabota 50 u', oldPrice: 3999, newProgram: 'Botox Xeomin 50 U', amountPaid: 9999, commissionBase: 6000, commissionPct: 2, commissionAmt: 120, createdBy: 'u005' },
  { id: 'sl002', billId: 'b003', type: 'Product', newProgram: 'ครีมกันแดด Arana', amountPaid: 590, commissionBase: 590, commissionPct: 5, commissionAmt: 29.5, createdBy: 'u007' },
];

const SEED_BILL_SUPPLIES = [
  { id: 'sp001', billId: 'b001', productCode: 'ST000136', productName: 'Botox Xeomin 100 unit', qty: 0.5, unit: 'ยูนิต', createdBy: 'u005' },
  { id: 'sp002', billId: 'b001', productCode: 'ST000099', productName: 'Syring 5 ml.', qty: 1, unit: 'กล่อง', createdBy: 'u005' },
  { id: 'sp003', billId: 'b004', productCode: 'ST000058', productName: 'ไหม 100mm (หน้า)', qty: 8, unit: 'เส้น', createdBy: 'u009' },
];

const SEED_BILL_IMAGES = [
  { id: 'img001', billId: 'b001', data: 'https://images.unsplash.com/photo-1579684385127-1ef15d508118?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80', name: 'opd_1.jpg' },
  { id: 'img002', billId: 'b001', data: 'https://images.unsplash.com/photo-1628771065518-0d82f1938462?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80', name: 'opd_2.jpg' },
  { id: 'img003', billId: 'b003', data: 'https://images.unsplash.com/photo-1581594693702-fbdc51b2763b?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80', name: 'opd_c.jpg' },
  { id: 'img004', billId: 'b004', data: 'https://images.unsplash.com/photo-1606811841689-23dfddce3e95?ixlib=rb-4.0.3&auto=format&fit=crop&w=800&q=80', name: 'opd_d.jpg' },
];

const SEED_AUDIT_LOGS = [
  { id: 'al001', action: 'อนุมัติ', targetType: 'bill', targetId: 'b002', auditBy: 'u002', oldStatus: 'รอตรวจสอบ', newStatus: 'อนุมัติแล้ว', note: '', createdAt: '2026-07-17T18:00:00Z', date: '2026-07-17T18:00:00Z' },
  { id: 'al002', action: 'ตีกลับ', targetType: 'stock_log', targetId: 'sl004', auditBy: 'u003', oldStatus: 'รอตรวจสอบ', newStatus: 'ตีกลับ', note: 'ภาพใบเบิกไม่ชัด ขอถ่ายใหม่', createdAt: '2026-07-13T10:00:00Z', date: '2026-07-13T10:00:00Z' },
  { id: 'al003', action: 'ตีกลับ', targetType: 'bill', targetId: 'b003', auditBy: 'u002', oldStatus: 'รอตรวจสอบ', newStatus: 'ตีกลับ', note: 'รูปไม่ชัดเจน กรุณาถ่ายใหม่', createdAt: '2026-07-18T10:00:00Z', date: '2026-07-18T10:00:00Z' }
];

const SEED_EDIT_REQUESTS = [
  { id: 'req001', billId: 'b004', requestedBy: 'u009', requestDate: '2026-07-18T10:30:00Z', reason: 'ลงยอดเงินผิด ขอแก้ไขค่ะ', status: 'อนุมัติแล้ว', approvedBy: 'u002' },
  { id: 'req002', billId: 'b002', requestedBy: 'u006', requestDate: '2026-07-18T11:00:00Z', reason: 'ลืมลงรายการยา', status: 'รอการอนุมัติ' }
];


// ============================================================
// ส่วนเพิ่มรอบ 14/11 ชุด "ค่าคอม · มัดจำ · ชีตใหม่" (คุณออม 14/11) — SQL ไฟล์ 36
//   ห้ามแก้ส่วนอื่นของไฟล์นี้จากรอบนี้ · ฟังก์ชันใหม่ทั้งหมดอยู่ในบล็อกนี้
// ============================================================
// ยอดที่ได้ (ฐานคิดค่าคอม) ที่ระบบคำนวณเอง — สูตรเดียวกับ opdCalcSale ในหน้า OPD
//   อัพเซลส์: ยอดที่ชำระ − ราคาที่จองไว้ (ไม่ติดลบ) · จ่ายส่วนที่เหลือจากมัดจำ / ขายเพิ่ม / ขายสินค้า: ยอดที่ชำระ
// ใช้เทียบกับยอดที่พนักงานยืนยัน (ยอดที่เก็บไว้ไม่ถูกคำนวณใหม่) แล้วเตือนสีแดงเมื่อไม่ตรง
var CommissionCheck = (function () {
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const r2 = n => Math.round(num(n) * 100) / 100;
  const pick = (s, a, b) => (s[a] !== undefined && s[a] !== null && s[a] !== '') ? s[a] : s[b];
  function systemBase(s) {
    s = s || {};
    const type = String(pick(s, 'type', 'sale_type') || '').toLowerCase();
    const paid = num(pick(s, 'amountPaid', 'amount_paid'));
    const pay = String(pick(s, 'payType', 'pay_type') || '');
    if (type === 'upsell' && pay !== 'จ่ายเพิ่มจากมัดจำ') return r2(Math.max(0, paid - num(pick(s, 'oldPrice', 'old_price'))));
    return r2(paid);
  }
  // { mismatch: true/false, system: ยอดที่ระบบคิด, base: ยอดที่ยืนยัน }
  function check(s) {
    s = s || {};
    const raw = pick(s, 'commissionBase', 'commission_base');
    const base = r2(raw);
    const system = systemBase(s);
    return { mismatch: raw !== undefined && raw !== null && raw !== '' && Math.abs(base - system) >= 0.005, system, base };
  }
  const baht = n => '฿' + r2(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fieldText = s => { const c = check(s); return c.mismatch ? `ยอดที่ได้ไม่ตรงกับที่ระบบคำนวณ (ระบบคิดได้ ${baht(c.system)}) — ใส่เหตุผลในหมายเหตุถึง HR` : ''; };
  const auditText = s => { const c = check(s); return c.mismatch ? `ไม่ตรงสูตร: ระบบคิด ${baht(c.system)}` : ''; };
  return { systemBase, check, baht, fieldText, auditText };
})();

Object.assign(DB, {
  // มัดจำ: พนักงานขอแก้ไขมัดจำของตัวเอง — มีผลทันที แล้วรอผู้ตรวจอนุมัติ (ไม่อนุมัติ = คืนข้อมูลเดิม)
  async submitDepositEditSupabase(depositId, payload, reason) {
    return await this._positionRpc('submit_deposit_edit', { p_deposit_id: depositId, p_payload: payload, p_reason: reason });
  },
  async listDepositEditsSupabase(status) {
    return (await this._positionRpc('list_deposit_edits', { p_status: status || null })) || [];
  },
  async decideDepositEditSupabase(requestId, approve, note) {
    return this._requireAffected(await this._positionRpc('decide_deposit_edit', { p_request_id: requestId, p_approve: !!approve, p_note: note || null }));
  },
  // ชีตใหม่: ส่งข้อมูลสำรองย้อนหลัง 35 วันทั้งหมดตอนนี้ (ผู้ดูแลระบบ)
  async sheetMirrorResyncAllSupabase() {
    return Number(await this._positionRpc('admin_sheet_mirror_resync_all')) || 0;
  }
});
