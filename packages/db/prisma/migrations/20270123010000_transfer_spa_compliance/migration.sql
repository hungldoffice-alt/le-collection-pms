-- Phase 45: xe, chuyến đón tiễn; Phase 46: hoa hồng kỹ thuật viên spa; Phase 47: giấy phép, bảo hiểm, hợp đồng bảo trì

-- CreateEnum
CREATE TYPE "TransferDirection" AS ENUM ('PICKUP', 'DROPOFF');

-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('REQUESTED', 'ASSIGNED', 'DONE', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "ComplianceKind" AS ENUM ('FIRE_SAFETY', 'SECURITY_ORDER', 'FOOD_HYGIENE', 'WATER_QUALITY', 'BUSINESS_LICENSE', 'INSURANCE', 'MAINTENANCE_CONTRACT', 'OTHER');

-- AlterTable
ALTER TABLE "spa_appointments" ADD COLUMN     "commission_accrued_at" TIMESTAMP(3),
ADD COLUMN     "commission_amount" BIGINT,
ADD COLUMN     "commission_basis" TEXT,
ADD COLUMN     "commission_bp" INTEGER;

-- AlterTable
ALTER TABLE "spa_therapists" ADD COLUMN     "commission_bp" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "vehicles" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "plate" TEXT,
    "seats" INTEGER NOT NULL,
    "luggage" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfer_jobs" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID,
    "direction" "TransferDirection" NOT NULL,
    "location" TEXT NOT NULL DEFAULT 'AIRPORT',
    "place" TEXT,
    "flight_number" TEXT,
    "scheduled_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "passenger_count" INTEGER NOT NULL,
    "luggage_count" INTEGER NOT NULL DEFAULT 0,
    "guest_name" TEXT NOT NULL,
    "vehicle_id" UUID,
    "driver_id" UUID,
    "price" BIGINT NOT NULL DEFAULT 0,
    "complimentary" BOOLEAN NOT NULL DEFAULT false,
    "comp_reason" TEXT,
    "status" "TransferStatus" NOT NULL DEFAULT 'REQUESTED',
    "folio_line_id" UUID,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "done_at" TIMESTAMP(3),
    "done_by" TEXT,

    CONSTRAINT "transfer_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_documents" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "kind" "ComplianceKind" NOT NULL,
    "name" TEXT NOT NULL,
    "doc_number" TEXT,
    "issuer" TEXT,
    "issue_date" DATE,
    "expiry_date" DATE NOT NULL,
    "renewal_lead_days" INTEGER NOT NULL DEFAULT 60,
    "note" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "renewed_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compliance_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_alerts" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "stage" INTEGER NOT NULL,
    "days_left" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notified_at" TIMESTAMP(3),
    "ack_at" TIMESTAMP(3),
    "ack_by" TEXT,

    CONSTRAINT "compliance_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_property_id_code_key" ON "vehicles"("property_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "transfer_jobs_folio_line_id_key" ON "transfer_jobs"("folio_line_id");

-- CreateIndex
CREATE INDEX "transfer_jobs_property_id_scheduled_at_idx" ON "transfer_jobs"("property_id", "scheduled_at");

-- CreateIndex
CREATE INDEX "transfer_jobs_reservation_id_idx" ON "transfer_jobs"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_documents_renewed_by_id_key" ON "compliance_documents"("renewed_by_id");

-- CreateIndex
CREATE INDEX "compliance_documents_property_id_expiry_date_idx" ON "compliance_documents"("property_id", "expiry_date");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_alerts_document_id_stage_key" ON "compliance_alerts"("document_id", "stage");

-- AddForeignKey
ALTER TABLE "transfer_jobs" ADD CONSTRAINT "transfer_jobs_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_jobs" ADD CONSTRAINT "transfer_jobs_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_jobs" ADD CONSTRAINT "transfer_jobs_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_alerts" ADD CONSTRAINT "compliance_alerts_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "compliance_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Phase 45: một xe / một tài xế không chạy hai chuyến chồng giờ (chuyến chưa huỷ, chưa vắng)
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "transfer_jobs" ADD CONSTRAINT "transfer_jobs_ends_after_start" CHECK ("ends_at" > "scheduled_at");
ALTER TABLE "transfer_jobs" ADD CONSTRAINT "transfer_jobs_pax_chk" CHECK ("passenger_count" > 0 AND "luggage_count" >= 0 AND "price" >= 0);
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_capacity_chk" CHECK ("seats" > 0 AND "luggage" >= 0);
ALTER TABLE "transfer_jobs" ADD CONSTRAINT "transfer_jobs_vehicle_no_overlap"
  EXCLUDE USING gist ("vehicle_id" WITH =, tstzrange("scheduled_at", "ends_at", '[)') WITH &&)
  WHERE ("vehicle_id" IS NOT NULL AND "status" IN ('REQUESTED', 'ASSIGNED', 'DONE'));
ALTER TABLE "transfer_jobs" ADD CONSTRAINT "transfer_jobs_driver_no_overlap"
  EXCLUDE USING gist ("driver_id" WITH =, tstzrange("scheduled_at", "ends_at", '[)') WITH &&)
  WHERE ("driver_id" IS NOT NULL AND "status" IN ('REQUESTED', 'ASSIGNED', 'DONE'));

-- Phase 46: hoa hồng không âm, tỷ lệ trong khoảng 0-100%
ALTER TABLE "spa_therapists" ADD CONSTRAINT "spa_therapists_commission_chk" CHECK ("commission_bp" BETWEEN 0 AND 10000);
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_commission_chk" CHECK ("commission_amount" IS NULL OR ("commission_amount" >= 0 AND "status" = 'COMPLETED'));

-- Phase 47
ALTER TABLE "compliance_documents" ADD CONSTRAINT "compliance_documents_dates_chk" CHECK ("issue_date" IS NULL OR "expiry_date" >= "issue_date");
ALTER TABLE "compliance_documents" ADD CONSTRAINT "compliance_documents_lead_chk" CHECK ("renewal_lead_days" BETWEEN 1 AND 365);
