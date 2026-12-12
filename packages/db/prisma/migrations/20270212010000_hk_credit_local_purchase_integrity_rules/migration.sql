-- Phase 121-124: điểm công buồng phòng và chia việc cân bằng, mua hàng người sản xuất không hoá đơn (bảng kê 02/TNDN),
-- đối chiếu hoạt động thực tế của phòng với doanh thu (ở chui), quy tắc tự động an toàn theo cơ sở.
-- allow-blocking: hk_assignments, reservations, rooms trên máy chủ dưới 5.000 dòng (12/2026): thêm cột có mặc định hằng hoặc rỗng (chỉ đổi danh mục)
SET lock_timeout = '3s';

-- CreateEnum
CREATE TYPE "HkTaskType" AS ENUM ('CHECKOUT_DIRTY', 'STAY_OVER', 'DEEP_CLEAN', 'VILLA_TURNOVER');

-- CreateEnum
CREATE TYPE "LocalPurchaseCategory" AS ENUM ('AGRI_FISHERY_PRODUCER', 'HANDICRAFT_PRODUCER', 'SCRAP_COLLECTOR', 'HOUSEHOLD_ASSET', 'SMALL_HOUSEHOLD_BUSINESS');

-- CreateEnum
CREATE TYPE "LocalPurchaseStatus" AS ENUM ('POSTED', 'VOIDED');

-- CreateEnum
CREATE TYPE "LockCardKind" AS ENUM ('GUEST', 'STAFF', 'MASTER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "OccupancySignalKind" AS ENUM ('LOCK_GUEST', 'LOCK_STAFF_NIGHT', 'HK_FOUND_USED', 'HK_DIRTY_VACANT', 'UTILITY_SPIKE', 'KEY_NOT_REVOKED');

-- CreateEnum
CREATE TYPE "OccupancySignalStatus" AS ENUM ('OPEN', 'CLEARED');

-- CreateEnum
CREATE TYPE "AutomationTrigger" AS ENUM ('RESERVATION_CREATED', 'RESERVATION_CHECKED_IN', 'RESERVATION_CHECKED_OUT', 'ROOM_STATUS_CHANGED', 'PAYMENT_RECEIVED');

-- AlterEnum
ALTER TYPE "MediaCategory" ADD VALUE 'LOCAL_PURCHASE';

-- AlterTable
ALTER TABLE "hk_assignments" ADD COLUMN     "auto_assigned" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "credits" INTEGER,
ADD COLUMN     "task_type" "HkTaskType";

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "early_check_in" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "rooms" ADD COLUMN     "deep_clean_due_at" TIMESTAMP(3),
ADD COLUMN     "last_deep_clean_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "hk_credit_weights" (
    "property_id" TEXT NOT NULL,
    "task_type" "HkTaskType" NOT NULL,
    "credits" INTEGER NOT NULL,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hk_credit_weights_pkey" PRIMARY KEY ("property_id","task_type")
);

-- CreateTable
CREATE TABLE "local_purchases" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "organization_id" UUID,
    "purchase_no" TEXT NOT NULL,
    "purchase_date" DATE NOT NULL,
    "category" "LocalPurchaseCategory" NOT NULL,
    "seller_name" TEXT NOT NULL,
    "seller_address" TEXT NOT NULL,
    "seller_id_number" TEXT NOT NULL,
    "seller_phone" TEXT,
    "purchase_place" TEXT NOT NULL,
    "buyer_name" TEXT NOT NULL,
    "pay_method" TEXT NOT NULL,
    "payment_ref" TEXT NOT NULL,
    "total" BIGINT NOT NULL,
    "deductible" BOOLEAN NOT NULL DEFAULT true,
    "photo_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "stock_doc_id" UUID NOT NULL,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "LocalPurchaseStatus" NOT NULL DEFAULT 'POSTED',
    "voided_by" TEXT,
    "voided_at" TIMESTAMP(3),
    "void_reason" TEXT,

    CONSTRAINT "local_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "local_purchase_lines" (
    "id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "item_name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "qty" DECIMAL(19,3) NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "amount" BIGINT NOT NULL,

    CONSTRAINT "local_purchase_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lock_access_events" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_id" UUID NOT NULL,
    "room_number" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "card_kind" "LockCardKind" NOT NULL,
    "credential_ref" TEXT,
    "source" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "imported_by" TEXT NOT NULL,
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lock_access_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "occupancy_signals" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_id" UUID NOT NULL,
    "room_number" TEXT NOT NULL,
    "kind" "OccupancySignalKind" NOT NULL,
    "severity" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "business_date" DATE NOT NULL,
    "pms_state" TEXT NOT NULL,
    "reservation_id" UUID,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "dedupe_key" TEXT NOT NULL,
    "security_alert_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "OccupancySignalStatus" NOT NULL DEFAULT 'OPEN',
    "cleared_by" TEXT,
    "cleared_at" TIMESTAMP(3),
    "clear_note" TEXT,

    CONSTRAINT "occupancy_signals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_rules" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "trigger" "AutomationTrigger" NOT NULL,
    "match" TEXT NOT NULL DEFAULT 'ALL',
    "conditions" JSONB NOT NULL DEFAULT '[]',
    "actions" JSONB NOT NULL,
    "max_runs_per_day" INTEGER NOT NULL DEFAULT 200,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deactivated_by" TEXT,
    "deactivated_at" TIMESTAMP(3),

    CONSTRAINT "automation_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_runs" (
    "id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "trigger" "AutomationTrigger" NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "results" JSONB NOT NULL DEFAULT '[]',
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "local_purchases_purchase_no_key" ON "local_purchases"("purchase_no");

-- CreateIndex
CREATE UNIQUE INDEX "local_purchases_stock_doc_id_key" ON "local_purchases"("stock_doc_id");

-- CreateIndex
CREATE INDEX "local_purchases_property_id_purchase_date_idx" ON "local_purchases"("property_id", "purchase_date");

-- CreateIndex
CREATE INDEX "local_purchases_organization_id_purchase_date_idx" ON "local_purchases"("organization_id", "purchase_date");

-- CreateIndex
CREATE INDEX "local_purchases_seller_id_number_purchase_date_idx" ON "local_purchases"("seller_id_number", "purchase_date");

-- CreateIndex
CREATE INDEX "local_purchase_lines_purchase_id_idx" ON "local_purchase_lines"("purchase_id");

-- CreateIndex
CREATE UNIQUE INDEX "lock_access_events_dedupe_key_key" ON "lock_access_events"("dedupe_key");

-- CreateIndex
CREATE INDEX "lock_access_events_property_id_occurred_at_idx" ON "lock_access_events"("property_id", "occurred_at");

-- CreateIndex
CREATE INDEX "lock_access_events_room_id_occurred_at_idx" ON "lock_access_events"("room_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "occupancy_signals_dedupe_key_key" ON "occupancy_signals"("dedupe_key");

-- CreateIndex
CREATE INDEX "occupancy_signals_property_id_status_business_date_idx" ON "occupancy_signals"("property_id", "status", "business_date");

-- CreateIndex
CREATE INDEX "occupancy_signals_room_id_occurred_at_idx" ON "occupancy_signals"("room_id", "occurred_at");

-- CreateIndex
CREATE INDEX "automation_rules_property_id_trigger_is_active_idx" ON "automation_rules"("property_id", "trigger", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "automation_rules_property_id_code_version_key" ON "automation_rules"("property_id", "code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "automation_runs_dedupe_key_key" ON "automation_runs"("dedupe_key");

-- CreateIndex
CREATE INDEX "automation_runs_rule_id_at_idx" ON "automation_runs"("rule_id", "at");

-- CreateIndex
CREATE INDEX "automation_runs_property_id_at_idx" ON "automation_runs"("property_id", "at");

-- AddForeignKey
ALTER TABLE "local_purchase_lines" ADD CONSTRAINT "local_purchase_lines_purchase_fk" FOREIGN KEY ("purchase_id") REFERENCES "local_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_rule_fk" FOREIGN KEY ("rule_id") REFERENCES "automation_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------- ràng buộc
ALTER TABLE "hk_credit_weights" ADD CONSTRAINT "hk_credit_weights_chk" CHECK ("credits" BETWEEN 10 AND 1000);
ALTER TABLE "hk_assignments" ADD CONSTRAINT "hk_assignments_credits_chk" CHECK ("credits" IS NULL OR "credits" BETWEEN 0 AND 1000);
ALTER TABLE "local_purchases" ADD CONSTRAINT "local_purchases_chk" CHECK (
  "total" > 0 AND "pay_method" IN ('CASH', 'BANK') AND length(trim("seller_name")) >= 3 AND length(trim("seller_address")) >= 5
  AND "seller_id_number" ~ '^[0-9]{12}$' AND length(trim("payment_ref")) >= 3 AND length(trim("purchase_place")) >= 3
  AND ("status" = 'POSTED' OR ("voided_at" IS NOT NULL AND length(trim(coalesce("void_reason", ''))) >= 10)));
ALTER TABLE "local_purchase_lines" ADD CONSTRAINT "local_purchase_lines_chk" CHECK ("qty" > 0 AND "unit_price" > 0 AND "amount" > 0);
ALTER TABLE "lock_access_events" ADD CONSTRAINT "lock_access_events_source_chk" CHECK ("source" IN ('API', 'CSV', 'MANUAL'));
ALTER TABLE "occupancy_signals" ADD CONSTRAINT "occupancy_signals_chk" CHECK (
  "severity" IN ('CRITICAL', 'HIGH', 'MEDIUM')
  AND ("status" = 'OPEN' OR ("cleared_at" IS NOT NULL AND length(trim(coalesce("clear_note", ''))) >= 10)));
ALTER TABLE "automation_rules" ADD CONSTRAINT "automation_rules_chk" CHECK (
  "match" IN ('ALL', 'ANY') AND "version" >= 1 AND "max_runs_per_day" BETWEEN 1 AND 1000
  AND jsonb_typeof("conditions") = 'array' AND jsonb_array_length("conditions") <= 10
  AND jsonb_typeof("actions") = 'array' AND jsonb_array_length("actions") BETWEEN 1 AND 5);
-- mỗi mã quy tắc chỉ một phiên bản đang dùng
CREATE UNIQUE INDEX "automation_rules_one_active" ON "automation_rules"("property_id", "code") WHERE "is_active";

-- ---------------------------------------------------------------- không xoá, không sửa phần đã chốt
-- Mua không hoá đơn: không xoá; chỉ chuyển POSTED -> VOIDED (người, lúc, lý do), không đổi người bán, hàng, tiền
CREATE FUNCTION local_purchases_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."status" = 'VOIDED' THEN
    RAISE EXCEPTION 'LOCAL_PURCHASE_IMMUTABLE: phiếu mua không hoá đơn không xoá, đã huỷ thì không sửa' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'voided_by' - 'voided_at' - 'void_reason') <> (to_jsonb(OLD) - 'status' - 'voided_by' - 'voided_at' - 'void_reason') THEN
    RAISE EXCEPTION 'LOCAL_PURCHASE_IMMUTABLE: không sửa phiếu mua không hoá đơn, chỉ huỷ (có lý do)' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER local_purchases_guard BEFORE UPDATE OR DELETE ON "local_purchases" FOR EACH ROW EXECUTE FUNCTION local_purchases_guard();

CREATE FUNCTION local_purchase_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'LOCAL_PURCHASE_IMMUTABLE: dòng hàng của phiếu mua không hoá đơn không sửa, không xoá' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER local_purchase_lines_guard BEFORE UPDATE OR DELETE ON "local_purchase_lines" FOR EACH ROW EXECUTE FUNCTION local_purchase_lines_guard();

-- Lượt mở khoá: chứng cứ, không sửa / xoá
CREATE FUNCTION lock_access_events_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'LOCK_EVENT_IMMUTABLE: lượt mở khoá đã ghi không sửa, không xoá' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER lock_access_events_guard BEFORE UPDATE OR DELETE ON "lock_access_events" FOR EACH ROW EXECUTE FUNCTION lock_access_events_guard();

-- Dấu hiệu phòng có người: không xoá; chỉ OPEN -> CLEARED (người, lúc, giải trình), không đổi phát hiện
CREATE FUNCTION occupancy_signals_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."status" = 'CLEARED' THEN
    RAISE EXCEPTION 'OCCUPANCY_SIGNAL_IMMUTABLE: dấu hiệu đã ghi không xoá, đã giải trình thì không sửa' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'cleared_by' - 'cleared_at' - 'clear_note' - 'security_alert_id') <> (to_jsonb(OLD) - 'status' - 'cleared_by' - 'cleared_at' - 'clear_note' - 'security_alert_id') THEN
    RAISE EXCEPTION 'OCCUPANCY_SIGNAL_IMMUTABLE: không sửa dấu hiệu đã ghi, chỉ giải trình' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER occupancy_signals_guard BEFORE UPDATE OR DELETE ON "occupancy_signals" FOR EACH ROW EXECUTE FUNCTION occupancy_signals_guard();

-- Quy tắc tự động: không xoá; nội dung không sửa (sửa = phiên bản mới), chỉ ngừng dùng
CREATE FUNCTION automation_rules_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'AUTOMATION_RULE_IMMUTABLE: quy tắc không xoá, chỉ ngừng dùng' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - 'is_active' - 'deactivated_by' - 'deactivated_at') <> (to_jsonb(OLD) - 'is_active' - 'deactivated_by' - 'deactivated_at')
     OR (NOT OLD."is_active" AND NEW."is_active") THEN
    RAISE EXCEPTION 'AUTOMATION_RULE_IMMUTABLE: không sửa quy tắc, tạo phiên bản mới' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER automation_rules_guard BEFORE UPDATE OR DELETE ON "automation_rules" FOR EACH ROW EXECUTE FUNCTION automation_rules_guard();

CREATE FUNCTION automation_runs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AUTOMATION_RUN_IMMUTABLE: nhật ký chạy quy tắc không sửa, không xoá' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER automation_runs_guard BEFORE UPDATE OR DELETE ON "automation_runs" FOR EACH ROW EXECUTE FUNCTION automation_runs_guard();
