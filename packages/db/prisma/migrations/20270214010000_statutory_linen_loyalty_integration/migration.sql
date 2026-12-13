-- Phase 129-132: lịch nộp thuế, BHXH, báo cáo tài chính của pháp nhân và giấy phép bắt buộc; đồ vải luân chuyển 3 trạng thái, định mức,
-- giặt lại, loại bỏ; ví điểm thưởng toàn chuỗi (nợ phải trả 3387, bù trừ giữa cơ sở); sự cố và lần chạy lại của các kết nối ngoài.
-- allow-blocking: folios, linen_items, linen_manifests, linen_manifest_lines trên máy chủ dưới 50.000 dòng (12/2026): thêm cột rỗng hoặc có mặc định hằng, khoá ngoại folios.guest_id trên cột mới toàn null
SET lock_timeout = '3s';

-- CreateEnum
CREATE TYPE "FilingPeriod" AS ENUM ('MONTHLY', 'QUARTERLY');

-- CreateEnum
CREATE TYPE "StatutoryKind" AS ENUM ('VAT', 'PIT', 'CIT_PROVISIONAL', 'CIT_ANNUAL', 'PIT_ANNUAL', 'FCT', 'SOCIAL_INSURANCE', 'FINANCIAL_STATEMENTS');

-- CreateEnum
CREATE TYPE "StatutoryStatus" AS ENUM ('OPEN', 'COMPLETED', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "LinenState" AS ENUM ('ON_PROPERTY_CLEAN', 'IN_TRANSIT', 'AT_LAUNDRY_PLANT');

-- CreateEnum
CREATE TYPE "LinenMoveKind" AS ENUM ('OPENING', 'PURCHASE', 'DISPATCH', 'PLANT_INTAKE', 'RETURN_CLEAN', 'DISCARD', 'LOST', 'COUNT_ADJUST');

-- AlterEnum
ALTER TYPE "ComplianceKind" ADD VALUE 'BOTTLED_WATER_CONFORMITY';

-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'LOYALTY';

-- AlterTable
ALTER TABLE "folios" ADD COLUMN     "guest_id" UUID;

-- AlterTable
ALTER TABLE "linen_items" ADD COLUMN     "expected_life_cycles" INTEGER,
ADD COLUMN     "par_pct" INTEGER NOT NULL DEFAULT 300,
ADD COLUMN     "per_room_qty" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "unit_cost" BIGINT;

-- AlterTable
ALTER TABLE "linen_manifest_lines" ADD COLUMN     "rewash_qty" INTEGER;

-- AlterTable
ALTER TABLE "linen_manifests" ADD COLUMN     "plant_received_at" TIMESTAMP(3),
ADD COLUMN     "plant_received_by" TEXT;

-- CreateTable
CREATE TABLE "statutory_profiles" (
    "entity_key" TEXT NOT NULL,
    "vat_period" "FilingPeriod" NOT NULL DEFAULT 'MONTHLY',
    "pit_period" "FilingPeriod" NOT NULL DEFAULT 'MONTHLY',
    "fct_enabled" BOOLEAN NOT NULL DEFAULT false,
    "si_enabled" BOOLEAN NOT NULL DEFAULT true,
    "fiscal_year_end_month" INTEGER NOT NULL DEFAULT 12,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" TEXT,

    CONSTRAINT "statutory_profiles_pkey" PRIMARY KEY ("entity_key")
);

-- CreateTable
CREATE TABLE "statutory_obligations" (
    "id" UUID NOT NULL,
    "entity_key" TEXT NOT NULL,
    "kind" "StatutoryKind" NOT NULL,
    "period" TEXT NOT NULL,
    "due_date" DATE NOT NULL,
    "legal_due_date" DATE NOT NULL,
    "due_change_reason" TEXT,
    "status" "StatutoryStatus" NOT NULL DEFAULT 'OPEN',
    "receipt_ref" TEXT,
    "receipt_media_id" UUID,
    "note" TEXT,
    "completed_at" TIMESTAMP(3),
    "completed_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "statutory_obligations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_alerts" (
    "id" UUID NOT NULL,
    "obligation_id" UUID NOT NULL,
    "stage" INTEGER NOT NULL,
    "days_left" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notified_at" TIMESTAMP(3),
    "ack_at" TIMESTAMP(3),
    "ack_by" TEXT,

    CONSTRAINT "statutory_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "linen_movements" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "item_id" UUID NOT NULL,
    "kind" "LinenMoveKind" NOT NULL,
    "from_state" "LinenState",
    "to_state" "LinenState",
    "qty" INTEGER NOT NULL,
    "manifest_id" UUID,
    "unit_cost" BIGINT,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "linen_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "linen_par_alerts" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "alert_date" DATE NOT NULL,
    "ratio_pct" INTEGER NOT NULL,
    "usable" INTEGER NOT NULL,
    "target" INTEGER NOT NULL,
    "shortfall" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notified_at" TIMESTAMP(3),
    "ack_at" TIMESTAMP(3),
    "ack_by" TEXT,

    CONSTRAINT "linen_par_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_earn_rates" (
    "property_id" TEXT NOT NULL,
    "usali_dept" TEXT NOT NULL,
    "rate_bp" INTEGER NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" TEXT,

    CONSTRAINT "loyalty_earn_rates_pkey" PRIMARY KEY ("property_id","usali_dept")
);

-- CreateTable
CREATE TABLE "loyalty_wallets" (
    "id" UUID NOT NULL,
    "guest_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_lots" (
    "id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "earn_property_id" TEXT NOT NULL,
    "folio_id" UUID,
    "points" BIGINT NOT NULL,
    "point_value" BIGINT NOT NULL,
    "remaining_points" BIGINT NOT NULL,
    "base_amount" BIGINT NOT NULL,
    "earned_on" DATE NOT NULL,
    "expires_on" DATE,
    "gl_entry_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_redemptions" (
    "id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "redeem_property_id" TEXT NOT NULL,
    "points" BIGINT NOT NULL,
    "value" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_clearings" (
    "id" UUID NOT NULL,
    "redemption_id" UUID NOT NULL,
    "from_property_id" TEXT NOT NULL,
    "to_property_id" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "cross_entity" BOOLEAN NOT NULL,
    "posted_at" TIMESTAMP(3),
    "earn_gl_entry_id" UUID,
    "redeem_gl_entry_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_clearings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_incidents" (
    "id" UUID NOT NULL,
    "connector" TEXT NOT NULL,
    "worst_status" TEXT NOT NULL,
    "last_status" TEXT NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),
    "escalated_at" TIMESTAMP(3),
    "security_alert_id" UUID,
    "detail" JSONB,

    CONSTRAINT "integration_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_resync_runs" (
    "id" UUID NOT NULL,
    "connector" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "actor" TEXT,
    "lag_minutes" INTEGER,
    "attempted" INTEGER NOT NULL DEFAULT 0,
    "succeeded" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "integration_resync_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "statutory_obligations_status_due_date_idx" ON "statutory_obligations"("status", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "statutory_obligations_entity_key_kind_period_key" ON "statutory_obligations"("entity_key", "kind", "period");

-- CreateIndex
CREATE UNIQUE INDEX "statutory_alerts_obligation_id_stage_key" ON "statutory_alerts"("obligation_id", "stage");

-- CreateIndex
CREATE INDEX "linen_movements_property_id_item_id_idx" ON "linen_movements"("property_id", "item_id");

-- CreateIndex
CREATE INDEX "linen_movements_item_id_idx" ON "linen_movements"("item_id");

-- CreateIndex
CREATE INDEX "linen_movements_manifest_id_idx" ON "linen_movements"("manifest_id");

-- CreateIndex
CREATE UNIQUE INDEX "linen_par_alerts_item_id_alert_date_key" ON "linen_par_alerts"("item_id", "alert_date");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_wallets_guest_id_key" ON "loyalty_wallets"("guest_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_lots_folio_id_key" ON "loyalty_lots"("folio_id");

-- CreateIndex
CREATE INDEX "loyalty_lots_wallet_id_idx" ON "loyalty_lots"("wallet_id");

-- CreateIndex
CREATE INDEX "loyalty_redemptions_lot_id_idx" ON "loyalty_redemptions"("lot_id");

-- CreateIndex
CREATE INDEX "loyalty_redemptions_payment_id_idx" ON "loyalty_redemptions"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_clearings_redemption_id_key" ON "loyalty_clearings"("redemption_id");

-- CreateIndex
CREATE INDEX "loyalty_clearings_posted_at_idx" ON "loyalty_clearings"("posted_at");

-- CreateIndex
CREATE INDEX "integration_incidents_connector_resolved_at_idx" ON "integration_incidents"("connector", "resolved_at");

-- CreateIndex
CREATE INDEX "integration_resync_runs_connector_started_at_idx" ON "integration_resync_runs"("connector", "started_at");

-- CreateIndex
CREATE INDEX "folios_guest_id_idx" ON "folios"("guest_id");

-- AddForeignKey
ALTER TABLE "folios" ADD CONSTRAINT "folios_guest_fk" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statutory_alerts" ADD CONSTRAINT "statutory_alerts_obligation_id_fkey" FOREIGN KEY ("obligation_id") REFERENCES "statutory_obligations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linen_movements" ADD CONSTRAINT "linen_movements_item_fk" FOREIGN KEY ("item_id") REFERENCES "linen_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linen_movements" ADD CONSTRAINT "linen_movements_manifest_fk" FOREIGN KEY ("manifest_id") REFERENCES "linen_manifests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linen_par_alerts" ADD CONSTRAINT "linen_par_alerts_item_fk" FOREIGN KEY ("item_id") REFERENCES "linen_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_wallets" ADD CONSTRAINT "loyalty_wallets_guest_fk" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_lots" ADD CONSTRAINT "loyalty_lots_wallet_fk" FOREIGN KEY ("wallet_id") REFERENCES "loyalty_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_lots" ADD CONSTRAINT "loyalty_lots_folio_fk" FOREIGN KEY ("folio_id") REFERENCES "folios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_redemptions" ADD CONSTRAINT "loyalty_redemptions_lot_fk" FOREIGN KEY ("lot_id") REFERENCES "loyalty_lots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_redemptions" ADD CONSTRAINT "loyalty_redemptions_payment_fk" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_clearings" ADD CONSTRAINT "loyalty_clearings_redemption_fk" FOREIGN KEY ("redemption_id") REFERENCES "loyalty_redemptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ràng buộc dữ liệu
ALTER TABLE "statutory_profiles" ADD CONSTRAINT "statutory_profiles_fy_chk" CHECK ("fiscal_year_end_month" IN (3, 6, 9, 12));
ALTER TABLE "statutory_obligations" ADD CONSTRAINT "statutory_obligations_period_chk" CHECK ("period" ~ '^[0-9]{4}(-[0-9]{2}|-Q[1-4])?$');
ALTER TABLE "statutory_obligations" ADD CONSTRAINT "statutory_obligations_receipt_chk" CHECK ("status" <> 'COMPLETED' OR length(btrim(coalesce("receipt_ref", ''))) >= 4);
ALTER TABLE "statutory_obligations" ADD CONSTRAINT "statutory_obligations_due_reason_chk" CHECK ("due_date" = "legal_due_date" OR length(btrim(coalesce("due_change_reason", ''))) >= 10);
ALTER TABLE "linen_items" ADD CONSTRAINT "linen_items_par_chk" CHECK ("per_room_qty" >= 0 AND "per_room_qty" <= 50 AND "par_pct" BETWEEN 100 AND 1000 AND ("unit_cost" IS NULL OR "unit_cost" >= 0));
ALTER TABLE "linen_manifest_lines" ADD CONSTRAINT "linen_manifest_lines_rewash_chk" CHECK ("rewash_qty" IS NULL OR "rewash_qty" >= 0);
ALTER TABLE "linen_movements" ADD CONSTRAINT "linen_movements_qty_chk" CHECK ("qty" > 0);
ALTER TABLE "linen_movements" ADD CONSTRAINT "linen_movements_state_chk" CHECK (("from_state" IS NOT NULL OR "to_state" IS NOT NULL) AND "from_state" IS DISTINCT FROM "to_state");
ALTER TABLE "loyalty_earn_rates" ADD CONSTRAINT "loyalty_earn_rates_rate_chk" CHECK ("rate_bp" BETWEEN 0 AND 2000);
ALTER TABLE "loyalty_lots" ADD CONSTRAINT "loyalty_lots_points_chk" CHECK ("points" > 0 AND "point_value" > 0 AND "remaining_points" >= 0 AND "remaining_points" <= "points");
ALTER TABLE "loyalty_redemptions" ADD CONSTRAINT "loyalty_redemptions_points_chk" CHECK ("points" <> 0 AND sign("points") = sign("value"));

-- Mỗi kết nối chỉ một sự cố đang mở
CREATE UNIQUE INDEX "integration_incidents_open_key" ON "integration_incidents"("connector") WHERE "resolved_at" IS NULL;

-- Kỳ nghĩa vụ: không xoá; đã hoàn tất hoặc không phát sinh thì không sửa
CREATE FUNCTION statutory_obligations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'STATUTORY_CLOSED: kỳ nghĩa vụ không xoá' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" <> 'OPEN' THEN
    RAISE EXCEPTION 'STATUTORY_CLOSED: kỳ nghĩa vụ đã đóng, không sửa' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER statutory_obligations_guard BEFORE UPDATE OR DELETE ON "statutory_obligations" FOR EACH ROW EXECUTE FUNCTION statutory_obligations_guard();

-- Sổ luân chuyển đồ vải: chỉ ghi thêm
CREATE FUNCTION linen_movements_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'LINEN_MOVEMENT_IMMUTABLE: sổ luân chuyển đồ vải không sửa, không xoá; ghi điều chỉnh mới' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER linen_movements_guard BEFORE UPDATE OR DELETE ON "linen_movements" FOR EACH ROW EXECUTE FUNCTION linen_movements_guard();

-- Lô điểm: không xoá; chỉ được đổi số điểm còn lại và mã chứng từ ghi sổ
CREATE FUNCTION loyalty_lots_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LOYALTY_IMMUTABLE: lô điểm không xoá' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."points" <> OLD."points" OR NEW."point_value" <> OLD."point_value" OR NEW."wallet_id" <> OLD."wallet_id" OR NEW."earn_property_id" <> OLD."earn_property_id"
     OR NEW."folio_id" IS DISTINCT FROM OLD."folio_id" OR NEW."base_amount" <> OLD."base_amount" OR NEW."earned_on" <> OLD."earned_on"
     OR (OLD."gl_entry_id" IS NOT NULL AND NEW."gl_entry_id" IS DISTINCT FROM OLD."gl_entry_id") THEN
    RAISE EXCEPTION 'LOYALTY_IMMUTABLE: lô điểm chỉ đổi số điểm còn lại' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER loyalty_lots_guard BEFORE UPDATE OR DELETE ON "loyalty_lots" FOR EACH ROW EXECUTE FUNCTION loyalty_lots_guard();

-- Lượt dùng điểm và bút toán bù trừ: chỉ ghi thêm (bù trừ chỉ được ghi nhận đã vào sổ một lần)
CREATE FUNCTION loyalty_redemptions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'LOYALTY_IMMUTABLE: lượt dùng điểm không sửa, không xoá; huỷ thu thì ghi lượt âm' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER loyalty_redemptions_guard BEFORE UPDATE OR DELETE ON "loyalty_redemptions" FOR EACH ROW EXECUTE FUNCTION loyalty_redemptions_guard();

CREATE FUNCTION loyalty_clearings_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."posted_at" IS NOT NULL OR NEW."amount" <> OLD."amount" OR NEW."from_property_id" <> OLD."from_property_id" OR NEW."to_property_id" <> OLD."to_property_id" OR NEW."cross_entity" <> OLD."cross_entity" THEN
    RAISE EXCEPTION 'LOYALTY_IMMUTABLE: bút toán bù trừ điểm không sửa, không xoá' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER loyalty_clearings_guard BEFORE UPDATE OR DELETE ON "loyalty_clearings" FOR EACH ROW EXECUTE FUNCTION loyalty_clearings_guard();
