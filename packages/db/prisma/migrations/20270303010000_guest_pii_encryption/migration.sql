SET lock_timeout = '3s';
-- Mã hoá số giấy tờ của khách trong CSDL (Nghị định 13/2023). Ứng dụng mã hoá AES-256-GCM (packages/db/src/pii.ts) trước khi ghi:
-- guests.id_number, stay_occupants.id_number lưu dạng 'pii1:...'; id_number_norm là chỉ mục mù HMAC-SHA256 (64 hex) do ứng dụng tính.
-- Dữ liệu cũ (chữ thường) được API mã hoá lại khi khởi động (PiiBackfillService), chạy lại được, theo lô.

-- 1. Chỉ mục mù cho người ở cùng (để biết số giấy tờ có đổi hay không, vì bản mã đổi mỗi lần ghi)
ALTER TABLE "stay_occupants" ADD COLUMN "id_number_norm" TEXT;
DROP INDEX IF EXISTS "stay_occupants_id_number_idx";
CREATE INDEX "stay_occupants_id_number_norm_idx" ON "stay_occupants"("id_number_norm");
DROP INDEX IF EXISTS "guests_id_number_idx";

-- 2. CSDL không còn tự tính id_number_norm từ id_number (id_number giờ là bản mã). Xoá số thì xoá luôn chỉ mục.
CREATE OR REPLACE FUNCTION guests_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.phone_e164 := lc_phone_e164(NEW.phone);
  NEW.email_norm := lc_email_norm(NEW.email);
  IF NEW.id_number IS NULL THEN
    NEW.id_number_norm := NULL;
  END IF;
  NEW.name_key := lc_name_key(NEW.full_name);
  RETURN NEW;
END $$;

CREATE FUNCTION stay_occupants_id_norm_clear() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id_number IS NULL THEN
    NEW.id_number_norm := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stay_occupants_id_norm_clear BEFORE INSERT OR UPDATE OF id_number ON "stay_occupants" FOR EACH ROW EXECUTE FUNCTION stay_occupants_id_norm_clear();

-- 3. Dấu "đã xác minh giấy tờ": so theo chỉ mục mù (bản mã đổi mỗi lần ghi dù số không đổi). Khi chuyển đổi dữ liệu cũ
--    (lc.pii_backfill = on) không đóng dấu lại.
CREATE OR REPLACE FUNCTION id_verified_stamp() RETURNS trigger AS $$
BEGIN
  IF current_setting('lc.pii_backfill', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF NEW.id_number IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.id_number_norm IS DISTINCT FROM OLD.id_number_norm
      OR (NEW.id_number_norm IS NULL AND NEW.id_number IS DISTINCT FROM OLD.id_number)) THEN
    NEW.id_verified_at := now();
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS guests_id_verified ON "guests";
DROP TRIGGER IF EXISTS stay_occupants_id_verified ON "stay_occupants";
CREATE TRIGGER guests_id_verified BEFORE INSERT OR UPDATE OF id_number, id_number_norm ON "guests" FOR EACH ROW EXECUTE FUNCTION id_verified_stamp();
CREATE TRIGGER stay_occupants_id_verified BEFORE INSERT OR UPDATE OF id_number, id_number_norm ON "stay_occupants" FOR EACH ROW EXECUTE FUNCTION id_verified_stamp();

-- 4. Lượt áp mã khuyến mãi (chỉ thêm): cho phép đúng một lần đổi id_number_norm từ chuẩn hoá chữ thường cũ sang chỉ mục mù
CREATE OR REPLACE FUNCTION promo_redemptions_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'APPEND_ONLY: Lượt áp mã khuyến mãi không xoá được';
  END IF;
  IF NEW."promotion_id" <> OLD."promotion_id" OR NEW."reservation_id" <> OLD."reservation_id" OR NEW."guest_id" <> OLD."guest_id"
     OR NEW."phone_e164" IS DISTINCT FROM OLD."phone_e164"
     OR (NEW."id_number_norm" IS DISTINCT FROM OLD."id_number_norm"
         AND NOT (OLD."id_number_norm" IS NOT NULL AND OLD."id_number_norm" !~ '^[0-9a-f]{64}$'
                  AND NEW."id_number_norm" IS NOT NULL AND NEW."id_number_norm" ~ '^[0-9a-f]{64}$'))
     OR NEW."created_at" <> OLD."created_at"
     OR (OLD."flagged_at" IS NOT NULL AND (NEW."flagged_at" IS DISTINCT FROM OLD."flagged_at" OR NEW."flag_reason" IS DISTINCT FROM OLD."flag_reason")) THEN
    RAISE EXCEPTION 'APPEND_ONLY: Lượt áp mã khuyến mãi chỉ được đánh dấu trùng danh tính một lần, không sửa nội dung';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- 5. Chặn ghi chữ thường từ nay về sau (NOT VALID: dòng cũ chưa bị kiểm cho tới khi được mã hoá lại hoặc sửa)
ALTER TABLE "guests" ADD CONSTRAINT "guests_id_number_encrypted_chk" CHECK ("id_number" IS NULL OR "id_number" LIKE 'pii1:%') NOT VALID;
ALTER TABLE "guests" ADD CONSTRAINT "guests_id_number_norm_hmac_chk" CHECK ("id_number_norm" IS NULL OR "id_number_norm" ~ '^[0-9a-f]{64}$') NOT VALID;
ALTER TABLE "stay_occupants" ADD CONSTRAINT "stay_occupants_id_number_encrypted_chk" CHECK ("id_number" IS NULL OR "id_number" LIKE 'pii1:%') NOT VALID;
ALTER TABLE "stay_occupants" ADD CONSTRAINT "stay_occupants_id_number_norm_hmac_chk" CHECK ("id_number_norm" IS NULL OR "id_number_norm" ~ '^[0-9a-f]{64}$') NOT VALID;
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_id_number_norm_hmac_chk" CHECK ("id_number_norm" IS NULL OR "id_number_norm" ~ '^[0-9a-f]{64}$') NOT VALID;
