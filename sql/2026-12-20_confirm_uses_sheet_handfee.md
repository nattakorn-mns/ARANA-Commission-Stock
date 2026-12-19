# 20/12/2569 — ยืนยันส่งยอดใช้ข้อมูลชีตถึง 25/12 (คุณออม "แก้ฐานข้อมูลได้")
รันบน Production (Arana - ERP, schema arana_cs / arana_cs_private) แล้ว 20/12

1. `arana_cs_private.daily_totals(p_user, p_branch, p_date)` — ช่อง fee:
   - p_date <= 2026-12-25 → ผลรวม `legacy_daily_totals.hand_fee` ของคนนั้นวันนั้น (นับเฉพาะสาขาประจำ `users.branch_id`)
   - หลังจากนั้น → ค่ามือรายเคส (`bill_services`) เหมือนเดิม
   เลือกทางเดียว ไม่บวกกัน (กันนับซ้ำถ้าพนักงานลองคีย์รายเคสก่อน 26/12)
2. `arana_cs.confirm_daily_summary` — วนสาขา: เพิ่มสาขาประจำของพนักงานเสมอ → วันไม่มียอดเลยก็กดยืนยันได้ (ส่งยอด 0)

ย้อนกลับ: daily_totals เดิม fee = coalesce(r.fee,0) ไม่มี join legacy · confirm เดิม loop มีแค่ `where exists (staff_daily_rows2 ...)`
หมายเหตุ: ช่องทาง tg_daily_summary ไม่มีห้องผูก + cron cs_notify_dispatch ปิด → กดยืนยันไม่มีข้อความเข้ากลุ่ม

# 20/12/2569 (รอบ 2) — สถานะเรื่องแจ้งแก้ไหลกลับทันที (คุณออม "ทำได้เลย")
- ใหม่ `arana_cs_private.sync_erp_report_status()` — อ่าน `public.cs_commission_reports` (join `cs_ref = erp_compare_reports.id`, kind erp_wrong) แล้วอัปเดต status/erp_status/erp_note เฉพาะแถวที่เปลี่ยน
- `arana_cs.erp_compare_data` — เรียกฟังก์ชันข้างบนทันทีหลัง require_role (ทุกครั้งที่เปิดหน้าเทียบ ทั้งแท็บค่าคอมและค่ามือ)
ย้อนกลับ: ลบบรรทัด `perform arana_cs_private.sync_erp_report_status();` ออกจาก erp_compare_data

# 20/12/2569 (รอบ 3) — ยอดอัพเซลส์ = "ยอดที่ได้" (คุณออม "แก้ฐานข้อมูลได้")
- `arana_cs_private.staff_daily_rows2` — แถวขาย: ถ้า sale_type = 'upsell' ใช้ `coalesce(nullif(commission_base,0), amount_paid)` แทน `amount_paid` · ขายเพิ่ม/ขายสินค้าเหมือนเดิม
  มีผลกับ: ยอดยืนยันส่งสรุป (daily_totals / confirm_daily_summary), ข้อความสรุปรายวัน (notify_build_staff_daily / addendum), day_end_unconfirmed
ย้อนกลับ: เปลี่ยนกลับเป็น `select s.created_by, s.sale_type, s.amount_paid, s.created_at`
