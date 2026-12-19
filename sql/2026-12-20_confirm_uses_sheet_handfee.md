# 20/12/2569 — ยืนยันส่งยอดใช้ข้อมูลชีตถึง 25/12 (คุณออม "แก้ฐานข้อมูลได้")
รันบน Production (Arana - ERP, schema arana_cs / arana_cs_private) แล้ว 20/12

1. `arana_cs_private.daily_totals(p_user, p_branch, p_date)` — ช่อง fee:
   - p_date <= 2026-12-25 → ผลรวม `legacy_daily_totals.hand_fee` ของคนนั้นวันนั้น (นับเฉพาะสาขาประจำ `users.branch_id`)
   - หลังจากนั้น → ค่ามือรายเคส (`bill_services`) เหมือนเดิม
   เลือกทางเดียว ไม่บวกกัน (กันนับซ้ำถ้าพนักงานลองคีย์รายเคสก่อน 26/12)
2. `arana_cs.confirm_daily_summary` — วนสาขา: เพิ่มสาขาประจำของพนักงานเสมอ → วันไม่มียอดเลยก็กดยืนยันได้ (ส่งยอด 0)

ย้อนกลับ: daily_totals เดิม fee = coalesce(r.fee,0) ไม่มี join legacy · confirm เดิม loop มีแค่ `where exists (staff_daily_rows2 ...)`
หมายเหตุ: ช่องทาง tg_daily_summary ไม่มีห้องผูก + cron cs_notify_dispatch ปิด → กดยืนยันไม่มีข้อความเข้ากลุ่ม
