-- Phase 17: giá sàn theo hạng phòng (giá đã gồm phí phục vụ và VAT). NULL = không đặt sàn.
ALTER TABLE "room_types" ADD COLUMN "min_rate" BIGINT;
ALTER TABLE "room_types" ADD CONSTRAINT "room_types_min_rate_chk" CHECK ("min_rate" IS NULL OR "min_rate" >= 0);

-- Phase 18: kỳ kế toán đã khoá thì không ghi thêm phát sinh / khoản thu vào folio có ngày kinh doanh thuộc kỳ đó.
-- Chung một pháp nhân nên khoá kỳ áp dụng cho cả chuỗi (bảng accounting_periods theo tháng YYYY-MM).
CREATE OR REPLACE FUNCTION folio_period_open_guard() RETURNS trigger AS $$
DECLARE m text := to_char(NEW.business_date, 'YYYY-MM');
BEGIN
  IF EXISTS (SELECT 1 FROM accounting_periods WHERE month = m AND status = 'CLOSED') THEN
    RAISE EXCEPTION 'FOLIO_PERIOD_LOCKED: kỳ % đã khoá sổ, không ghi thêm vào folio ngày %', to_char(NEW.business_date, 'MM/YYYY'), to_char(NEW.business_date, 'DD/MM/YYYY') USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER folio_lines_period_open BEFORE INSERT ON "folio_lines" FOR EACH ROW EXECUTE FUNCTION folio_period_open_guard();
CREATE TRIGGER payments_period_open BEFORE INSERT ON "payments" FOR EACH ROW EXECUTE FUNCTION folio_period_open_guard();
