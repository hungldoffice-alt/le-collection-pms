-- Thông tin pháp nhân theo Giấy chứng nhận đăng ký doanh nghiệp (một pháp nhân cho cả chuỗi)
ALTER TABLE "company_profile"
  ADD COLUMN "name_en" TEXT,
  ADD COLUMN "short_name" TEXT,
  ADD COLUMN "website" TEXT,
  ADD COLUMN "legal_rep" TEXT,
  ADD COLUMN "legal_rep_title" TEXT,
  ADD COLUMN "charter_capital" BIGINT,
  ADD COLUMN "reg_authority" TEXT,
  ADD COLUMN "reg_first_date" DATE,
  ADD COLUMN "reg_change_no" INTEGER,
  ADD COLUMN "reg_change_date" DATE;

-- Điền theo GCN ĐKDN của Công ty TNHH Le Collection (MST 1702335369), chỉ khi hồ sơ đúng MST này và ô còn trống
UPDATE "company_profile" SET
  "name_en"         = COALESCE("name_en", 'LE COLLECTION LIMITED LIABILITY COMPANY'),
  "short_name"      = COALESCE("short_name", 'LE COLLECTION CO., LTD'),
  "legal_rep"       = COALESCE("legal_rep", 'Lê Duy Hưng'),
  "legal_rep_title" = COALESCE("legal_rep_title", 'Giám đốc'),
  "charter_capital" = COALESCE("charter_capital", 3000000000),
  "reg_authority"   = COALESCE("reg_authority", 'Phòng Doanh nghiệp - Hợp tác đầu tư, Sở Tài chính tỉnh An Giang'),
  "reg_first_date"  = COALESCE("reg_first_date", DATE '2025-09-10'),
  "reg_change_no"   = COALESCE("reg_change_no", 1),
  "reg_change_date" = COALESCE("reg_change_date", DATE '2025-12-29')
WHERE "id" = 'company' AND "tax_code" = '1702335369';
