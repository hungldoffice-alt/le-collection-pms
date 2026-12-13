-- Phase 109-112: hoá đơn nội bộ xưởng nước / xưởng giặt sang cơ sở chị em, giá ngang bằng web trực tiếp với OTA và meta-search,
-- quy tắc thuế nhiều tầng theo bộ phận (phí phục vụ, TTĐB, VAT, phí thu hộ, chi hộ), hồ sơ khách hợp nhất (khoá nhận diện chuẩn hoá, sở thích).
-- allow-blocking: bảng guests trên máy chủ dưới 10.000 dòng (12/2026): thêm 4 chỉ mục và tính khoá nhận diện cho toàn bảng mất dưới 1 giây; folio_lines chỉ thêm cột có mặc định (không ghi lại bảng)
SET lock_timeout = '3s';

-- CreateEnum
CREATE TYPE "IcService" AS ENUM ('WATER_20L', 'LAUNDRY_PIECE');

-- CreateEnum
CREATE TYPE "IcInvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'VOID');

-- CreateEnum
CREATE TYPE "ParityAlertStatus" AS ENUM ('OPEN', 'ACKED', 'RESOLVED');

-- AlterTable
ALTER TABLE "folio_lines" ADD COLUMN     "excise" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "excise_bp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "levy" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "tax_rule_id" UUID,
ADD COLUMN     "vat_on_service_charge" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "guests" ADD COLUMN     "email_norm" TEXT,
ADD COLUMN     "id_number_norm" TEXT,
ADD COLUMN     "name_key" TEXT,
ADD COLUMN     "phone_e164" TEXT;

-- AlterTable
ALTER TABLE "linen_manifests" ADD COLUMN     "counterpart_property_id" TEXT;

-- AlterTable
ALTER TABLE "spa_appointments" ADD COLUMN     "guest_id" UUID;

-- CreateTable
CREATE TABLE "ic_service_rates" (
    "id" UUID NOT NULL,
    "provider_property_id" TEXT NOT NULL,
    "service" "IcService" NOT NULL,
    "item_key" TEXT NOT NULL DEFAULT '*',
    "unit_price" BIGINT NOT NULL,
    "receiver_dept" TEXT NOT NULL,
    "effective_from" DATE NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ic_service_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ic_invoices" (
    "id" UUID NOT NULL,
    "invoice_no" TEXT NOT NULL,
    "from_property_id" TEXT NOT NULL,
    "to_property_id" TEXT NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "status" "IcInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "is_inter_company" BOOLEAN NOT NULL DEFAULT true,
    "total" BIGINT NOT NULL DEFAULT 0,
    "gl_entry_id" UUID,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issued_at" TIMESTAMP(3),
    "issued_by" TEXT,
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "void_reason" TEXT,

    CONSTRAINT "ic_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ic_invoice_lines" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "service" "IcService" NOT NULL,
    "item_key" TEXT NOT NULL DEFAULT '*',
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "amount" BIGINT NOT NULL,
    "receiver_dept" TEXT NOT NULL,

    CONSTRAINT "ic_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ic_billed_sources" (
    "source_key" TEXT NOT NULL,
    "invoice_id" UUID NOT NULL,

    CONSTRAINT "ic_billed_sources_pkey" PRIMARY KEY ("source_key")
);

-- CreateTable
CREATE TABLE "ota_rate_observations" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_type_id" UUID NOT NULL,
    "stay_date" DATE NOT NULL,
    "channel" TEXT NOT NULL,
    "rate" BIGINT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "captured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "captured_by" TEXT,

    CONSTRAINT "ota_rate_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_parity_alerts" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_type_id" UUID NOT NULL,
    "stay_date" DATE NOT NULL,
    "channel" TEXT NOT NULL,
    "direct_rate" BIGINT NOT NULL,
    "ota_rate" BIGINT NOT NULL,
    "diff_bp" INTEGER NOT NULL,
    "status" "ParityAlertStatus" NOT NULL DEFAULT 'OPEN',
    "detected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),
    "ack_by" TEXT,
    "ack_at" TIMESTAMP(3),
    "ack_note" TEXT,

    CONSTRAINT "rate_parity_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meta_search_settings" (
    "property_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "cost_model" TEXT NOT NULL,
    "commission_bp" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meta_search_settings_pkey" PRIMARY KEY ("property_id","channel")
);

-- CreateTable
CREATE TABLE "meta_search_costs" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "cost_date" DATE NOT NULL,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "impressions" INTEGER,
    "cost" BIGINT NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meta_search_costs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "charge_tax_rules" (
    "id" UUID NOT NULL,
    "property_id" TEXT,
    "department" TEXT NOT NULL,
    "effective_from" DATE NOT NULL,
    "sc_mode" TEXT NOT NULL DEFAULT 'PROPERTY',
    "sc_bp" INTEGER,
    "vat_bp" INTEGER,
    "vat_base" TEXT NOT NULL DEFAULT 'TAX_ON_SERVICE_CHARGE',
    "excise_bp" INTEGER NOT NULL DEFAULT 0,
    "excise_base" TEXT NOT NULL DEFAULT 'TAX_ON_SERVICE_CHARGE',
    "levy_bp" INTEGER NOT NULL DEFAULT 0,
    "levy_per_unit" BIGINT NOT NULL DEFAULT 0,
    "pass_through" BOOLEAN NOT NULL DEFAULT false,
    "revenue_account" TEXT,
    "sc_account" TEXT NOT NULL DEFAULT '3388',
    "vat_account" TEXT NOT NULL DEFAULT '33311',
    "excise_account" TEXT NOT NULL DEFAULT '3332',
    "levy_account" TEXT NOT NULL DEFAULT '3339',
    "pass_through_account" TEXT NOT NULL DEFAULT '1388',
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retired_at" TIMESTAMP(3),
    "retired_by" TEXT,

    CONSTRAINT "charge_tax_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_preferences" (
    "id" UUID NOT NULL,
    "guest_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMP(3),
    "removed_by" TEXT,

    CONSTRAINT "guest_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ic_service_rates_provider_property_id_service_item_key_effe_key" ON "ic_service_rates"("provider_property_id", "service", "item_key", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "ic_invoices_invoice_no_key" ON "ic_invoices"("invoice_no");

-- CreateIndex
CREATE UNIQUE INDEX "ic_invoices_gl_entry_id_key" ON "ic_invoices"("gl_entry_id");

-- CreateIndex
CREATE INDEX "ic_invoices_from_property_id_period_from_idx" ON "ic_invoices"("from_property_id", "period_from");

-- CreateIndex
CREATE INDEX "ic_invoices_to_property_id_period_from_idx" ON "ic_invoices"("to_property_id", "period_from");

-- CreateIndex
CREATE INDEX "ic_invoice_lines_invoice_id_idx" ON "ic_invoice_lines"("invoice_id");

-- CreateIndex
CREATE INDEX "ic_billed_sources_invoice_id_idx" ON "ic_billed_sources"("invoice_id");

-- CreateIndex
CREATE INDEX "ota_rate_observations_property_id_stay_date_idx" ON "ota_rate_observations"("property_id", "stay_date");

-- CreateIndex
CREATE UNIQUE INDEX "ota_rate_observations_property_id_room_type_id_stay_date_ch_key" ON "ota_rate_observations"("property_id", "room_type_id", "stay_date", "channel");

-- CreateIndex
CREATE INDEX "rate_parity_alerts_property_id_status_idx" ON "rate_parity_alerts"("property_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "meta_search_costs_property_id_channel_cost_date_key" ON "meta_search_costs"("property_id", "channel", "cost_date");

-- CreateIndex
CREATE INDEX "charge_tax_rules_department_effective_from_idx" ON "charge_tax_rules"("department", "effective_from");

-- CreateIndex
CREATE INDEX "guest_preferences_guest_id_idx" ON "guest_preferences"("guest_id");

-- CreateIndex
CREATE INDEX "guests_phone_e164_idx" ON "guests"("phone_e164");

-- CreateIndex
CREATE INDEX "guests_email_norm_idx" ON "guests"("email_norm");

-- CreateIndex
CREATE INDEX "guests_id_number_norm_idx" ON "guests"("id_number_norm");

-- CreateIndex
CREATE INDEX "guests_name_key_idx" ON "guests"("name_key");

-- CreateIndex
CREATE INDEX "spa_appointments_guest_id_idx" ON "spa_appointments"("guest_id");

-- AddForeignKey
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_guest_fk" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ic_invoice_lines" ADD CONSTRAINT "ic_invoice_lines_invoice_fk" FOREIGN KEY ("invoice_id") REFERENCES "ic_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ic_billed_sources" ADD CONSTRAINT "ic_billed_sources_invoice_fk" FOREIGN KEY ("invoice_id") REFERENCES "ic_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_preferences" ADD CONSTRAINT "guest_preferences_guest_fk" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ------------------------------------------------------------------ Phase 109: ràng buộc hoá đơn nội bộ
ALTER TABLE "ic_service_rates" ADD CONSTRAINT "ic_service_rates_chk" CHECK ("unit_price" >= 0 AND "receiver_dept" IN ('ROOMS', 'FB', 'SPA', 'MINIBAR', 'OOD', 'AG', 'SM', 'POM', 'EWW') AND length("item_key") BETWEEN 1 AND 60);
ALTER TABLE "ic_invoices" ADD CONSTRAINT "ic_invoices_chk" CHECK ("is_inter_company" AND "from_property_id" <> "to_property_id" AND "period_from" <= "period_to" AND "total" >= 0);
ALTER TABLE "ic_invoice_lines" ADD CONSTRAINT "ic_invoice_lines_chk" CHECK ("quantity" > 0 AND "unit_price" >= 0 AND "amount" = "quantity" * "unit_price");
ALTER TABLE "linen_manifests" ADD CONSTRAINT "linen_manifests_ic_chk" CHECK ("counterpart_property_id" IS NULL OR "counterpart_property_id" <> "property_id");

-- Giá nội bộ không sửa, không xoá (hoá đơn đã lập dựa vào giá này); đổi giá = thêm giá mới có ngày hiệu lực
CREATE FUNCTION ic_rates_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'IC_RATE_IMMUTABLE: giá nội bộ không sửa, không xoá; thêm giá mới có ngày hiệu lực' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER ic_rates_guard BEFORE UPDATE OR DELETE ON "ic_service_rates" FOR EACH ROW EXECUTE FUNCTION ic_rates_guard();

-- Hoá đơn nội bộ: không xoá; nháp -> phát hành / huỷ; phát hành -> huỷ; đã huỷ là cuối. Sau nháp chỉ đổi được trạng thái huỷ.
CREATE FUNCTION ic_invoices_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IC_INVOICE_IMMUTABLE: hoá đơn nội bộ không xoá được; hãy huỷ' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.from_property_id <> OLD.from_property_id OR NEW.to_property_id <> OLD.to_property_id OR NEW.period_from <> OLD.period_from OR NEW.period_to <> OLD.period_to OR NEW.invoice_no <> OLD.invoice_no THEN
    RAISE EXCEPTION 'IC_INVOICE_IMMUTABLE: không đổi bên giao, bên nhận, kỳ hay số hoá đơn' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status = 'VOID' OR (OLD.status = 'ISSUED' AND NEW.status <> 'VOID')
     OR (OLD.status = 'ISSUED' AND (to_jsonb(NEW) - 'status' - 'voided_at' - 'voided_by' - 'void_reason') <> (to_jsonb(OLD) - 'status' - 'voided_at' - 'voided_by' - 'void_reason')) THEN
    RAISE EXCEPTION 'IC_INVOICE_IMMUTABLE: hoá đơn nội bộ đã phát hành / đã huỷ không sửa được' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ic_invoices_guard BEFORE UPDATE OR DELETE ON "ic_invoices" FOR EACH ROW EXECUTE FUNCTION ic_invoices_guard();

CREATE FUNCTION ic_invoice_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
  SELECT status INTO st FROM ic_invoices WHERE id = coalesce(NEW.invoice_id, OLD.invoice_id);
  IF st IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'IC_INVOICE_IMMUTABLE: chỉ sửa dòng của hoá đơn nội bộ còn nháp' USING ERRCODE = 'P0001';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
CREATE TRIGGER ic_invoice_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON "ic_invoice_lines" FOR EACH ROW EXECUTE FUNCTION ic_invoice_lines_guard();

-- ------------------------------------------------------------------ Phase 110: parity, meta-search
ALTER TABLE "ota_rate_observations" ADD CONSTRAINT "ota_rate_observations_chk" CHECK ("rate" > 0 AND "channel" IN ('BOOKING', 'AGODA', 'EXPEDIA', 'TRIP', 'TRAVELOKA', 'AIRBNB', 'OTHER') AND "source" IN ('MANUAL', 'CSV'));
ALTER TABLE "rate_parity_alerts" ADD CONSTRAINT "rate_parity_alerts_chk" CHECK ("direct_rate" > 0 AND "ota_rate" > 0);
-- mỗi (cơ sở, hạng, đêm, kênh) chỉ một cảnh báo chưa xong
CREATE UNIQUE INDEX "rate_parity_alerts_open_key" ON "rate_parity_alerts"("property_id", "room_type_id", "stay_date", "channel") WHERE "status" <> 'RESOLVED';
ALTER TABLE "meta_search_settings" ADD CONSTRAINT "meta_search_settings_chk" CHECK ("channel" IN ('GOOGLE_HOTEL_ADS', 'TRIPADVISOR_META') AND "cost_model" IN ('CPC', 'COMMISSION', 'FREE') AND "commission_bp" BETWEEN 0 AND 5000 AND ("cost_model" = 'COMMISSION' OR "commission_bp" = 0));
ALTER TABLE "meta_search_costs" ADD CONSTRAINT "meta_search_costs_chk" CHECK ("channel" IN ('GOOGLE_HOTEL_ADS', 'TRIPADVISOR_META') AND "clicks" >= 0 AND coalesce("impressions", 0) >= 0 AND "cost" >= 0 AND "source" IN ('MANUAL', 'CSV'));

-- ------------------------------------------------------------------ Phase 111: quy tắc thuế
ALTER TABLE "charge_tax_rules" ADD CONSTRAINT "charge_tax_rules_chk" CHECK (
  "sc_mode" IN ('PROPERTY', 'NONE', 'CUSTOM') AND (("sc_mode" = 'CUSTOM') = ("sc_bp" IS NOT NULL)) AND coalesce("sc_bp", 0) BETWEEN 0 AND 2000
  AND coalesce("vat_bp", 0) BETWEEN 0 AND 1000
  AND "vat_base" IN ('TAX_ON_SERVICE_CHARGE', 'BASE_AMOUNT') AND "excise_base" IN ('TAX_ON_SERVICE_CHARGE', 'BASE_AMOUNT')
  AND "excise_bp" BETWEEN 0 AND 7000 AND "levy_bp" BETWEEN 0 AND 2000 AND "levy_per_unit" >= 0
  AND (NOT "pass_through" OR ("excise_bp" = 0 AND "levy_bp" = 0 AND "levy_per_unit" = 0 AND "sc_mode" = 'NONE' AND coalesce("vat_bp", 0) = 0))
  AND "sc_account" ~ '^[0-9]{3,10}$' AND "vat_account" ~ '^[0-9]{3,10}$' AND "excise_account" ~ '^[0-9]{3,10}$' AND "levy_account" ~ '^[0-9]{3,10}$'
  AND "pass_through_account" ~ '^[0-9]{3,10}$' AND coalesce("revenue_account", '511') ~ '^[0-9]{3,10}$'
);
-- mỗi (cơ sở hoặc cả chuỗi, bộ phận, ngày hiệu lực) một quy tắc đang dùng
CREATE UNIQUE INDEX "charge_tax_rules_active_key" ON "charge_tax_rules"(coalesce("property_id", ''), "department", "effective_from") WHERE "retired_at" IS NULL;
-- NOT VALID: dòng cũ đều 0 (cột mới có mặc định), không quét lại bảng lớn
ALTER TABLE "folio_lines" ADD CONSTRAINT "folio_lines_excise_chk" CHECK ("excise_bp" BETWEEN 0 AND 7000) NOT VALID;

-- Quy tắc thuế đã ghi không sửa, không xoá (dòng folio trỏ tới); chỉ được ngừng dùng một lần
CREATE FUNCTION charge_tax_rules_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.retired_at IS NOT NULL OR NEW.retired_at IS NULL
     OR (to_jsonb(NEW) - 'retired_at' - 'retired_by') <> (to_jsonb(OLD) - 'retired_at' - 'retired_by') THEN
    RAISE EXCEPTION 'TAX_RULE_IMMUTABLE: quy tắc thuế không sửa, không xoá; thêm quy tắc mới có ngày hiệu lực sau hoặc ngừng dùng quy tắc này' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER charge_tax_rules_guard BEFORE UPDATE OR DELETE ON "charge_tax_rules" FOR EACH ROW EXECUTE FUNCTION charge_tax_rules_guard();

-- ------------------------------------------------------------------ Phase 112: khoá nhận diện khách (một nguồn tính duy nhất trong CSDL)
-- Điện thoại về E.164: giữ mã nước nếu có "+" hoặc "00"; số Việt Nam 0xxxxxxxxx / 84xxxxxxxxx / 9 số di động bỏ số 0 -> +84...; còn lại không đoán
CREATE FUNCTION lc_phone_e164(p text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE s text; d text;
BEGIN
  IF p IS NULL THEN RETURN NULL; END IF;
  s := btrim(p);
  d := regexp_replace(s, '\D', '', 'g');
  IF d = '' THEN RETURN NULL; END IF;
  IF left(s, 1) = '+' THEN
    NULL;
  ELSIF left(d, 2) = '00' THEN
    d := substr(d, 3);
  ELSIF left(d, 2) = '84' AND length(d) IN (11, 12) THEN
    NULL;
  ELSIF left(d, 1) = '0' AND length(d) IN (10, 11) THEN
    d := '84' || substr(d, 2);
  ELSIF length(d) = 9 AND left(d, 1) IN ('3', '5', '7', '8', '9') THEN
    d := '84' || d;
  ELSE
    RETURN NULL;
  END IF;
  IF left(d, 3) = '840' THEN d := '84' || substr(d, 4); END IF;
  IF length(d) < 8 OR length(d) > 15 THEN RETURN NULL; END IF;
  RETURN '+' || d;
END $$;

CREATE FUNCTION lc_email_norm(e text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN lower(btrim(e)) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN lower(btrim(e)) END
$$;

CREATE FUNCTION lc_id_norm(i text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT nullif(upper(regexp_replace(coalesce(i, ''), '[[:space:].\-/]', '', 'g')), '')
$$;

-- Họ tên bỏ dấu, viết thường, các chữ xếp theo thứ tự: "Nguyễn Văn Hùng", "NGUYEN VAN HUNG", "Hung Nguyen Van" cùng một khoá
CREATE FUNCTION lc_name_key(n text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT nullif(array_to_string(array(
    SELECT t FROM unnest(regexp_split_to_array(btrim(regexp_replace(lower(unaccent(coalesce(n, ''))), '[^a-z0-9]+', ' ', 'g')), ' ')) AS t
     WHERE t <> '' ORDER BY t COLLATE "C"), ' '), '')
$$;

CREATE FUNCTION guests_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.phone_e164 := lc_phone_e164(NEW.phone);
  NEW.email_norm := lc_email_norm(NEW.email);
  NEW.id_number_norm := lc_id_norm(NEW.id_number);
  NEW.name_key := lc_name_key(NEW.full_name);
  RETURN NEW;
END $$;
CREATE TRIGGER guests_identity BEFORE INSERT OR UPDATE OF phone, email, id_number, full_name ON "guests" FOR EACH ROW EXECUTE FUNCTION guests_identity();

UPDATE "guests" SET "phone_e164" = lc_phone_e164("phone"), "email_norm" = lc_email_norm("email"), "id_number_norm" = lc_id_norm("id_number"), "name_key" = lc_name_key("full_name");

-- Khách đang ở đặt lịch spa: gắn hồ sơ theo đặt phòng
UPDATE "spa_appointments" a SET "guest_id" = r."guest_id" FROM "reservations" r WHERE r."id" = a."reservation_id" AND a."guest_id" IS NULL;

ALTER TABLE "guest_preferences" ADD CONSTRAINT "guest_preferences_chk" CHECK ("category" IN ('ALLERGY', 'DIET', 'PILLOW', 'BED', 'ROOM', 'AMENITY', 'OTHER') AND length(btrim("value")) BETWEEN 1 AND 120 AND coalesce(length("note"), 0) <= 300);

-- Sở thích: không sửa nội dung (xoá = đánh dấu); được chuyển sang hồ sơ giữ lại khi gộp, được xoá hẳn khi khách yêu cầu xoá dữ liệu
CREATE FUNCTION guest_preferences_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.category <> OLD.category OR NEW.value <> OLD.value OR NEW.note IS DISTINCT FROM OLD.note OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at
     OR (OLD.removed_at IS NOT NULL AND NEW.removed_at IS DISTINCT FROM OLD.removed_at) THEN
    RAISE EXCEPTION 'GUEST_PREFERENCE_IMMUTABLE: không sửa sở thích đã ghi; xoá rồi thêm mới' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guest_preferences_guard BEFORE UPDATE ON "guest_preferences" FOR EACH ROW EXECUTE FUNCTION guest_preferences_guard();
