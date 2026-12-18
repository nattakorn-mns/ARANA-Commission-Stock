# 18/12/2026 — arana_cs.daily_handfee_compare: พนักงานเห็นเฉพาะของตัวเอง
ใช้กับฐาน ERP (xlhlyususzomwtlotbaf) แล้ว โดยคุณออมอนุมัติ "แก้ฐานข้อมูลได้" 18/12
- require_role เพิ่ม Frontdesk, OnlineSales
- v_all := role = any(arana_cs_private.cs_compare_all_roles())
- เพิ่ม `where v_all or k.uid = v_actor.user_id` ที่ select สุดท้าย
- คืนค่า 'scope' = 'all' | 'own'
ส่วนอื่นของฟังก์ชันเหมือนเดิมทุกบรรทัด (ดูตัวเต็มด้วย pg_get_functiondef)
