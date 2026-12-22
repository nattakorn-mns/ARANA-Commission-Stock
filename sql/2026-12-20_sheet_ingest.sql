-- สถานะ: ลงฐานข้อมูลจริงแล้ว 22/12/2569 (คุณออม "ทำได้เลย")
-- 20/12/2569 (คุณออมสั่งผ่านห้อง ERP): ชีต Google ส่งแถวใหม่เข้าระบบทันที แทนงานตามเวลา arana-cs-sheet-pull
-- ตัวส่งฝั่งชีต (Apps Script: tools/sheet-push.gs) เรียก arana_cs.sheet_ingest ผ่าน REST ด้วยกุญแจที่ตัวมันสร้างเอง
-- ตรรกะเดียวกับงานเดิม: เติมอย่างเดียว ไม่แก้/ลบแถวเก่า · กันซ้ำด้วยเลขแถวชีต (ฟอร์ม) และ (วันที่, รหัสพนักงาน, ลำดับ) (ค่ามือ)
-- ย้อนกลับ: drop function arana_cs.sheet_ingest(text,text,jsonb); drop function arana_cs.sheet_ingest_register(text);
--           drop function arana_cs_private.form_import_map_range(integer,integer); drop function arana_cs_private.sheet_num(text);
--           drop table arana_cs_private.sheet_ingest_log; delete from arana_cs_private.app_config where key like 'sheet_ingest%';

create table if not exists arana_cs_private.sheet_ingest_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null,
  info jsonb not null
);

create or replace function arana_cs_private.sheet_num(t text) returns numeric
language plpgsql immutable set search_path to 'pg_catalog' as $$
declare c text := regexp_replace(coalesce(t, ''), '[,฿%[:space:]]', '', 'g');
begin
  if c = '' then return null; end if;
  if c !~ '^-?[0-9]+([.][0-9]+)?$' then raise exception 'not a number: %', t; end if;
  return c::numeric;
end $$;

-- แผนที่แถวฟอร์ม → บิล เฉพาะช่วงเลขแถว (ตัวเดิม form_import_map() คำนวณทุกแถวทุกครั้ง ช้าเกินสำหรับเรียกทีละแถว)
do $$
declare d text; a text := 'from arana_cs_private.form_import_stage f, lateral (select f.data d) x)';
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'arana_cs_private' and p.proname = 'form_import_map' and p.pronargs = 0;
  if d is null or position(a in d) = 0 or position('arana_cs_private.form_import_map()' in d) = 0 then raise exception 'form_import_map anchor not found'; end if;
  d := replace(d, 'arana_cs_private.form_import_map()', 'arana_cs_private.form_import_map_range(p_from integer, p_to integer)');
  d := replace(d, a, 'from arana_cs_private.form_import_stage f, lateral (select f.data d) x where f.row_no between p_from and p_to)');
  execute d;
end $$;

-- ลงทะเบียนกุญแจของตัวส่ง: ใช้ได้เฉพาะช่วงที่เปิดหน้าต่างลงทะเบียน (app_config sheet_ingest_register_until) — เก็บเฉพาะค่าแฮช
create or replace function arana_cs.sheet_ingest_register(p_key text) returns jsonb
language plpgsql security definer set search_path to 'pg_catalog', 'arana_cs', 'arana_cs_private' as $$
declare v_until timestamptz; v_hash text;
begin
  if coalesce(length(p_key), 0) < 32 then raise exception 'key too short'; end if;
  select value::timestamptz into v_until from arana_cs_private.app_config where key = 'sheet_ingest_register_until';
  if v_until is null or v_until < now() then raise exception 'registration closed'; end if;
  v_hash := encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  -- ชีตมี 2 ไฟล์ = กุญแจ 2 ดอก เก็บเป็นรายการคั่นด้วยจุลภาค (สูงสุด 4)
  insert into arana_cs_private.app_config(key, value) values ('sheet_ingest_key_hashes', v_hash)
  on conflict (key) do update set value = case
       when position(v_hash in arana_cs_private.app_config.value) > 0 then arana_cs_private.app_config.value
       when array_length(string_to_array(arana_cs_private.app_config.value, ','), 1) >= 4 then arana_cs_private.app_config.value
       else arana_cs_private.app_config.value || ',' || v_hash end;
  if not exists (select 1 from arana_cs_private.app_config where key = 'sheet_ingest_key_hashes' and position(v_hash in value) > 0) then raise exception 'too many keys'; end if;
  insert into arana_cs_private.sheet_ingest_log(kind, info) values ('register', jsonb_build_object('ok', true));
  return jsonb_build_object('ok', true);
end $$;

create or replace function arana_cs.sheet_ingest(p_key text, p_kind text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path to 'pg_catalog', 'arana_cs', 'arana_cs_private' as $$
declare
  v_hash text := encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  r jsonb; v jsonb; v_row int; v_data jsonb; v_ts timestamp; v_staged int := 0; v_bills int := 0; v_bad jsonb := '[]'::jsonb;
  v_max int; v_first int; v_n int; v_added int := 0; v_last_pull timestamptz;
begin
  if not exists (select 1 from arana_cs_private.app_config where key = 'sheet_ingest_key_hashes' and length(v_hash) = 64 and position(v_hash in value) > 0) then
    raise exception 'unauthorized';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 3000 then raise exception 'bad rows'; end if;
  perform pg_advisory_xact_lock(hashtext('arana_cs_sheet_ingest'));

  if p_kind = 'form' then
    select max(row_no) into v_max from arana_cs_private.form_import_stage where row_no < 900000;
    select min((x->>'row')::int) into v_first from jsonb_array_elements(p_rows) x;
    -- มีช่องว่างระหว่างแถวล่าสุดในระบบกับแถวแรกที่ส่งมา → ให้ตัวส่งส่งใหม่ตั้งแต่แถวที่ขาด
    if v_first is not null and v_first > v_max + 1 then return jsonb_build_object('ok', false, 'need_from', v_max + 1); end if;
    for r in select x from jsonb_array_elements(p_rows) x order by (x->>'row')::int loop
      v_row := (r->>'row')::int; v := r->'v';
      continue when v_row <= v_max or coalesce(v->>2, '') = '';
      begin
        v_ts := to_timestamp(v->>2, 'DD/MM/YYYY, HH24:MI:SS')::timestamp;
        v_data := jsonb_build_object('row', v_row, 'src', 'rt',
          'ts', to_char(v_ts, 'YYYY-MM-DD"T"HH24:MI:SS') || '+07:00',
          'date', to_char(to_date(v->>4, 'DD/MM/YYYY'), 'YYYY-MM-DD'),
          'branch', regexp_replace(coalesce(v->>5, ''), '^ARANA[[:space:]]+', ''),
          'staff', coalesce(v->>6, ''), 'cust', coalesce(v->>7, ''),
          'old', coalesce(v->>8, ''), 'old_p', arana_cs_private.sheet_num(v->>9),
          'up', coalesce(v->>10, ''), 'up_p', arana_cs_private.sheet_num(v->>11),
          'cr', coalesce(v->>12, ''), 'cr_p', arana_cs_private.sheet_num(v->>13),
          'inst', coalesce(v->>14, ''), 'inst_p', arana_cs_private.sheet_num(v->>15),
          'pr', coalesce(v->>16, ''), 'pr_p', arana_cs_private.sheet_num(v->>17),
          'base', arana_cs_private.sheet_num(v->>18), 'note', coalesce(v->>19, ''),
          'pct', arana_cs_private.sheet_num(v->>20), 'ch', coalesce(v->>21, ''));
        insert into arana_cs_private.form_import_stage(row_no, data, loaded_at) values (v_row, v_data, now()) on conflict (row_no) do nothing;
        get diagnostics v_n = row_count; v_staged := v_staged + v_n;
      exception when others then
        v_bad := v_bad || jsonb_build_object('row', v_row, 'why', sqlerrm);
      end;
    end loop;

    -- ออกบิลให้แถวที่ระบบนี้รับเข้าเอง (src = rt) ที่ยังไม่มีบิล — แถวที่ติดปัญหา (ไม่พบพนักงาน/สาขา) ค้างไว้ ลองใหม่รอบถัดไป
    create temp table t_imp on commit drop as
      select gen_random_uuid() bid, f.* from arana_cs_private.form_import_stage s
        cross join lateral arana_cs_private.form_import_map_range(s.row_no, s.row_no) f
       where s.row_no < 900000 and s.data->>'src' = 'rt'
         and not exists (select 1 from arana_cs.bill_sales b where b.commission_note ~ ('ฟอร์มเดิม แถว ' || s.row_no || '( |$)'));
    select coalesce(v_bad, '[]'::jsonb) || coalesce(jsonb_agg(jsonb_build_object('row', row_no, 'why', skip)), '[]'::jsonb) into v_bad
      from t_imp where skip in ('no-staff', 'no-branch');
    delete from t_imp where skip is not null;
    select count(*) into v_bills from t_imp;
    if v_bills > 0 then
      alter table arana_cs.bills disable trigger user;
      alter table arana_cs.bill_sales disable trigger user;
      insert into arana_cs.bills(id, hn, customer_name, bill_date, branch_id, status, created_by, created_at, commission_status, customer_source, submitted_late)
        select bid, hn, cust, bill_date, branch_id, 'รอตรวจสอบ', user_id, ts, 'รอตรวจสอบ', ch, false from t_imp;
      insert into arana_cs.bill_sales(bill_id, sale_type, old_program_name, old_price, new_program_name, new_price, amount_paid, commission_base, commission_pct, commission_amt, created_by, created_at, pay_type, commission_base_manual, commission_note)
        select bid, sale_type, old_name, old_p, new_name, new_p, coalesce(paid, 0), base, pct, amt, user_id, ts, pay_type, true, note from t_imp;
      alter table arana_cs.bills enable trigger user;
      alter table arana_cs.bill_sales enable trigger user;
    end if;
    drop table t_imp;

  elsif p_kind = 'hand' then
    select min((x->>'row')::int) into v_first from jsonb_array_elements(p_rows) x;
    if v_first is distinct from 13375 then return jsonb_build_object('ok', false, 'need_from', 13375); end if;
    create temp table t_hand on commit drop as
      with src as (
        select (x->>'row')::int row_no, to_date(x->'v'->>1, 'DD/MM/YYYY') for_date, btrim(x->'v'->>2) nick, x->'v'->>4 fee_txt
          from jsonb_array_elements(p_rows) x
         where coalesce(x->'v'->>0, '') <> '' and coalesce(x->'v'->>1, '') ~ '^[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}$'),
      m(nick, code) as (values ('ปอล์หวาย','005'),('ซาย','007'),('นอม','010'),('โบว์ (นิศาชล)','011'),('โบว์ (ทิพาศรี)','012'),('กุ๊กไก่','013'),
        ('ใบเงิน','027'),('แพร','031'),('หญิง','037'),('น้อย','039'),('พั้นช์','042'),('หยก','053'),('แตงโม','055'),('เนส','056'),('เบนซ์','057'),('หลิน','058'))
      select s.row_no, s.for_date, s.nick, m.code, s.fee_txt,
             row_number() over (partition by s.for_date, s.nick order by s.row_no)::int seq,
             (select u.id from arana_cs.users u where u.erp_emp_code = m.code and u.is_active limit 1) user_id
        from src s left join m on m.nick = s.nick
       where s.for_date between date '2026-12-17' and (now() at time zone 'Asia/Bangkok')::date;
    select coalesce(jsonb_agg(jsonb_build_object('row', row_no, 'why', 'no-staff ' || nick)), '[]'::jsonb) into v_bad from t_hand where code is null or user_id is null;
    delete from t_hand where code is null or user_id is null;
    select v_bad || coalesce(jsonb_agg(jsonb_build_object('row', row_no, 'why', 'bad-fee ' || fee_txt)), '[]'::jsonb) into v_bad
      from t_hand where regexp_replace(coalesce(fee_txt, ''), '[,฿[:space:]]', '', 'g') !~ '^[0-9]+([.][0-9]+)?$';
    delete from t_hand where regexp_replace(coalesce(fee_txt, ''), '[,฿[:space:]]', '', 'g') !~ '^[0-9]+([.][0-9]+)?$';
    -- แถวที่มีในระบบแล้วแต่ยอดไม่ตรงกับชีต: ไม่แก้ จดไว้ให้คนดู
    select v_bad || coalesce(jsonb_agg(jsonb_build_object('row', t.row_no, 'why', 'differs sheet=' || t.fee_txt || ' system=' || l.hand_fee)), '[]'::jsonb) into v_bad
      from t_hand t join arana_cs_private.legacy_daily_totals l on l.for_date = t.for_date and l.emp_code = t.code and l.seq = t.seq
     where l.hand_fee <> arana_cs_private.sheet_num(t.fee_txt);
    insert into arana_cs_private.legacy_daily_totals(for_date, emp_code, user_id, seq, hand_fee, source)
      select t.for_date, t.code, t.user_id, t.seq, arana_cs_private.sheet_num(t.fee_txt), 'ชีต Data2'
        from t_hand t
       where not exists (select 1 from arana_cs_private.legacy_daily_totals l where l.for_date = t.for_date and l.emp_code = t.code and l.seq = t.seq);
    get diagnostics v_added = row_count;
    drop table t_hand;
  else
    raise exception 'bad kind';
  end if;

  -- รีเฟรชข้อมูล ERP ที่ใช้จับคู่ HN ไม่ถี่กว่า 30 นาทีครั้ง (เรียกแบบไม่รอผล)
  if v_staged > 0 then
    select value::timestamptz into v_last_pull from arana_cs_private.app_config where key = 'sheet_ingest_last_erp_pull';
    if v_last_pull is null or v_last_pull < now() - interval '30 minutes' then
      perform arana_cs_private.erp_pull_call(array['service_commissions', 'customers']);
      insert into arana_cs_private.app_config(key, value) values ('sheet_ingest_last_erp_pull', now()::text)
      on conflict (key) do update set value = excluded.value;
    end if;
  end if;

  if v_staged > 0 or v_bills > 0 or v_added > 0 or jsonb_array_length(v_bad) > 0 then
    -- ปัญหาเดิมซ้ำ ๆ ไม่จดซ้ำ: จดเฉพาะเมื่อมีของใหม่ หรือรายการปัญหาเปลี่ยนจากครั้งล่าสุด
    if v_staged > 0 or v_bills > 0 or v_added > 0
       or v_bad is distinct from (select info->'bad' from arana_cs_private.sheet_ingest_log where kind = p_kind order by id desc limit 1) then
      insert into arana_cs_private.sheet_ingest_log(kind, info)
      values (p_kind, jsonb_build_object('staged', v_staged, 'bills', v_bills, 'hand_rows', v_added, 'bad', v_bad));
    end if;
  end if;
  return jsonb_build_object('ok', true, 'staged', v_staged, 'bills', v_bills, 'hand_rows', v_added, 'bad', jsonb_array_length(v_bad),
                            'max_row', (select max(row_no) from arana_cs_private.form_import_stage where row_no < 900000));
end $$;

revoke all on function arana_cs.sheet_ingest(text, text, jsonb) from public;
revoke all on function arana_cs.sheet_ingest_register(text) from public;
grant execute on function arana_cs.sheet_ingest(text, text, jsonb) to anon, authenticated;
grant execute on function arana_cs.sheet_ingest_register(text) to anon, authenticated;

-- ผู้ตรวจดูแถวจากชีตที่รับเข้าไม่ได้ (รายการล่าสุดของแต่ละชีต) — หน้าเทียบกับ ERP แสดงแถบเตือน
create or replace function arana_cs.sheet_ingest_problems(p_session_token text) returns jsonb
language plpgsql security definer set search_path to 'pg_catalog', 'arana_cs', 'arana_cs_private' as $$
declare v_actor record;
begin
  select * into v_actor from arana_cs_private.require_app_session(p_session_token);
  if not (v_actor.role = any(arana_cs_private.cs_compare_all_roles())) then return jsonb_build_object('form', '[]'::jsonb, 'hand', '[]'::jsonb); end if;
  return jsonb_build_object(
    'form', coalesce((select info->'bad' from arana_cs_private.sheet_ingest_log where kind = 'form' order by id desc limit 1), '[]'::jsonb),
    'hand', coalesce((select info->'bad' from arana_cs_private.sheet_ingest_log where kind = 'hand' order by id desc limit 1), '[]'::jsonb),
    'last_at', (select max(at) from arana_cs_private.sheet_ingest_log where kind in ('form', 'hand')));
end $$;
revoke all on function arana_cs.sheet_ingest_problems(text) from public;
grant execute on function arana_cs.sheet_ingest_problems(text) to anon, authenticated;
