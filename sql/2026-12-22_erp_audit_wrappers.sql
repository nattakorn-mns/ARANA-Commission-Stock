-- สถานะ: ลงฐานข้อมูลจริงแล้ว 22/12/2569 (คุณออม "ทำได้เลย")
-- 22/12/2569 (คุณออม): หน้า "ตรวจค่าคอม/ค่ามือ" ใน ERP พื้นที่ HR (ห้อง HR ทำหน้าจอ) — ตัวห่อให้เรียกด้วยล็อกอิน ERP
-- สิทธิ์ (ตามที่ห้อง HR กำหนด): ดู = owner หรือ page perm 'hr-commission-audit' (view) · รับเรื่อง = owner หรือ perm เดียวกันแบบ edit
-- วิธี: ออก session ภายในอายุ 1 นาทีให้ผู้ใช้ C&S ที่ตรงกับพนักงาน ERP คนนั้น (ถ้าเป็นบทบาทผู้ตรวจ) ไม่งั้นใช้ผู้ดูแลระบบ C&S แล้วเรียกฟังก์ชันเดิม → ลบ session ทิ้งทันที
-- ย้อนกลับ: drop function public.cs_audit_handfee_daily(date,date); drop function public.cs_audit_compare(date,date,uuid);
--           drop function public.cs_audit_ack(uuid,text,boolean); drop function arana_cs_private.erp_audit_session(uuid, boolean);

create or replace function arana_cs_private.erp_audit_session(p_uid uuid, p_edit boolean) returns text
language plpgsql security definer set search_path to '' as $$
declare v_user uuid; v_token text;
begin
  if p_uid is null or not (public.has_any_role(p_uid, array['owner']) or public._has_page_perm(p_uid, 'hr-commission-audit', p_edit)) then
    raise exception 'ไม่มีสิทธิ์' using errcode = '42501';
  end if;
  select u.id into v_user from arana_cs.users u
   where u.is_active and u.role = any(arana_cs_private.cs_compare_all_roles())
     and u.erp_emp_code = (select e.emp_code from public.employees e where e.user_id = p_uid limit 1)
   limit 1;
  if v_user is null then
    select u.id into v_user from arana_cs.users u where u.is_active and u.role = 'Admin' order by u.erp_emp_code limit 1;
  end if;
  if v_user is null then raise exception 'ไม่พบบัญชีผู้ตรวจในระบบตรวจค่ามือ/ค่าคอม' using errcode = '42501'; end if;
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into arana_cs_private.app_sessions(token_hash, user_id, expires_at)
  values (extensions.digest(v_token, 'sha256'), v_user, now() + interval '1 minute');
  return v_token;
end $$;
revoke all on function arana_cs_private.erp_audit_session(uuid, boolean) from public, anon, authenticated;

create or replace function public.cs_audit_handfee_daily(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_token text := arana_cs_private.erp_audit_session(auth.uid(), false); v jsonb;
begin
  v := arana_cs.daily_handfee_compare(v_token, p_from, p_to);
  delete from arana_cs_private.app_sessions where token_hash = extensions.digest(v_token, 'sha256');
  return v;
end $$;

create or replace function public.cs_audit_compare(p_from date, p_to date, p_staff uuid default null) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_token text := arana_cs_private.erp_audit_session(auth.uid(), false); v jsonb;
begin
  v := arana_cs.erp_compare_data(v_token, p_from, p_to, p_staff);
  delete from arana_cs_private.app_sessions where token_hash = extensions.digest(v_token, 'sha256');
  return v;
end $$;

create or replace function public.cs_audit_ack(p_report_id uuid, p_note text default null, p_undo boolean default false) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_token text := arana_cs_private.erp_audit_session(auth.uid(), true);
begin
  perform arana_cs.erp_compare_ack(v_token, p_report_id, p_note, p_undo);
  delete from arana_cs_private.app_sessions where token_hash = extensions.digest(v_token, 'sha256');
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.cs_audit_handfee_daily(date, date) from public, anon;
revoke all on function public.cs_audit_compare(date, date, uuid) from public, anon;
revoke all on function public.cs_audit_ack(uuid, text, boolean) from public, anon;
grant execute on function public.cs_audit_handfee_daily(date, date) to authenticated;
grant execute on function public.cs_audit_compare(date, date, uuid) to authenticated;
grant execute on function public.cs_audit_ack(uuid, text, boolean) to authenticated;
