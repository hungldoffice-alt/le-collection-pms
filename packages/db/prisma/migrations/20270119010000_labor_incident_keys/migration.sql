-- CreateEnum
CREATE TYPE "StayIncidentStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED');

-- CreateEnum
CREATE TYPE "KeyCredentialStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- AlterTable
ALTER TABLE "attendance" ADD COLUMN     "night_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "night_requested_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "ot_decided_at" TIMESTAMP(3),
ADD COLUMN     "ot_decided_by" TEXT,
ADD COLUMN     "ot_requested_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "worked_property_id" TEXT;

-- AlterTable
ALTER TABLE "payroll_lines" ADD COLUMN     "night_hours" DECIMAL(6,1) NOT NULL DEFAULT 0,
ADD COLUMN     "night_pay" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "review_links" JSONB;

-- AlterTable

-- CreateTable
CREATE TABLE "clock_policies" (
    "property_id" TEXT NOT NULL,
    "enforce" BOOLEAN NOT NULL DEFAULT false,
    "allowed_cidrs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lat" DECIMAL(9,6),
    "lng" DECIMAL(9,6),
    "radius_m" INTEGER,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clock_policies_pkey" PRIMARY KEY ("property_id")
);

-- CreateTable
CREATE TABLE "stay_incidents" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "room_number" TEXT,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "description" TEXT NOT NULL,
    "status" "StayIncidentStatus" NOT NULL DEFAULT 'OPEN',
    "recovery_note" TEXT,
    "compensation" BIGINT,
    "reported_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "resolved_at" TIMESTAMP(3),
    "resolved_by" TEXT,

    CONSTRAINT "stay_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "key_credentials" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "room_number" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'CARD',
    "external_ref" TEXT,
    "valid_from" TIMESTAMP(3) NOT NULL,
    "valid_until" TIMESTAMP(3) NOT NULL,
    "status" "KeyCredentialStatus" NOT NULL DEFAULT 'ACTIVE',
    "issued_by" TEXT,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,
    "revoke_reason" TEXT,

    CONSTRAINT "key_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stay_incidents_reservation_id_status_idx" ON "stay_incidents"("reservation_id", "status");

-- CreateIndex
CREATE INDEX "stay_incidents_property_id_status_created_at_idx" ON "stay_incidents"("property_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "key_credentials_reservation_id_status_idx" ON "key_credentials"("reservation_id", "status");

-- CreateIndex
CREATE INDEX "key_credentials_room_id_status_idx" ON "key_credentials"("room_id", "status");

-- CreateIndex
CREATE INDEX "attendance_worked_property_id_date_idx" ON "attendance"("worked_property_id", "date");


-- Ràng buộc bổ sung (Phase 29–31)
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_ot_night_chk" CHECK ("ot_requested_minutes" >= 0 AND "night_requested_minutes" >= 0 AND "night_minutes" >= 0);
ALTER TABLE "stay_incidents" ADD CONSTRAINT "stay_incidents_comp_chk" CHECK ("compensation" IS NULL OR "compensation" >= 0);
ALTER TABLE "key_credentials" ADD CONSTRAINT "key_credentials_valid_chk" CHECK ("valid_until" > "valid_from");
-- mỗi phòng của một đặt phòng chỉ có một thẻ đang hiệu lực
CREATE UNIQUE INDEX "key_credentials_one_active" ON "key_credentials"("reservation_id", "room_id") WHERE "status" = 'ACTIVE';
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_night_chk" CHECK ("night_hours" >= 0 AND "night_pay" >= 0);
