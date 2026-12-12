-- Phase 85-88: dự án cải tạo, kiểm tra chất lượng lô nước, kiểm thực 3 bước, sổ giao ca
SET lock_timeout = '3s';

-- CreateEnum
CREATE TYPE "QcStatus" AS ENUM ('QC_PENDING', 'QC_PASSED', 'QC_REJECTED');

-- CreateEnum
CREATE TYPE "CapexStatus" AS ENUM ('PLANNED', 'ACTIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CapexMilestoneStatus" AS ENUM ('PENDING', 'CERTIFIED');

-- CreateEnum
CREATE TYPE "CapexRoomImpact" AS ENUM ('WORK_ZONE', 'NOISE_BUFFER');

-- CreateEnum
CREATE TYPE "FoodSafetyStep" AS ENUM ('RECEIVING', 'PROCESSING', 'SERVING');

-- CreateEnum
CREATE TYPE "ShiftLogCategory" AS ENUM ('VIP_ARRIVAL', 'UNRESOLVED_FOLIO', 'MAINTENANCE', 'GUEST_GLITCH', 'OTHER');

-- CreateEnum
CREATE TYPE "ShiftLogPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

-- AlterEnum
ALTER TYPE "MediaCategory" ADD VALUE 'CERTIFICATE';

-- AlterTable
ALTER TABLE "container_moves" ADD COLUMN     "batch_id" UUID;

-- AlterTable
ALTER TABLE "production_batches" ADD COLUMN     "dispatched_qty" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "qc_at" TIMESTAMP(3),
ADD COLUMN     "qc_by" TEXT,
ADD COLUMN     "qc_issues" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "qc_note" TEXT,
ADD COLUMN     "qc_ph" DECIMAL(4,2),
ADD COLUMN     "qc_status" "QcStatus",
ADD COLUMN     "qc_sterilization" TEXT,
ADD COLUMN     "qc_sterilization_ok" BOOLEAN,
ADD COLUMN     "qc_tds_ppm" INTEGER;


-- CreateTable
CREATE TABLE "capex_projects" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "budget" BIGINT NOT NULL,
    "supplier_id" UUID,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "CapexStatus" NOT NULL DEFAULT 'PLANNED',
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "capex_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capex_milestones" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "due_date" DATE,
    "status" "CapexMilestoneStatus" NOT NULL DEFAULT 'PENDING',
    "purchase_invoice_id" UUID,
    "certificate_no" TEXT,
    "contractor_signed_by" TEXT,
    "certificate_asset_id" UUID,
    "certified_by" TEXT,
    "certified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "capex_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capex_rooms" (
    "project_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "impact" "CapexRoomImpact" NOT NULL,

    CONSTRAINT "capex_rooms_pkey" PRIMARY KEY ("project_id","room_id")
);

-- CreateTable
CREATE TABLE "food_safety_logs" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "outlet_id" UUID,
    "log_date" DATE NOT NULL,
    "meal" TEXT NOT NULL,
    "step" "FoodSafetyStep" NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "items" JSONB NOT NULL DEFAULT '[]',
    "temp_c" DECIMAL(5,1),
    "notes" TEXT,
    "checked_by" TEXT NOT NULL,
    "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "food_safety_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "food_samples" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "outlet_id" UUID,
    "log_date" DATE NOT NULL,
    "meal" TEXT NOT NULL,
    "dish_name" TEXT NOT NULL,
    "sampled_by" TEXT NOT NULL,
    "sampled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retain_until" TIMESTAMP(3) NOT NULL,
    "storage_temp_c" DECIMAL(5,1),
    "discarded_by" TEXT,
    "discarded_at" TIMESTAMP(3),

    CONSTRAINT "food_samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "food_safety_alerts" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "outlet_key" TEXT NOT NULL,
    "log_date" DATE NOT NULL,
    "meal" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "acked_by" TEXT,
    "acked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "food_safety_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_log_entries" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "category" "ShiftLogCategory" NOT NULL,
    "priority" "ShiftLogPriority" NOT NULL DEFAULT 'NORMAL',
    "title" TEXT NOT NULL,
    "body" TEXT,
    "room_number" TEXT,
    "reservation_id" UUID,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_by" TEXT,
    "resolved_at" TIMESTAMP(3),
    "resolution" TEXT,

    CONSTRAINT "shift_log_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_log_acks" (
    "entry_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "acked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_log_acks_pkey" PRIMARY KEY ("entry_id","shift_id")
);

-- CreateIndex
CREATE INDEX "capex_projects_property_id_status_idx" ON "capex_projects"("property_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "capex_projects_property_id_code_key" ON "capex_projects"("property_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "capex_milestones_purchase_invoice_id_key" ON "capex_milestones"("purchase_invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "capex_milestones_project_id_seq_key" ON "capex_milestones"("project_id", "seq");

-- CreateIndex
CREATE INDEX "capex_rooms_room_id_idx" ON "capex_rooms"("room_id");

-- CreateIndex
CREATE INDEX "food_safety_logs_property_id_log_date_meal_idx" ON "food_safety_logs"("property_id", "log_date", "meal");

-- CreateIndex
CREATE INDEX "food_samples_property_id_log_date_meal_idx" ON "food_samples"("property_id", "log_date", "meal");

-- CreateIndex
CREATE UNIQUE INDEX "food_safety_alerts_property_id_outlet_key_log_date_meal_kin_key" ON "food_safety_alerts"("property_id", "outlet_key", "log_date", "meal", "kind");

-- CreateIndex
CREATE INDEX "shift_log_entries_property_id_resolved_at_priority_idx" ON "shift_log_entries"("property_id", "resolved_at", "priority");

-- AddForeignKey
ALTER TABLE "capex_milestones" ADD CONSTRAINT "capex_milestones_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "capex_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capex_rooms" ADD CONSTRAINT "capex_rooms_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "capex_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_log_acks" ADD CONSTRAINT "shift_log_acks_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "shift_log_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Lô nước cũ chưa có kiểm tra: chờ kiểm trước khi giao tiếp
UPDATE "production_batches" SET "qc_status" = 'QC_PENDING' WHERE "plant" = 'WATER' AND "qc_status" IS NULL;

ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_qc_chk" CHECK (("plant" = 'WATER') = ("qc_status" IS NOT NULL));
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_qc_values_chk" CHECK (("qc_ph" IS NULL OR "qc_ph" BETWEEN 0 AND 14) AND ("qc_tds_ppm" IS NULL OR "qc_tds_ppm" >= 0));
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_qc_done_chk" CHECK ("qc_status" IS DISTINCT FROM 'QC_PASSED' OR ("qc_ph" IS NOT NULL AND "qc_tds_ppm" IS NOT NULL AND "qc_sterilization_ok" IS TRUE AND "qc_by" IS NOT NULL AND "qc_at" IS NOT NULL));
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_dispatch_chk" CHECK ("dispatched_qty" >= 0 AND "dispatched_qty" <= "output_qty" AND ("dispatched_qty" = 0 OR "qc_status" = 'QC_PASSED'));

ALTER TABLE "capex_projects" ADD CONSTRAINT "capex_projects_chk" CHECK ("budget" > 0 AND "end_date" >= "start_date");
ALTER TABLE "capex_milestones" ADD CONSTRAINT "capex_milestones_amount_chk" CHECK ("amount" > 0 AND "seq" > 0);
ALTER TABLE "capex_milestones" ADD CONSTRAINT "capex_milestones_cert_chk" CHECK ("status" = 'PENDING' OR ("certificate_no" IS NOT NULL AND "contractor_signed_by" IS NOT NULL AND "certified_by" IS NOT NULL AND "certified_at" IS NOT NULL));

ALTER TABLE "food_samples" ADD CONSTRAINT "food_samples_retain_chk" CHECK ("retain_until" >= "sampled_at" + interval '24 hours' AND ("discarded_at" IS NULL OR "discarded_at" >= "retain_until"));
ALTER TABLE "food_safety_logs" ADD CONSTRAINT "food_safety_logs_meal_chk" CHECK ("meal" IN ('BREAKFAST', 'LUNCH', 'DINNER'));
ALTER TABLE "food_samples" ADD CONSTRAINT "food_samples_meal_chk" CHECK ("meal" IN ('BREAKFAST', 'LUNCH', 'DINNER'));
ALTER TABLE "shift_log_entries" ADD CONSTRAINT "shift_log_entries_resolved_chk" CHECK (("resolved_at" IS NULL) = ("resolved_by" IS NULL) AND ("resolved_at" IS NULL OR "resolution" IS NOT NULL));

-- Sổ kiểm thực chỉ thêm: không sửa, không xoá (hồ sơ cho đoàn kiểm tra ATTP)
CREATE OR REPLACE FUNCTION food_safety_logs_guard() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'FOOD_SAFETY_LOG_IMMUTABLE';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER food_safety_logs_guard BEFORE UPDATE OR DELETE ON "food_safety_logs"
  FOR EACH ROW EXECUTE FUNCTION food_safety_logs_guard();
