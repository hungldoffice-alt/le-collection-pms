-- Phase 25-27: giao nhận đồ vải, định mức vật tư, thuê mặt bằng, điện nước, thao tác AI chờ duyệt
-- CreateEnum
CREATE TYPE "LinenManifestStatus" AS ENUM ('DISPATCHED', 'RECEIVED_VERIFIED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AiApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'USED', 'EXPIRED');

-- AlterTable
ALTER TABLE "stock_items" ADD COLUMN     "par_per_occ_room" DECIMAL(19,4);

-- CreateTable
CREATE TABLE "linen_items" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "linen_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "linen_manifests" (
    "id" UUID NOT NULL,
    "manifest_no" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "counterpart" TEXT NOT NULL,
    "status" "LinenManifestStatus" NOT NULL DEFAULT 'DISPATCHED',
    "dispatched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatched_by" TEXT NOT NULL,
    "received_at" TIMESTAMP(3),
    "received_by" TEXT,
    "has_shortage" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "receive_note" TEXT,

    CONSTRAINT "linen_manifests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "linen_manifest_lines" (
    "id" UUID NOT NULL,
    "manifest_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "sent_qty" INTEGER NOT NULL,
    "received_clean_qty" INTEGER,
    "damaged_qty" INTEGER,
    "shortage_qty" INTEGER,

    CONSTRAINT "linen_manifest_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "property_leases" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "lessor" TEXT NOT NULL,
    "contract_no" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "monthly_rent" BIGINT NOT NULL,
    "escalation_bp" INTEGER NOT NULL DEFAULT 0,
    "escalation_every_months" INTEGER NOT NULL DEFAULT 12,
    "deposit_amount" BIGINT NOT NULL DEFAULT 0,
    "deposit_paid_on" DATE,
    "note" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "property_leases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_readings" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "meter" TEXT NOT NULL,
    "meter_code" TEXT NOT NULL DEFAULT 'MAIN',
    "reading_date" DATE NOT NULL,
    "reading" DECIMAL(19,3) NOT NULL,
    "usage" DECIMAL(19,3),
    "unit_cost" BIGINT,
    "amount" BIGINT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "utility_readings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_action_requests" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" TEXT NOT NULL,
    "property_id" TEXT,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "body" JSONB,
    "body_hash" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" "AiApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "decided_at" TIMESTAMP(3),
    "decided_by" TEXT,
    "decision_note" TEXT,
    "used_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_action_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "linen_items_code_key" ON "linen_items"("code");

-- CreateIndex
CREATE UNIQUE INDEX "linen_manifests_manifest_no_key" ON "linen_manifests"("manifest_no");

-- CreateIndex
CREATE INDEX "linen_manifests_property_id_status_idx" ON "linen_manifests"("property_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "linen_manifest_lines_manifest_id_item_id_key" ON "linen_manifest_lines"("manifest_id", "item_id");

-- CreateIndex
CREATE INDEX "property_leases_property_id_idx" ON "property_leases"("property_id");

-- CreateIndex
CREATE UNIQUE INDEX "utility_readings_property_id_meter_meter_code_reading_date_key" ON "utility_readings"("property_id", "meter", "meter_code", "reading_date");

-- CreateIndex
CREATE INDEX "ai_action_requests_status_created_at_idx" ON "ai_action_requests"("status", "created_at");

-- AddForeignKey
ALTER TABLE "linen_manifest_lines" ADD CONSTRAINT "linen_manifest_lines_manifest_id_fkey" FOREIGN KEY ("manifest_id") REFERENCES "linen_manifests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "linen_manifest_lines" ADD CONSTRAINT "linen_manifest_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "linen_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ràng buộc số lượng
ALTER TABLE "linen_manifest_lines" ADD CONSTRAINT "linen_lines_qty_chk" CHECK ("sent_qty" > 0 AND COALESCE("received_clean_qty", 0) >= 0 AND COALESCE("damaged_qty", 0) >= 0);
ALTER TABLE "property_leases" ADD CONSTRAINT "property_leases_amount_chk" CHECK ("monthly_rent" >= 0 AND "deposit_amount" >= 0 AND "end_date" > "start_date" AND "escalation_every_months" > 0);
