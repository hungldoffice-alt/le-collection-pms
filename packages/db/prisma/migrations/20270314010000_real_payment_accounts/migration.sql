-- 20/12/2026: hai tài khoản nhận tiền thật của Công ty TNHH Le Collection (anh Hưng cung cấp), dùng chung cho cả chuỗi.
--   Vietcombank, Chi nhánh Phú Quốc: 3213038999 (mặc định)
--   BIDV, Chi nhánh Phú Quốc:        8605308999
-- Thêm ở trạng thái TẮT: quản trị chuỗi bật (PATCH /payment-accounts/:id isActive=true) sau khi đã nối SePay / Casso
-- với đúng hai tài khoản này, để khoản khách chuyển được tự khớp. Khi còn tắt, VietQR dùng cấu hình cũ (VIETQR_*).
INSERT INTO "payment_accounts" ("id", "bank_code", "bank_bin", "account_no", "account_name", "memo_prefix", "property_id", "is_default", "is_active", "created_by")
VALUES
  (gen_random_uuid(), 'VCB',  '970436', '3213038999', 'CONG TY TNHH LE COLLECTION', 'LCVCB',  NULL, true,  false, 'migration'),
  (gen_random_uuid(), 'BIDV', '970418', '8605308999', 'CONG TY TNHH LE COLLECTION', 'LCBIDV', NULL, false, false, 'migration')
ON CONFLICT DO NOTHING;
