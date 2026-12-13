/**
 * ARANA CLINIC — Supabase Config
 * ค่าตรงนี้เป็น "anon public key" ปลอดภัยที่จะเปิดเผยในโค้ดฝั่งเว็บได้
 * (ห้ามนำ "service_role key" มาใส่ในไฟล์นี้เด็ดขาด)
 */
const SUPABASE_URL = 'https://xlhlyususzomwtlotbaf.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhsaGx5dXN1c3pvbXd0bG90YmFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk4ODEzNjEsImV4cCI6MjEwNTQ1NzM2MX0.-mHr0VIcBTX5vUVSdpS3PiGhYRc_oGng3Qx7zCoMJQI';
// (คุณออม 12/2569) ระบบย้ายมาอยู่ในฐานข้อมูล ERP แล้ว — ข้อมูลของ Commission & Stock อยู่ในห้อง arana_cs
const CS_DB_SCHEMA = 'arana_cs';
