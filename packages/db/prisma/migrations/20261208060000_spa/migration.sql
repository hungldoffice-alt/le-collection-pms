-- CreateEnum
CREATE TYPE "SpaAppointmentStatus" AS ENUM ('BOOKED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "SpaSettlement" AS ENUM ('ROOM', 'SPA');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'SPA';

-- CreateTable
CREATE TABLE "spa_services" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'MASSAGE',
    "duration_min" INTEGER NOT NULL,
    "buffer_min" INTEGER NOT NULL DEFAULT 15,
    "price" BIGINT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spa_therapists" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "gender" TEXT,
    "user_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_therapists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spa_resources" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spa_appointments" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "service_id" UUID NOT NULL,
    "therapist_id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "blocked_until" TIMESTAMPTZ(3) NOT NULL,
    "status" "SpaAppointmentStatus" NOT NULL DEFAULT 'BOOKED',
    "guest_name" TEXT NOT NULL,
    "guest_phone" TEXT,
    "reservation_id" UUID,
    "price" BIGINT NOT NULL,
    "note" TEXT,
    "settlement" "SpaSettlement",
    "folio_id" UUID,
    "folio_line_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "spa_appointments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "spa_services_property_id_code_key" ON "spa_services"("property_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "spa_resources_property_id_name_key" ON "spa_resources"("property_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "spa_appointments_folio_line_id_key" ON "spa_appointments"("folio_line_id");

-- CreateIndex
CREATE INDEX "spa_appointments_property_id_starts_at_idx" ON "spa_appointments"("property_id", "starts_at");

-- CreateIndex
CREATE INDEX "spa_appointments_reservation_id_idx" ON "spa_appointments"("reservation_id");

-- AddForeignKey
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "spa_services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_therapist_id_fkey" FOREIGN KEY ("therapist_id") REFERENCES "spa_therapists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "spa_resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Chống trùng lịch: một kỹ thuật viên / một phòng trị liệu không thể có hai lịch chồng thời gian (kể cả thời gian dọn).
-- Lịch đã huỷ hoặc khách không đến không giữ chỗ.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appt_time_ok" CHECK ("starts_at" < "ends_at" AND "ends_at" <= "blocked_until");
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appt_price_ok" CHECK ("price" >= 0);
ALTER TABLE "spa_services" ADD CONSTRAINT "spa_service_ok" CHECK ("price" >= 0 AND "duration_min" > 0 AND "buffer_min" >= 0);

ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appt_no_overlap_therapist"
  EXCLUDE USING gist ("therapist_id" WITH =, tstzrange("starts_at", "blocked_until", '[)') WITH &&)
  WHERE ("status" NOT IN ('CANCELLED', 'NO_SHOW'));

ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appt_no_overlap_resource"
  EXCLUDE USING gist ("resource_id" WITH =, tstzrange("starts_at", "blocked_until", '[)') WITH &&)
  WHERE ("status" NOT IN ('CANCELLED', 'NO_SHOW'));
