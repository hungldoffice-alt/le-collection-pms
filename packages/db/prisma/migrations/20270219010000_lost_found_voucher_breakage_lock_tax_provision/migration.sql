-- Phase 149-152: sổ đồ thất lạc có chuỗi giao nhận và quy trình két cho đồ giá trị cao; phiếu quà tặng gói dịch vụ, ghi nhận phiếu
-- hết hạn vào thu nhập, chuyển 3387 giữa cơ sở bán và cơ sở dùng; khoá cửa thông minh (pin, kết nối, lỗi khoá, phiếu kỹ thuật ưu tiên);
-- dự phòng thuế (khoản điều chỉnh TNDN, nhắc chuẩn bị tiền T-10).
-- Chỉ thêm bảng, thêm cột có mặc định, thêm giá trị enum; không đổi dữ liệu đang có.
SET lock_timeout = '3s';

-- CreateEnum
CREATE TYPE "GiftVoucherKind" AS ENUM ('STORED_VALUE', 'SERVICE_PACKAGE');

-- AlterEnum
ALTER TYPE "GiftVoucherStatus" ADD VALUE 'EXPIRED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LostItemStatus" ADD VALUE 'SEALED_IN_SAFE';
ALTER TYPE "LostItemStatus" ADD VALUE 'SHIPPED';

-- AlterEnum
ALTER TYPE "MediaCategory" ADD VALUE 'LOST_FOUND';

-- AlterTable
ALTER TABLE "gift_voucher_redemptions" ADD COLUMN     "transfer_entry_id" UUID;

-- AlterTable
ALTER TABLE "gift_vouchers" ADD COLUMN     "breakage_amount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "breakage_at" TIMESTAMP(3),
ADD COLUMN     "breakage_entry_id" UUID,
ADD COLUMN     "kind" "GiftVoucherKind" NOT NULL DEFAULT 'STORED_VALUE',
ADD COLUMN     "participating_property_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "reinstate_reason" TEXT,
ADD COLUMN     "reinstated_at" TIMESTAMP(3),
ADD COLUMN     "reinstated_by" TEXT,
ADD COLUMN     "service_name" TEXT;

-- AlterTable
ALTER TABLE "lost_items" ADD COLUMN     "carrier" TEXT,
ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "disposal_method" TEXT,
ADD COLUMN     "disposal_ref" TEXT,
ADD COLUMN     "estimated_value" BIGINT,
ADD COLUMN     "found_by_user" TEXT,
ADD COLUMN     "high_value" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "match_kind" TEXT,
ADD COLUMN     "recipient_id_last4" TEXT,
ADD COLUMN     "recipient_id_type" TEXT,
ADD COLUMN     "released_by" TEXT,
ADD COLUMN     "reservation_id" UUID,
ADD COLUMN     "seal_no" TEXT,
ADD COLUMN     "sealed_at" TIMESTAMP(3),
ADD COLUMN     "sealed_by" TEXT,
ADD COLUMN     "tracking_no" TEXT;

-- AlterTable
ALTER TABLE "statutory_profiles" ADD COLUMN     "cit_rate_bp" INTEGER;

-- AlterTable
ALTER TABLE "work_orders" ADD COLUMN     "priority" TEXT NOT NULL DEFAULT 'NORMAL';

-- CreateTable
CREATE TABLE "lost_item_events" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "stage" TEXT,
    "media_id" UUID,
    "sha256" TEXT,
    "location" TEXT,
    "note" TEXT,
    "actor" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lost_item_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_locks" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_id" UUID NOT NULL,
    "device_id" TEXT NOT NULL,
    "vendor" TEXT,
    "battery_pct" INTEGER,
    "last_heartbeat_at" TIMESTAMP(3),
    "last_source" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_locks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_lock_faults" (
    "id" UUID NOT NULL,
    "lock_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "battery_pct" INTEGER,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "escalated_at" TIMESTAMP(3),
    "arrival_reservation_id" UUID,
    "work_order_id" UUID,
    "cleared_at" TIMESTAMP(3),
    "cleared_by" TEXT,
    "clear_note" TEXT,

    CONSTRAINT "room_lock_faults_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_provision_adjustments" (
    "id" UUID NOT NULL,
    "entity_key" TEXT NOT NULL,
    "fiscal_year" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "ref" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "void_reason" TEXT,

    CONSTRAINT "tax_provision_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_funding_alerts" (
    "id" UUID NOT NULL,
    "obligation_id" UUID NOT NULL,
    "entity_key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "cash_available" BIGINT NOT NULL,
    "projected_cash" BIGINT,
    "shortfall" BIGINT NOT NULL DEFAULT 0,
    "severity" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notified_at" TIMESTAMP(3),
    "ack_at" TIMESTAMP(3),
    "ack_by" TEXT,

    CONSTRAINT "tax_funding_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lost_item_events_item_id_at_idx" ON "lost_item_events"("item_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "room_locks_room_id_key" ON "room_locks"("room_id");

-- CreateIndex
CREATE UNIQUE INDEX "room_locks_property_id_device_id_key" ON "room_locks"("property_id", "device_id");

-- CreateIndex
CREATE INDEX "room_lock_faults_property_id_cleared_at_idx" ON "room_lock_faults"("property_id", "cleared_at");

-- CreateIndex
CREATE INDEX "room_lock_faults_room_id_cleared_at_idx" ON "room_lock_faults"("room_id", "cleared_at");

-- CreateIndex
CREATE INDEX "tax_provision_adjustments_entity_key_fiscal_year_idx" ON "tax_provision_adjustments"("entity_key", "fiscal_year");

-- CreateIndex
CREATE UNIQUE INDEX "tax_funding_alerts_obligation_id_key" ON "tax_funding_alerts"("obligation_id");

-- CreateIndex
CREATE INDEX "tax_funding_alerts_entity_key_created_at_idx" ON "tax_funding_alerts"("entity_key", "created_at");

-- CreateIndex
CREATE INDEX "gift_vouchers_status_expires_on_idx" ON "gift_vouchers"("status", "expires_on");

-- AddForeignKey
ALTER TABLE "lost_item_events" ADD CONSTRAINT "lost_item_events_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "lost_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_locks" ADD CONSTRAINT "room_locks_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_lock_faults" ADD CONSTRAINT "room_lock_faults_lock_id_fkey" FOREIGN KEY ("lock_id") REFERENCES "room_locks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Phase 149: ràng buộc đồ thất lạc (NOT VALID: không kiểm lại bản ghi cũ trước Phase 149, chỉ kiểm khi thêm / sửa)
ALTER TABLE "lost_items" ADD CONSTRAINT "lost_items_category_chk" CHECK ("category" IN ('CASH','JEWELRY','ELECTRONICS','ID_DOCUMENT','BAG_WALLET','CLOTHING','PERSONAL_CARE','OTHER')) NOT VALID;
ALTER TABLE "lost_items" ADD CONSTRAINT "lost_items_value_chk" CHECK ("estimated_value" IS NULL OR "estimated_value" >= 0) NOT VALID;
ALTER TABLE "lost_items" ADD CONSTRAINT "lost_items_returned_chk" CHECK ("status"::text <> 'RETURNED' OR ("returned_to" IS NOT NULL AND length(trim("returned_to")) >= 2 AND (NOT "high_value" OR ("recipient_id_type" IS NOT NULL AND "recipient_id_last4" ~ '^[A-Z0-9]{4}$')))) NOT VALID;
ALTER TABLE "lost_items" ADD CONSTRAINT "lost_items_shipped_chk" CHECK ("status"::text <> 'SHIPPED' OR ("carrier" IS NOT NULL AND "tracking_no" IS NOT NULL)) NOT VALID;
ALTER TABLE "lost_items" ADD CONSTRAINT "lost_items_disposed_chk" CHECK ("status"::text <> 'DISPOSED' OR ("disposal_method" IN ('DONATED','DESTROYED','HANDED_TO_AUTHORITY') AND (NOT "high_value" OR "disposal_method" = 'HANDED_TO_AUTHORITY'))) NOT VALID;
ALTER TABLE "lost_items" ADD CONSTRAINT "lost_items_sealed_chk" CHECK ("status"::text <> 'SEALED_IN_SAFE' OR ("seal_no" IS NOT NULL AND "sealed_at" IS NOT NULL)) NOT VALID;
ALTER TABLE "lost_items" ADD CONSTRAINT "lost_items_id_last4_chk" CHECK ("recipient_id_last4" IS NULL OR "recipient_id_last4" ~ '^[A-Z0-9]{4}$') NOT VALID;

CREATE OR REPLACE FUNCTION lost_items_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LOST_ITEM_LOCKED: Không xoá sổ đồ thất lạc';
  END IF;
  IF OLD."status"::text IN ('RETURNED','SHIPPED','DISPOSED') THEN
    RAISE EXCEPTION 'LOST_ITEM_LOCKED: Đồ đã trả / gửi / thanh lý, không sửa được';
  END IF;
  IF NEW."item_no" <> OLD."item_no" OR NEW."property_id" <> OLD."property_id" OR NEW."found_at" <> OLD."found_at" OR NEW."description" <> OLD."description" OR NEW."found_by" <> OLD."found_by" THEN
    RAISE EXCEPTION 'LOST_ITEM_LOCKED: Không sửa số sổ, cơ sở, giờ tìm thấy, mô tả, người nhặt';
  END IF;
  IF OLD."high_value" AND NOT NEW."high_value" THEN
    RAISE EXCEPTION 'LOST_ITEM_LOCKED: Không hạ đồ giá trị cao xuống đồ thường';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER lost_items_guard BEFORE UPDATE OR DELETE ON "lost_items" FOR EACH ROW EXECUTE FUNCTION lost_items_guard();

ALTER TABLE "lost_item_events" ADD CONSTRAINT "lost_item_events_kind_chk" CHECK ("kind" IN ('FOUND','PHOTO','MOVED','SEALED','UNSEALED','CLAIM','RELEASED','SHIPPED','DISPOSED','NOTE'));
ALTER TABLE "lost_item_events" ADD CONSTRAINT "lost_item_events_stage_chk" CHECK ("stage" IS NULL OR "stage" IN ('FOUND','SEALED','RELEASE','SHIPPING','DISPOSAL'));
CREATE OR REPLACE FUNCTION lost_item_events_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: Chuỗi giao nhận đồ thất lạc chỉ thêm, không sửa / xoá';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER lost_item_events_append_only BEFORE UPDATE OR DELETE ON "lost_item_events" FOR EACH ROW EXECUTE FUNCTION lost_item_events_append_only();

-- Phase 150: phiếu quà tặng
ALTER TABLE "gift_vouchers" ADD CONSTRAINT "gift_vouchers_service_chk" CHECK ("kind"::text <> 'SERVICE_PACKAGE' OR ("service_name" IS NOT NULL AND length(trim("service_name")) >= 3));
ALTER TABLE "gift_vouchers" ADD CONSTRAINT "gift_vouchers_breakage_chk" CHECK ("breakage_amount" >= 0 AND ("status"::text <> 'EXPIRED' OR "breakage_at" IS NOT NULL));

-- Phase 151: khoá cửa
ALTER TABLE "room_locks" ADD CONSTRAINT "room_locks_battery_chk" CHECK ("battery_pct" IS NULL OR ("battery_pct" BETWEEN 0 AND 100));
ALTER TABLE "room_locks" ADD CONSTRAINT "room_locks_source_chk" CHECK ("last_source" IS NULL OR "last_source" IN ('WEBHOOK','MANUAL','CSV'));
ALTER TABLE "room_lock_faults" ADD CONSTRAINT "room_lock_faults_kind_chk" CHECK ("kind" IN ('OFFLINE','LOW_BATTERY'));
ALTER TABLE "room_lock_faults" ADD CONSTRAINT "room_lock_faults_priority_chk" CHECK ("priority" IN ('NORMAL','HIGH'));
ALTER TABLE "room_lock_faults" ADD CONSTRAINT "room_lock_faults_clear_chk" CHECK ("cleared_at" IS NULL OR ("cleared_by" IS NOT NULL AND "clear_note" IS NOT NULL AND length(trim("clear_note")) >= 5));
CREATE UNIQUE INDEX "room_lock_faults_open_key" ON "room_lock_faults"("lock_id", "kind") WHERE "cleared_at" IS NULL;
CREATE OR REPLACE FUNCTION room_lock_faults_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LOCK_FAULT_LOCKED: Không xoá lỗi khoá';
  END IF;
  IF OLD."cleared_at" IS NOT NULL THEN
    RAISE EXCEPTION 'LOCK_FAULT_LOCKED: Lỗi khoá đã xử lý xong, không sửa được';
  END IF;
  IF NEW."lock_id" <> OLD."lock_id" OR NEW."kind" <> OLD."kind" OR NEW."opened_at" <> OLD."opened_at" OR NEW."room_id" <> OLD."room_id" THEN
    RAISE EXCEPTION 'LOCK_FAULT_LOCKED: Không sửa khoá, loại lỗi, giờ mở';
  END IF;
  IF OLD."priority" = 'HIGH' AND NEW."priority" <> 'HIGH' THEN
    RAISE EXCEPTION 'LOCK_FAULT_LOCKED: Không hạ mức ưu tiên';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER room_lock_faults_guard BEFORE UPDATE OR DELETE ON "room_lock_faults" FOR EACH ROW EXECUTE FUNCTION room_lock_faults_guard();
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_priority_chk" CHECK ("priority" IN ('NORMAL','HIGH'));

-- Phase 152: dự phòng thuế
ALTER TABLE "statutory_profiles" ADD CONSTRAINT "statutory_profiles_cit_rate_chk" CHECK ("cit_rate_bp" IS NULL OR ("cit_rate_bp" BETWEEN 0 AND 5000));
ALTER TABLE "tax_provision_adjustments" ADD CONSTRAINT "tax_provision_adjustments_chk" CHECK ("kind" IN ('ADD_BACK','DEDUCT') AND "amount" > 0 AND length(trim("reason")) >= 10 AND "fiscal_year" BETWEEN 2000 AND 2100);
ALTER TABLE "tax_provision_adjustments" ADD CONSTRAINT "tax_provision_adjustments_void_chk" CHECK ("voided_at" IS NULL OR ("voided_by" IS NOT NULL AND "void_reason" IS NOT NULL AND length(trim("void_reason")) >= 10));
CREATE OR REPLACE FUNCTION tax_provision_adjustments_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'TAX_ADJUSTMENT_LOCKED: Không xoá khoản điều chỉnh thuế, dùng huỷ có lý do';
  END IF;
  IF OLD."voided_at" IS NOT NULL OR NEW."entity_key" <> OLD."entity_key" OR NEW."fiscal_year" <> OLD."fiscal_year" OR NEW."kind" <> OLD."kind" OR NEW."amount" <> OLD."amount" OR NEW."reason" <> OLD."reason" OR NEW."ref" IS DISTINCT FROM OLD."ref" OR NEW."created_by" <> OLD."created_by" OR NEW."created_at" <> OLD."created_at" THEN
    RAISE EXCEPTION 'TAX_ADJUSTMENT_LOCKED: Khoản điều chỉnh đã ghi chỉ huỷ được, không sửa';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER tax_provision_adjustments_guard BEFORE UPDATE OR DELETE ON "tax_provision_adjustments" FOR EACH ROW EXECUTE FUNCTION tax_provision_adjustments_guard();
ALTER TABLE "tax_funding_alerts" ADD CONSTRAINT "tax_funding_alerts_chk" CHECK ("severity" IN ('INFO','HIGH') AND "amount" >= 0 AND "shortfall" >= 0);
