-- Phase 97-100: mốc ghi / xoá giấy tờ khách, yêu cầu của chủ thể dữ liệu, thiết bị trọng yếu + phiếu công việc kỹ thuật, chỉ tiêu doanh thu tháng
SET lock_timeout = '3s';
-- CreateEnum
CREATE TYPE "PrivacyRequestKind" AS ENUM ('ERASURE', 'ACCESS', 'WITHDRAW_CONSENT');

-- CreateEnum
CREATE TYPE "PrivacyRequestStatus" AS ENUM ('OPEN', 'DONE', 'REJECTED');

-- CreateEnum
CREATE TYPE "WorkOrderKind" AS ENUM ('CORRECTIVE', 'PREVENTIVE_INSPECTION', 'SCHEDULED_SERVICE');

-- CreateEnum
CREATE TYPE "WorkOrderStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED');

-- AlterTable
ALTER TABLE "assets" ADD COLUMN     "equipment_type" TEXT,
ADD COLUMN     "is_critical" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "last_serviced_at" DATE,
ADD COLUMN     "service_interval_days" INTEGER NOT NULL DEFAULT 90;

-- AlterTable
ALTER TABLE "guests" ADD COLUMN     "id_purged_at" TIMESTAMP(3),
ADD COLUMN     "id_verified_at" TIMESTAMP(3),
ADD COLUMN     "id_verified_by" TEXT;

-- AlterTable
ALTER TABLE "stay_occupants" ADD COLUMN     "id_purged_at" TIMESTAMP(3),
ADD COLUMN     "id_verified_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "privacy_requests" (
    "id" UUID NOT NULL,
    "guest_id" UUID NOT NULL,
    "kind" "PrivacyRequestKind" NOT NULL,
    "channel" TEXT NOT NULL,
    "status" "PrivacyRequestStatus" NOT NULL DEFAULT 'OPEN',
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_at" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "received_by" TEXT NOT NULL,
    "handled_by" TEXT,
    "handled_at" TIMESTAMP(3),
    "result_note" TEXT,

    CONSTRAINT "privacy_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_orders" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "asset_id" UUID,
    "kind" "WorkOrderKind" NOT NULL,
    "status" "WorkOrderStatus" NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "health_score" INTEGER,
    "opened_by" TEXT NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "done_at" TIMESTAMP(3),
    "done_by" TEXT,
    "result_note" TEXT,

    CONSTRAINT "work_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revenue_targets" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "revenue_targets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "privacy_requests_status_due_at_idx" ON "privacy_requests"("status", "due_at");

-- CreateIndex
CREATE INDEX "privacy_requests_guest_id_idx" ON "privacy_requests"("guest_id");

-- CreateIndex
CREATE INDEX "work_orders_property_id_status_idx" ON "work_orders"("property_id", "status");

-- CreateIndex
CREATE INDEX "work_orders_asset_id_kind_opened_at_idx" ON "work_orders"("asset_id", "kind", "opened_at");

-- CreateIndex
CREATE UNIQUE INDEX "revenue_targets_property_id_month_key" ON "revenue_targets"("property_id", "month");

-- AddForeignKey
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_guest_id_fkey" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Giấy tờ được ghi (thêm hoặc đổi số) thì đóng dấu thời điểm; xoá số theo hạn lưu không xoá dấu này
CREATE OR REPLACE FUNCTION id_verified_stamp() RETURNS trigger AS $$
BEGIN
  IF NEW.id_number IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.id_number IS DISTINCT FROM OLD.id_number) THEN
    NEW.id_verified_at := now();
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER guests_id_verified BEFORE INSERT OR UPDATE OF id_number ON "guests" FOR EACH ROW EXECUTE FUNCTION id_verified_stamp();
CREATE TRIGGER stay_occupants_id_verified BEFORE INSERT OR UPDATE OF id_number ON "stay_occupants" FOR EACH ROW EXECUTE FUNCTION id_verified_stamp();
UPDATE "guests" SET "id_verified_at" = "created_at" WHERE "id_number" IS NOT NULL AND "id_verified_at" IS NULL;
UPDATE "stay_occupants" SET "id_verified_at" = "created_at" WHERE "id_number" IS NOT NULL AND "id_verified_at" IS NULL;

-- Yêu cầu của chủ thể dữ liệu: không xoá; đã xử lý xong thì không đổi
CREATE OR REPLACE FUNCTION privacy_requests_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'PRIVACY_REQUEST_IMMUTABLE'; END IF;
  IF OLD.status <> 'OPEN' THEN RAISE EXCEPTION 'PRIVACY_REQUEST_IMMUTABLE'; END IF;
  IF NEW.guest_id <> OLD.guest_id OR NEW.kind <> OLD.kind OR NEW.requested_at <> OLD.requested_at OR NEW.due_at <> OLD.due_at THEN RAISE EXCEPTION 'PRIVACY_REQUEST_IMMUTABLE'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER privacy_requests_guard BEFORE UPDATE OR DELETE ON "privacy_requests" FOR EACH ROW EXECUTE FUNCTION privacy_requests_guard();
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_channel_chk" CHECK ("channel" IN ('EMAIL', 'PHONE', 'FRONT_DESK', 'LETTER', 'WEB'));
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_done_chk" CHECK ("status" = 'OPEN' OR ("handled_by" IS NOT NULL AND "handled_at" IS NOT NULL AND length(coalesce("result_note", '')) >= 5));

ALTER TABLE "assets" ADD CONSTRAINT "assets_service_interval_chk" CHECK ("service_interval_days" BETWEEN 1 AND 3650);
ALTER TABLE "assets" ADD CONSTRAINT "assets_equipment_type_chk" CHECK ("equipment_type" IS NULL OR "equipment_type" IN ('HVAC_CHILLER', 'GENERATOR', 'LAUNDRY_WASHER', 'RO_WATER', 'BOILER', 'ELEVATOR', 'POOL_PUMP', 'OTHER'));
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_health_chk" CHECK ("health_score" IS NULL OR "health_score" BETWEEN 0 AND 100);
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_done_chk" CHECK ("status" NOT IN ('DONE', 'CANCELLED') OR ("done_at" IS NOT NULL AND "done_by" IS NOT NULL));
-- Mỗi thiết bị chỉ một phiếu kiểm tra phòng ngừa đang mở (tác vụ chạy lại không tạo trùng)
CREATE UNIQUE INDEX "work_orders_one_open_preventive" ON "work_orders"("asset_id") WHERE "kind" = 'PREVENTIVE_INSPECTION' AND "status" IN ('OPEN', 'IN_PROGRESS');

ALTER TABLE "revenue_targets" ADD CONSTRAINT "revenue_targets_chk" CHECK ("amount" >= 0 AND "month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
