# 19/12/2569 — ค่ามือรวมรายวันจากชีต ให้พนักงานเห็นของตัวเองในผลงานของฉัน (คุณออม)

เหตุ: นอม (BC) ส่งค่ามือทางชีต แต่หน้าผลงานของฉันขึ้น 0 เคส เพราะหน้านั้นนับเฉพาะค่ามือรายเคสในระบบใหม่
ส่วนยอดจากชีตเก็บเป็นยอดรวมรายวันใน arana_cs_private.legacy_daily_totals ซึ่งพนักงานอ่านไม่ได้

แก้: เพิ่มฟังก์ชันอ่านอย่างเดียว คืนเฉพาะของเจ้าของ session (ใช้กับฐาน ERP แล้ว 19/12)

```sql
create or replace function arana_cs.my_legacy_handfee(p_session_token text)
returns jsonb language plpgsql security definer
set search_path to 'pg_catalog','arana_cs','arana_cs_private','extensions'
as $fn$
declare v_actor record;
begin
  select * into v_actor from arana_cs_private.require_app_session(p_session_token);
  return coalesce((select jsonb_agg(jsonb_build_object('date', x.for_date, 'fee', x.fee) order by x.for_date)
    from (select l.for_date, sum(l.hand_fee) fee from arana_cs_private.legacy_daily_totals l
           where l.user_id = v_actor.user_id group by l.for_date having sum(l.hand_fee) > 0) x), '[]'::jsonb);
end $fn$;
revoke all on function arana_cs.my_legacy_handfee(text) from public;
grant execute on function arana_cs.my_legacy_handfee(text) to anon, authenticated, service_role;
```
