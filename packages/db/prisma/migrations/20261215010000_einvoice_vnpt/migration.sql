-- Kết nối VNPT Invoice: mẫu số đăng ký trên VNPT theo cơ sở; theo dõi gửi hoá đơn cho khách qua email
ALTER TABLE "einvoice_series" ADD COLUMN "provider_pattern" TEXT;
ALTER TABLE "einvoice_series" ADD CONSTRAINT "einvoice_series_provider_chk" CHECK ("provider" IN ('DEMO', 'VNPT'));

ALTER TABLE "einvoices" ADD COLUMN "email_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "email_error" TEXT;

-- Hoá đơn VNPT: số do VNPT cấp ngay, mã của cơ quan thuế (MTT) xem trên cổng VNPT nên có thể chưa có trong PMS.
-- Mã được ghi bổ sung một lần (từ trống sang có), sau đó không đổi.
ALTER TABLE "einvoices" DROP CONSTRAINT "einvoices_issued_chk";
ALTER TABLE "einvoices" ADD CONSTRAINT "einvoices_issued_chk" CHECK ("status" NOT IN ('ISSUED', 'REPLACED') OR ("number" IS NOT NULL AND "issued_at" IS NOT NULL AND ("tax_authority_code" IS NOT NULL OR "provider" <> 'DEMO')));

CREATE OR REPLACE FUNCTION einvoice_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Không được xoá hoá đơn điện tử';
  END IF;
  IF OLD.status IN ('ISSUED', 'REPLACED') THEN
    IF NEW.net <> OLD.net OR NEW.vat <> OLD.vat OR NEW.total <> OLD.total OR NEW.number IS DISTINCT FROM OLD.number
       OR NEW.symbol <> OLD.symbol OR (OLD.tax_authority_code IS NOT NULL AND NEW.tax_authority_code IS DISTINCT FROM OLD.tax_authority_code)
       OR NEW.buyer_type <> OLD.buyer_type OR NEW.buyer_name IS DISTINCT FROM OLD.buyer_name OR NEW.buyer_company IS DISTINCT FROM OLD.buyer_company
       OR NEW.buyer_tax_code IS DISTINCT FROM OLD.buyer_tax_code OR NEW.buyer_address IS DISTINCT FROM OLD.buyer_address
       OR NEW.buyer_id_number IS DISTINCT FROM OLD.buyer_id_number OR NEW.buyer_passport IS DISTINCT FROM OLD.buyer_passport
       OR (OLD.status = 'REPLACED' AND NEW.status <> 'REPLACED') OR (OLD.status = 'ISSUED' AND NEW.status NOT IN ('ISSUED', 'REPLACED')) THEN
      RAISE EXCEPTION 'Hoá đơn % đã có mã của cơ quan thuế, chỉ được thay thế hoặc điều chỉnh bằng hoá đơn khác', OLD.symbol || '-' || OLD.number;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
