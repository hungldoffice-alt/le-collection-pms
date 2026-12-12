-- Phase 117-120: đóng kênh OTA hoa hồng cao khi công suất cao, rủi ro không đến + xác nhận lại + thứ tự chuyển khách sang cơ sở chị em,
-- kiểm định chất lượng thương hiệu + phiếu khắc phục (CAPA), bản tin thời tiết / giao thông và hồ sơ thiệt hại gián đoạn kinh doanh.
-- allow-blocking: booking_sources, properties, reservations trên máy chủ dưới 5.000 dòng (12/2026): thêm cột có mặc định hằng (chỉ đổi danh mục, không ghi lại bảng)
SET lock_timeout = '3s';

-- CreateEnum
CREATE TYPE "ThrottleAction" AS ENUM ('CLOSE', 'MIN_STAY');

-- CreateEnum
CREATE TYPE "ChannelClosureStatus" AS ENUM ('OPEN', 'LIFTED');

-- CreateEnum
CREATE TYPE "NoShowTier" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "ReconfirmStatus" AS ENUM ('PENDING', 'CONFIRMED', 'NO_RESPONSE');

-- CreateEnum
CREATE TYPE "QaAuditStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- CreateEnum
CREATE TYPE "CapaSeverity" AS ENUM ('CRITICAL', 'MAJOR', 'MINOR');

-- CreateEnum
CREATE TYPE "CapaStatus" AS ENUM ('OPEN', 'RESOLVED', 'VERIFIED');

-- CreateEnum
CREATE TYPE "DisruptionKind" AS ENUM ('TYPHOON_ALERT', 'FERRY_SUSPENSION', 'FLIGHT_SUSPENSION', 'GRID_OUTAGE', 'OTHER');

-- AlterEnum
ALTER TYPE "MediaCategory" ADD VALUE 'QA';

-- AlterEnum
ALTER TYPE "MessageKind" ADD VALUE 'RECONFIRM_REQUEST';

-- AlterTable
ALTER TABLE "booking_sources" ADD COLUMN     "commission_bp" INTEGER;

-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "cluster" TEXT;

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "channel_leak" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "walked_to_property_id" TEXT;

-- CreateTable
CREATE TABLE "channel_throttle_rules" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "occupancy_pct" INTEGER NOT NULL,
    "min_commission_bp" INTEGER NOT NULL,
    "action" "ThrottleAction" NOT NULL,
    "min_stay" INTEGER,
    "horizon_days" INTEGER NOT NULL DEFAULT 90,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deactivated_by" TEXT,
    "deactivated_at" TIMESTAMP(3),

    CONSTRAINT "channel_throttle_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_closures" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "rule_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "stay_date" DATE NOT NULL,
    "action" "ThrottleAction" NOT NULL,
    "min_stay" INTEGER,
    "commission_bp" INTEGER NOT NULL,
    "threshold_pct" INTEGER NOT NULL,
    "occupancy_pct" INTEGER NOT NULL,
    "status" "ChannelClosureStatus" NOT NULL DEFAULT 'OPEN',
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lifted_at" TIMESTAMP(3),
    "lift_occupancy_pct" INTEGER,
    "applied_at" TIMESTAMP(3),
    "applied_by" TEXT,
    "lift_applied_at" TIMESTAMP(3),
    "lift_applied_by" TEXT,

    CONSTRAINT "channel_closures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reservation_reconfirmations" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "check_in" DATE NOT NULL,
    "tier" "NoShowTier" NOT NULL,
    "score" INTEGER NOT NULL,
    "factors" JSONB NOT NULL DEFAULT '[]',
    "status" "ReconfirmStatus" NOT NULL DEFAULT 'PENDING',
    "prompted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome_at" TIMESTAMP(3),
    "outcome_by" TEXT,
    "note" TEXT,

    CONSTRAINT "reservation_reconfirmations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "walk_priorities" (
    "property_id" TEXT NOT NULL,
    "sister_property_id" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "note" TEXT,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "walk_priorities_pkey" PRIMARY KEY ("property_id","sister_property_id")
);

-- CreateTable
CREATE TABLE "qa_templates" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qa_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qa_template_items" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "zone" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 1,
    "photo_required" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "qa_template_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qa_audits" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "template_id" UUID NOT NULL,
    "audit_date" DATE NOT NULL,
    "auditor" TEXT NOT NULL,
    "status" "QaAuditStatus" NOT NULL DEFAULT 'DRAFT',
    "score" DECIMAL(5,2),
    "zone_scores" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMP(3),

    CONSTRAINT "qa_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qa_audit_items" (
    "id" UUID NOT NULL,
    "audit_id" UUID NOT NULL,
    "template_item_id" UUID NOT NULL,
    "zone" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "weight" INTEGER NOT NULL,
    "photo_required" BOOLEAN NOT NULL,
    "score" INTEGER,
    "not_applicable" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "photo_id" UUID,

    CONSTRAINT "qa_audit_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capa_actions" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "audit_id" UUID NOT NULL,
    "audit_item_id" UUID NOT NULL,
    "zone" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "finding" TEXT,
    "score" INTEGER NOT NULL,
    "severity" "CapaSeverity" NOT NULL,
    "due_date" DATE NOT NULL,
    "status" "CapaStatus" NOT NULL DEFAULT 'OPEN',
    "root_cause" TEXT,
    "corrective_action" TEXT,
    "preventive_action" TEXT,
    "evidence_photo_id" UUID,
    "resolved_by" TEXT,
    "resolved_at" TIMESTAMP(3),
    "verified_by" TEXT,
    "verified_at" TIMESTAMP(3),
    "reopen_count" INTEGER NOT NULL DEFAULT 0,
    "reopen_note" TEXT,
    "overdue_alerted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "capa_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disruption_advisories" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "kind" "DisruptionKind" NOT NULL,
    "title" TEXT NOT NULL,
    "level" TEXT,
    "source" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3),
    "outage_hours" DECIMAL(6,2),
    "force_majeure_event_id" UUID,
    "recorded_by" TEXT NOT NULL,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verified_by" TEXT,
    "verified_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "voided_at" TIMESTAMP(3),
    "void_reason" TEXT,

    CONSTRAINT "disruption_advisories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channel_throttle_rules_property_id_is_active_idx" ON "channel_throttle_rules"("property_id", "is_active");

-- CreateIndex
CREATE INDEX "channel_closures_property_id_stay_date_status_idx" ON "channel_closures"("property_id", "stay_date", "status");

-- CreateIndex
CREATE INDEX "channel_closures_rule_id_idx" ON "channel_closures"("rule_id");

-- CreateIndex
CREATE INDEX "reservation_reconfirmations_property_id_status_check_in_idx" ON "reservation_reconfirmations"("property_id", "status", "check_in");

-- CreateIndex
CREATE UNIQUE INDEX "reservation_reconfirmations_reservation_id_check_in_key" ON "reservation_reconfirmations"("reservation_id", "check_in");

-- CreateIndex
CREATE UNIQUE INDEX "walk_priorities_property_id_rank_key" ON "walk_priorities"("property_id", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "qa_templates_code_key" ON "qa_templates"("code");

-- CreateIndex
CREATE UNIQUE INDEX "qa_template_items_template_id_code_key" ON "qa_template_items"("template_id", "code");

-- CreateIndex
CREATE INDEX "qa_audits_property_id_audit_date_idx" ON "qa_audits"("property_id", "audit_date");

-- CreateIndex
CREATE INDEX "qa_audits_template_id_idx" ON "qa_audits"("template_id");

-- CreateIndex
CREATE UNIQUE INDEX "qa_audit_items_audit_id_template_item_id_key" ON "qa_audit_items"("audit_id", "template_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "capa_actions_audit_item_id_key" ON "capa_actions"("audit_item_id");

-- CreateIndex
CREATE INDEX "capa_actions_property_id_status_due_date_idx" ON "capa_actions"("property_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "capa_actions_audit_id_idx" ON "capa_actions"("audit_id");

-- CreateIndex
CREATE INDEX "disruption_advisories_property_id_starts_at_idx" ON "disruption_advisories"("property_id", "starts_at");

-- CreateIndex
CREATE INDEX "disruption_advisories_force_majeure_event_id_idx" ON "disruption_advisories"("force_majeure_event_id");

-- AddForeignKey
ALTER TABLE "channel_closures" ADD CONSTRAINT "channel_closures_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "channel_throttle_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_reconfirmations" ADD CONSTRAINT "reservation_reconfirmations_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qa_template_items" ADD CONSTRAINT "qa_template_items_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "qa_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qa_audits" ADD CONSTRAINT "qa_audits_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "qa_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qa_audit_items" ADD CONSTRAINT "qa_audit_items_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "qa_audits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capa_actions" ADD CONSTRAINT "capa_actions_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "qa_audits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capa_actions" ADD CONSTRAINT "capa_actions_audit_item_id_fkey" FOREIGN KEY ("audit_item_id") REFERENCES "qa_audit_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------- ràng buộc dữ liệu
ALTER TABLE "booking_sources" ADD CONSTRAINT "booking_sources_commission_chk" CHECK ("commission_bp" IS NULL OR "commission_bp" BETWEEN 0 AND 5000);
ALTER TABLE "channel_throttle_rules" ADD CONSTRAINT "channel_throttle_rules_chk" CHECK (
  "occupancy_pct" BETWEEN 1 AND 100 AND "min_commission_bp" BETWEEN 0 AND 5000 AND "horizon_days" BETWEEN 1 AND 365
  AND (("action" = 'MIN_STAY' AND "min_stay" BETWEEN 2 AND 30) OR ("action" = 'CLOSE' AND "min_stay" IS NULL)));
CREATE UNIQUE INDEX "channel_closures_open_key" ON "channel_closures"("property_id", "channel", "stay_date") WHERE "status" = 'OPEN';
ALTER TABLE "reservation_reconfirmations" ADD CONSTRAINT "reservation_reconfirmations_score_chk" CHECK ("score" BETWEEN 0 AND 300);
ALTER TABLE "walk_priorities" ADD CONSTRAINT "walk_priorities_chk" CHECK ("rank" BETWEEN 1 AND 20 AND "property_id" <> "sister_property_id");
ALTER TABLE "walk_priorities" ADD CONSTRAINT "walk_priorities_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "walk_priorities" ADD CONSTRAINT "walk_priorities_sister_fk" FOREIGN KEY ("sister_property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "qa_template_items" ADD CONSTRAINT "qa_template_items_weight_chk" CHECK ("weight" BETWEEN 1 AND 10);
ALTER TABLE "qa_audits" ADD CONSTRAINT "qa_audits_score_chk" CHECK ("score" IS NULL OR "score" BETWEEN 0 AND 100);
ALTER TABLE "qa_audit_items" ADD CONSTRAINT "qa_audit_items_score_chk" CHECK (("score" IS NULL OR "score" BETWEEN 0 AND 100) AND NOT ("not_applicable" AND "score" IS NOT NULL));
ALTER TABLE "capa_actions" ADD CONSTRAINT "capa_actions_score_chk" CHECK ("score" BETWEEN 0 AND 100);
ALTER TABLE "disruption_advisories" ADD CONSTRAINT "disruption_advisories_chk" CHECK (
  ("ends_at" IS NULL OR "ends_at" >= "starts_at") AND ("outage_hours" IS NULL OR "outage_hours" >= 0)
  AND length(btrim("source")) >= 3 AND length(btrim("reference")) >= 3);

-- ---------------------------------------------------------------- không xoá, không sửa phần đã chốt
-- Kênh bị đóng: chỉ đóng -> mở lại và đánh dấu đã áp trên kênh; không đổi kênh, đêm, quy tắc, số liệu lúc đóng
CREATE FUNCTION channel_closures_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'CHANNEL_CLOSURE_IMMUTABLE: lịch sử đóng kênh không xoá được' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'lifted_at' - 'lift_occupancy_pct' - 'applied_at' - 'applied_by' - 'lift_applied_at' - 'lift_applied_by')
     <> (to_jsonb(OLD) - 'status' - 'lifted_at' - 'lift_occupancy_pct' - 'applied_at' - 'applied_by' - 'lift_applied_at' - 'lift_applied_by')
     OR (OLD."status" = 'LIFTED' AND NEW."status" <> 'LIFTED')
     OR (OLD."applied_at" IS NOT NULL AND NEW."applied_at" IS DISTINCT FROM OLD."applied_at")
     OR (OLD."lift_applied_at" IS NOT NULL AND NEW."lift_applied_at" IS DISTINCT FROM OLD."lift_applied_at") THEN
    RAISE EXCEPTION 'CHANNEL_CLOSURE_IMMUTABLE: không sửa lịch sử đóng kênh' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER channel_closures_guard BEFORE UPDATE OR DELETE ON "channel_closures" FOR EACH ROW EXECUTE FUNCTION channel_closures_guard();

-- Xác nhận lại: không xoá; đã "khách xác nhận" thì không đổi
CREATE FUNCTION reservation_reconfirmations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."status" = 'CONFIRMED' THEN
    RAISE EXCEPTION 'RECONFIRM_IMMUTABLE: kết quả xác nhận lại đã ghi không sửa, không xoá' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reservation_reconfirmations_guard BEFORE UPDATE OR DELETE ON "reservation_reconfirmations" FOR EACH ROW EXECUTE FUNCTION reservation_reconfirmations_guard();

-- Tiêu chí kiểm định: đã có lượt kiểm dùng bộ tiêu chuẩn thì không sửa / xoá tiêu chí
CREATE FUNCTION qa_template_items_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "qa_audits" a WHERE a."template_id" = OLD."template_id") THEN
    RAISE EXCEPTION 'QA_TEMPLATE_LOCKED: bộ tiêu chuẩn đã được dùng để kiểm; tạo bản mới thay vì sửa' USING ERRCODE = 'P0001';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER qa_template_items_guard BEFORE UPDATE OR DELETE ON "qa_template_items" FOR EACH ROW EXECUTE FUNCTION qa_template_items_guard();

-- Lượt kiểm đã nộp không sửa / xoá (cả các dòng chấm điểm)
CREATE FUNCTION qa_audits_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'SUBMITTED' THEN
    RAISE EXCEPTION 'QA_AUDIT_IMMUTABLE: lượt kiểm đã nộp không sửa, không xoá' USING ERRCODE = 'P0001';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER qa_audits_guard BEFORE UPDATE OR DELETE ON "qa_audits" FOR EACH ROW EXECUTE FUNCTION qa_audits_guard();

CREATE FUNCTION qa_audit_items_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
  SELECT a."status"::text INTO st FROM "qa_audits" a WHERE a."id" = CASE WHEN TG_OP = 'INSERT' THEN NEW."audit_id" ELSE OLD."audit_id" END;
  IF st = 'SUBMITTED' THEN
    RAISE EXCEPTION 'QA_AUDIT_IMMUTABLE: lượt kiểm đã nộp không sửa điểm' USING ERRCODE = 'P0001';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER qa_audit_items_guard BEFORE INSERT OR UPDATE OR DELETE ON "qa_audit_items" FOR EACH ROW EXECUTE FUNCTION qa_audit_items_guard();

-- Phiếu khắc phục: không xoá; phát hiện, điểm, mức độ, hạn không đổi; đã kiểm lại đạt thì khoá hẳn
CREATE FUNCTION capa_actions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."status" = 'VERIFIED' THEN
    RAISE EXCEPTION 'CAPA_IMMUTABLE: phiếu khắc phục đã kiểm lại không sửa, không xoá' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."property_id" <> OLD."property_id" OR NEW."audit_id" <> OLD."audit_id" OR NEW."audit_item_id" <> OLD."audit_item_id"
     OR NEW."zone" <> OLD."zone" OR NEW."title" <> OLD."title" OR NEW."score" <> OLD."score" OR NEW."severity" <> OLD."severity"
     OR NEW."due_date" <> OLD."due_date" OR NEW."finding" IS DISTINCT FROM OLD."finding" OR NEW."created_at" <> OLD."created_at" THEN
    RAISE EXCEPTION 'CAPA_IMMUTABLE: không sửa phát hiện, điểm, mức độ, hạn của phiếu khắc phục' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER capa_actions_guard BEFORE UPDATE OR DELETE ON "capa_actions" FOR EACH ROW EXECUTE FUNCTION capa_actions_guard();

-- Bản tin gián đoạn: không xoá; đã xác minh thì chỉ còn huỷ (có lý do); đã huỷ thì khoá
CREATE FUNCTION disruption_advisories_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."voided_at" IS NOT NULL THEN
    RAISE EXCEPTION 'DISRUPTION_IMMUTABLE: bản tin gián đoạn không xoá, đã huỷ thì không sửa' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."verified_at" IS NOT NULL AND (
       (to_jsonb(NEW) - 'voided_at' - 'voided_by' - 'void_reason') <> (to_jsonb(OLD) - 'voided_at' - 'voided_by' - 'void_reason')
       OR NEW."voided_at" IS NULL OR NEW."void_reason" IS NULL) THEN
    RAISE EXCEPTION 'DISRUPTION_IMMUTABLE: bản tin đã xác minh chỉ huỷ được (có lý do)' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER disruption_advisories_guard BEFORE UPDATE OR DELETE ON "disruption_advisories" FOR EACH ROW EXECUTE FUNCTION disruption_advisories_guard();

-- ---------------------------------------------------------------- bộ tiêu chuẩn kiểm định mặc định (chủ đầu tư sửa bằng cách tạo bản mới)
INSERT INTO "qa_templates" ("id", "code", "name", "version", "is_active", "created_by") VALUES
  ('5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'LC-BRAND', 'Tiêu chuẩn thương hiệu Le Collection', 1, true, 'system');
INSERT INTO "qa_template_items" ("id", "template_id", "zone", "code", "label", "weight", "photo_required", "sort_order") VALUES
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'LOBBY', 'L1', 'Sảnh sạch, sàn khô, không bụi, không rác', 3, false, 1),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'LOBBY', 'L2', 'Ánh sáng, nhạc nền, mùi hương đúng chuẩn thương hiệu', 2, false, 2),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'LOBBY', 'L3', 'Quầy lễ tân gọn, nhân viên đúng đồng phục, có bảng tên', 2, false, 3),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'LOBBY', 'L4', 'Biển chỉ dẫn, tài liệu khách song ngữ đúng mẫu', 1, false, 4),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'GUESTROOM', 'R1', 'Ga gối, khăn trắng sạch, không ố, không rách', 3, true, 11),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'GUESTROOM', 'R2', 'Đồ dùng phòng tắm đủ số lượng, đúng mẫu thương hiệu', 2, true, 12),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'GUESTROOM', 'R3', 'Phòng tắm sạch, không tóc, không cặn, không mùi', 3, false, 13),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'GUESTROOM', 'R4', 'Minibar đủ món, còn hạn dùng', 2, false, 14),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'GUESTROOM', 'R5', 'Điều hoà, đèn, TV, nước nóng hoạt động', 2, false, 15),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'LANDSCAPE', 'G1', 'Cây xanh cắt tỉa, không lá úa, không cỏ dại', 2, true, 21),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'LANDSCAPE', 'G2', 'Lối đi sạch, đèn sân vườn sáng đủ', 2, false, 22),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'LANDSCAPE', 'G3', 'Hồ bơi nước trong, có biển an toàn và phao cứu sinh', 3, false, 23),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'SPA', 'S1', 'Phòng trị liệu sạch, khăn và ga thay mới mỗi lượt', 3, false, 31),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'SPA', 'S2', 'Sản phẩm còn hạn, có nhãn, bảo quản đúng', 2, false, 32),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'SPA', 'S3', 'Có phiếu sức khoẻ của khách trước liệu trình', 2, false, 33),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'FNB', 'F1', 'Bếp sạch, sổ kiểm thực ba bước ghi đủ', 3, false, 41),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'FNB', 'F2', 'Thực phẩm có nhãn, ngày, bảo quản đúng nhiệt độ', 3, true, 42),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'FNB', 'F3', 'Bàn ăn, dụng cụ sạch, bày đúng chuẩn', 2, false, 43),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'LAUNDRY', 'W1', 'Khu đồ bẩn và đồ sạch tách riêng', 2, false, 51),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'LAUNDRY', 'W2', 'Đồ vải sau giặt trắng, không mùi, gấp đúng chuẩn', 3, true, 52),
  (gen_random_uuid(), '5f1c8a3e-7d2b-4b8e-9a61-2c4d3e5f6a71', 'LAUNDRY', 'W3', 'Hoá chất có nhãn, để trong tủ khoá', 2, false, 53);

-- Phase 119: bảng KPI thêm bộ phận GM (quản lý cơ sở: điểm kiểm tra chất lượng, khắc phục đúng hạn)
ALTER TABLE "kpi_scorecards" DROP CONSTRAINT "kpi_scorecards_dept_chk";
ALTER TABLE "kpi_scorecards" ADD CONSTRAINT "kpi_scorecards_dept_chk" CHECK ("department" IN ('FO', 'HK', 'OPS', 'GM')) NOT VALID;
ALTER TABLE "kpi_scorecards" VALIDATE CONSTRAINT "kpi_scorecards_dept_chk";
