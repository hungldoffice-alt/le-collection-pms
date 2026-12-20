-- 20/12/2026: đồng bộ kiến trúc theo yêu cầu của anh HungLD
--  (2) tổng tiền đặt phòng tách tiền thuần / phí phục vụ / VAT / thuế khác, tự cộng từ các dòng folio đã ghi
--  (3) tài khoản nhận VietQR theo ngân hàng (VCB, BIDV) + nhật ký webhook chống gạch nợ hai lần theo (ngân hàng, mã giao dịch)
--  (5) khuyến mãi: khoảng thời gian được dùng mã + áp cho nhiều cơ sở

-- ---------------------------------------------------------------- (3) tài khoản nhận tiền
CREATE TABLE "payment_accounts" (
  "id"           UUID PRIMARY KEY,
  "bank_code"    TEXT NOT NULL,
  "bank_bin"     TEXT NOT NULL,
  "account_no"   TEXT NOT NULL,
  "account_name" TEXT NOT NULL,
  "memo_prefix"  TEXT NOT NULL,
  "property_id"  TEXT,
  "is_default"   BOOLEAN NOT NULL DEFAULT false,
  "is_active"    BOOLEAN NOT NULL DEFAULT true,
  "created_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by"   TEXT,
  CONSTRAINT "payment_accounts_bank_code_chk" CHECK ("bank_code" ~ '^[A-Z]{2,10}$'),
  -- mã BIN chuẩn NAPAS của ngân hàng đã biết; ngân hàng khác chỉ cần 6 số
  CONSTRAINT "payment_accounts_bin_chk" CHECK (
    "bank_bin" ~ '^[0-9]{6}$'
    AND ("bank_code" <> 'VCB'  OR "bank_bin" = '970436')
    AND ("bank_code" <> 'BIDV' OR "bank_bin" = '970418')
    AND ("bank_code" <> 'MB'   OR "bank_bin" = '970422')),
  CONSTRAINT "payment_accounts_account_no_chk" CHECK ("account_no" ~ '^[0-9]{6,19}$'),
  -- tiền tố nội dung chuyển khoản: LC + 2-6 chữ (LCVCB, LCBIDV), không chứa số để tách mã chắc chắn
  CONSTRAINT "payment_accounts_memo_prefix_chk" CHECK ("memo_prefix" ~ '^LC[A-Z]{2,6}$')
);
CREATE UNIQUE INDEX "payment_accounts_bank_code_account_no_key" ON "payment_accounts"("bank_code", "account_no");
CREATE UNIQUE INDEX "payment_accounts_memo_prefix_key" ON "payment_accounts"("memo_prefix");
-- mỗi cơ sở (hoặc toàn chuỗi khi property_id trống) chỉ có một tài khoản mặc định đang dùng
CREATE UNIQUE INDEX "payment_accounts_one_default" ON "payment_accounts"(COALESCE("property_id", '*')) WHERE "is_default" AND "is_active";
CREATE INDEX "payment_accounts_property_id_idx" ON "payment_accounts"("property_id");
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_requests" ADD COLUMN "payment_account_id" UUID;
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_payment_account_id_fkey" FOREIGN KEY ("payment_account_id") REFERENCES "payment_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_requests" ADD COLUMN "bank_code" TEXT;
CREATE INDEX "payment_requests_payment_account_id_idx" ON "payment_requests"("payment_account_id");

-- ---------------------------------------------------------------- (3) nhật ký webhook
-- Một dòng cho mỗi giao dịch ngân hàng: UNIQUE(bank_code, bank_transaction_id) chặn gạch nợ hai lần,
-- kể cả khi cùng một giao dịch đến từ hai nhà cung cấp (SePay và Casso cùng nối một tài khoản).
CREATE TABLE "payment_webhook_logs" (
  "id"                  UUID PRIMARY KEY,
  "provider"            TEXT NOT NULL,
  "bank_code"           TEXT NOT NULL,
  "bank_transaction_id" TEXT NOT NULL,
  "amount"              BIGINT NOT NULL,
  "payment_ref"         TEXT,
  "booking_code"        TEXT,
  "outcome"             TEXT NOT NULL DEFAULT 'PROCESSING',
  "bank_tx_id"          UUID,
  "payload"             JSONB NOT NULL,
  "attempts"            INTEGER NOT NULL DEFAULT 1,
  "first_received_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_received_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "payment_webhook_logs_bank_code_bank_transaction_id_key" ON "payment_webhook_logs"("bank_code", "bank_transaction_id");
CREATE INDEX "payment_webhook_logs_booking_code_idx" ON "payment_webhook_logs"("booking_code");
CREATE INDEX "payment_webhook_logs_bank_tx_id_idx" ON "payment_webhook_logs"("bank_tx_id");
ALTER TABLE "payment_webhook_logs" ADD CONSTRAINT "payment_webhook_logs_bank_tx_id_fkey" FOREIGN KEY ("bank_tx_id") REFERENCES "bank_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- payload gốc là chứng từ: không sửa, không xoá (chỉ cập nhật kết quả / số lần gọi lại)
CREATE OR REPLACE FUNCTION payment_webhook_logs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Nhật ký webhook không được xoá'; END IF;
  IF NEW."payload" IS DISTINCT FROM OLD."payload" OR NEW."bank_code" IS DISTINCT FROM OLD."bank_code"
     OR NEW."bank_transaction_id" IS DISTINCT FROM OLD."bank_transaction_id" OR NEW."amount" IS DISTINCT FROM OLD."amount" THEN
    RAISE EXCEPTION 'Không được sửa nội dung gốc của nhật ký webhook';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_webhook_logs_guard BEFORE UPDATE OR DELETE ON "payment_webhook_logs" FOR EACH ROW EXECUTE FUNCTION payment_webhook_logs_guard();

-- ---------------------------------------------------------------- (2) tổng tiền đặt phòng tách thuế
-- Bảng 1-1 với reservations (không khoá dòng reservations khi ghi folio). Luôn bằng tổng các dòng folio
-- của mọi folio thuộc đặt phòng: total = subtotal + service_charge + vat + other_tax (TTĐB + phí thu hộ).
CREATE TABLE "reservation_amounts" (
  "reservation_id"     UUID PRIMARY KEY,
  "subtotal_vnd"       BIGINT NOT NULL DEFAULT 0,
  "service_charge_vnd" BIGINT NOT NULL DEFAULT 0,
  "vat_vnd"            BIGINT NOT NULL DEFAULT 0,
  "other_tax_vnd"      BIGINT NOT NULL DEFAULT 0,
  "total_vnd"          BIGINT NOT NULL DEFAULT 0,
  "vat_8_net_vnd"      BIGINT NOT NULL DEFAULT 0,
  "vat_10_net_vnd"     BIGINT NOT NULL DEFAULT 0,
  "updated_at"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "reservation_amounts_sum_chk" CHECK ("total_vnd" = "subtotal_vnd" + "service_charge_vnd" + "vat_vnd" + "other_tax_vnd")
);

ALTER TABLE "reservation_amounts" ADD CONSTRAINT "reservation_amounts_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION reservation_amounts_recalc(p_reservation UUID) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_reservation IS NULL THEN RETURN; END IF;
  INSERT INTO "reservation_amounts" AS a ("reservation_id", "subtotal_vnd", "service_charge_vnd", "vat_vnd", "other_tax_vnd", "total_vnd", "vat_8_net_vnd", "vat_10_net_vnd", "updated_at")
  SELECT p_reservation,
         COALESCE(SUM(l."net"), 0), COALESCE(SUM(l."service_charge"), 0), COALESCE(SUM(l."vat"), 0),
         COALESCE(SUM(l."excise" + l."levy"), 0), COALESCE(SUM(l."gross"), 0),
         COALESCE(SUM(l."net" + l."service_charge") FILTER (WHERE l."vat_bp" = 800), 0),
         COALESCE(SUM(l."net" + l."service_charge") FILTER (WHERE l."vat_bp" = 1000), 0),
         CURRENT_TIMESTAMP
  FROM "folio_lines" l JOIN "folios" f ON f."id" = l."folio_id"
  WHERE f."reservation_id" = p_reservation
  ON CONFLICT ("reservation_id") DO UPDATE SET
    "subtotal_vnd" = EXCLUDED."subtotal_vnd", "service_charge_vnd" = EXCLUDED."service_charge_vnd",
    "vat_vnd" = EXCLUDED."vat_vnd", "other_tax_vnd" = EXCLUDED."other_tax_vnd", "total_vnd" = EXCLUDED."total_vnd",
    "vat_8_net_vnd" = EXCLUDED."vat_8_net_vnd", "vat_10_net_vnd" = EXCLUDED."vat_10_net_vnd", "updated_at" = CURRENT_TIMESTAMP;
END $$;

CREATE OR REPLACE FUNCTION reservation_amounts_from_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM reservation_amounts_recalc((SELECT "reservation_id" FROM "folios" WHERE "id" = OLD."folio_id"));
  END IF;
  IF TG_OP <> 'DELETE' AND (TG_OP = 'INSERT' OR NEW."folio_id" IS DISTINCT FROM OLD."folio_id") THEN
    PERFORM reservation_amounts_recalc((SELECT "reservation_id" FROM "folios" WHERE "id" = NEW."folio_id"));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER folio_lines_reservation_amounts AFTER INSERT OR UPDATE OR DELETE ON "folio_lines"
  FOR EACH ROW EXECUTE FUNCTION reservation_amounts_from_line();

CREATE OR REPLACE FUNCTION reservation_amounts_from_folio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM reservation_amounts_recalc(OLD."reservation_id");
  PERFORM reservation_amounts_recalc(NEW."reservation_id");
  RETURN NULL;
END $$;
CREATE TRIGGER folios_reservation_amounts AFTER UPDATE OF "reservation_id" ON "folios"
  FOR EACH ROW WHEN (OLD."reservation_id" IS DISTINCT FROM NEW."reservation_id") EXECUTE FUNCTION reservation_amounts_from_folio();

-- số liệu cũ
INSERT INTO "reservation_amounts" ("reservation_id") SELECT "id" FROM "reservations" ON CONFLICT DO NOTHING;
SELECT reservation_amounts_recalc(r."id") FROM (SELECT DISTINCT f."reservation_id" AS id FROM "folios" f WHERE f."reservation_id" IS NOT NULL) r;

-- ---------------------------------------------------------------- (5) khuyến mãi
-- valid_from / valid_to: khoảng thời gian được NHẬP mã (khác stay_from / stay_to là khoảng ngày ở)
-- applicable_property_ids: các cơ sở khác cũng dùng được mã này (cơ sở tạo mã luôn được)
ALTER TABLE "rate_promotions" ADD COLUMN "valid_from" TIMESTAMP(3);
ALTER TABLE "rate_promotions" ADD COLUMN "valid_to" TIMESTAMP(3);
ALTER TABLE "rate_promotions" ADD COLUMN "applicable_property_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "rate_promotions" ADD CONSTRAINT "rate_promotions_valid_window_chk" CHECK ("valid_from" IS NULL OR "valid_to" IS NULL OR "valid_to" > "valid_from");
