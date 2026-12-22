-- OPD: เก็บ "สาเหตุที่บันทึกย้อนหลัง" และ "บริการที่ไม่มีของเบิก" (คุณออม 22/12)
-- *** ยังไม่ลงฐานข้อมูลจริง — ต้องลงก่อนขึ้นเว็บ ไม่งั้นสาเหตุที่พนักงานพิมพ์จะหายเงียบๆ ***
-- ย้อนกลับ: สร้าง create_opd_bill_v2 / append_opd_bill_v2 เดิม (ไม่มีบรรทัด opd_save_entry_note) แล้ว drop ฟังก์ชันกับตารางนี้
create table if not exists arana_cs.bill_entry_notes (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references arana_cs.bills(id) on delete cascade,
  created_by uuid not null references arana_cs.users(id),
  created_at timestamptz not null default now(),
  days_late integer not null default 0,
  late_reason text,
  no_supply_programs text[] not null default '{}'
);
create index if not exists bill_entry_notes_bill_idx on arana_cs.bill_entry_notes(bill_id);
alter table arana_cs.bill_entry_notes enable row level security;
revoke all on arana_cs.bill_entry_notes from public, anon, authenticated;

create or replace function arana_cs_private.opd_save_entry_note(p_bill_id uuid, p_actor uuid, p_payload jsonb)
returns void language plpgsql security definer
set search_path = pg_catalog, arana_cs, arana_cs_private as $f$
declare
  v_days integer;
  v_reason text := nullif(btrim(coalesce(p_payload->>'late_reason', '')), '');
  v_none text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(
    case when jsonb_typeof(p_payload->'no_supply_programs') = 'array' then p_payload->'no_supply_programs' else '[]'::jsonb end) x), '{}');
begin
  select greatest(0, arana_cs_private.bkk_today() - bill_date) into v_days from arana_cs.bills where id = p_bill_id;
  -- หน้าเว็บรุ่นเก่าไม่ส่งช่องนี้มา (ไม่มี key) → ยังบันทึกได้ รุ่นใหม่ส่งมาเสมอ → ย้อนหลังต้องมีสาเหตุ
  if v_days > 0 and v_reason is null and p_payload ? 'late_reason' then
    raise exception 'LATE_REASON_REQUIRED' using errcode = '22023';
  end if;
  if v_days > 0 or cardinality(v_none) > 0 then
    insert into arana_cs.bill_entry_notes(bill_id, created_by, days_late, late_reason, no_supply_programs)
    values (p_bill_id, p_actor, v_days, left(v_reason, 300), v_none);
  end if;
end $f$;
revoke all on function arana_cs_private.opd_save_entry_note(uuid, uuid, jsonb) from public, anon, authenticated;

-- เติม 1 บรรทัดในตัวบันทึกเดิม (ใช้ของจริงในฐานเป็นต้นฉบับ ไม่เขียนทับด้วยรุ่นเก่า)
do $do$
declare r record; v_def text; v_var text; v_new text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'arana_cs_private' and p.proname in ('create_opd_bill_v2', 'append_opd_bill_v2') loop
    v_def := pg_get_functiondef(r.oid);
    if position('opd_save_entry_note' in v_def) > 0 then continue; end if;
    v_var := case r.proname when 'create_opd_bill_v2' then 'v_bill_id' else 'p_bill_id' end;
    if (length(v_def) - length(replace(v_def, 'return ' || v_var || ';', ''))) / length('return ' || v_var || ';') <> 1 then
      raise exception 'ไม่พบจุดเติมใน %', r.proname;
    end if;
    v_new := replace(v_def, 'return ' || v_var || ';',
      'perform arana_cs_private.opd_save_entry_note(' || v_var || ', p_actor, p_payload);' || chr(10) || '  return ' || v_var || ';');
    execute v_new;
  end loop;
end $do$;

-- รูป OPD: พนักงานดูไม่ได้ แม้เรียกตรง (คุณออม 22/12) — บัญชี/ผู้ตรวจ/ผู้ดูแลระบบเหมือนเดิม
-- ย้อนกลับ: เอาบรรทัดที่เติมออกจาก list_photos และ arana_app_rpc_legacy2
do $do$
declare r record; v_def text;
begin
  for r in select p.oid, p.proname, x.anchor, x.new_text
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           join (values
             ('list_photos', $a$if p_kind = 'opd' then$a$,
              $b$if p_kind = 'opd' and v_actor.role not in ('Admin', 'Audit', 'CommissionAudit', 'StockAudit') then
    raise exception 'FORBIDDEN_OPD_PHOTOS' using errcode = '42501';
  end if;
  if p_kind = 'opd' then$b$),
             ('arana_app_rpc_legacy2', $a$v_result := arana_cs.get_bill_detail((v_payload->>'p_bill_id')::uuid);$a$,
              $b$v_result := arana_cs.get_bill_detail((v_payload->>'p_bill_id')::uuid);
    -- opd_photos_hidden: พนักงานได้แค่จำนวนรูป ไม่ได้ที่อยู่รูป
    if v_actor.role not in ('Admin', 'Audit', 'CommissionAudit', 'StockAudit') then
      v_result := jsonb_set(v_result, '{images}', (select coalesce(jsonb_agg(im || '{"file_url": null}'::jsonb), '[]'::jsonb)
        from jsonb_array_elements(coalesce(v_result->'images', '[]'::jsonb)) im));
    end if;$b$)
           ) x(fn, anchor, new_text) on x.fn = p.proname
           where n.nspname = 'arana_cs' loop
    v_def := pg_get_functiondef(r.oid);
    if position('FORBIDDEN_OPD_PHOTOS' in v_def) > 0 or position('opd_photos_hidden' in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.anchor, ''))) / length(r.anchor) <> 1 then raise exception 'ไม่พบจุดเติมใน %', r.proname; end if;
    execute replace(v_def, r.anchor, r.new_text);
  end loop;
end $do$;
