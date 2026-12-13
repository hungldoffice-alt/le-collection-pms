-- CreateEnum
CREATE TYPE "HkPrecleanMode" AS ENUM ('OFF', 'OPTIONAL', 'REQUIRED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MediaCategory" ADD VALUE 'HK_CHECK';
ALTER TYPE "MediaCategory" ADD VALUE 'ROOM_DEFECT';

-- AlterTable
ALTER TABLE "media_assets" ADD COLUMN     "purged_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "housekeeping_settings" (
    "property_id" TEXT NOT NULL,
    "preclean_mode" "HkPrecleanMode" NOT NULL DEFAULT 'OPTIONAL',
    "video_retention_days" INTEGER NOT NULL DEFAULT 30,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "housekeeping_settings_pkey" PRIMARY KEY ("property_id")
);

-- CreateTable
CREATE TABLE "room_checks" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_id" UUID NOT NULL,
    "reservation_id" UUID,
    "business_date" DATE NOT NULL,
    "result" TEXT NOT NULL,
    "note" TEXT,
    "media_ids" UUID[],
    "checked_by" TEXT NOT NULL,
    "checked_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_defects" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_id" UUID NOT NULL,
    "check_id" UUID,
    "category" TEXT NOT NULL,
    "location" TEXT,
    "severity" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "media_ids" UUID[],
    "work_order_id" UUID,
    "reported_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_defects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "room_checks_property_id_business_date_idx" ON "room_checks"("property_id", "business_date");

-- CreateIndex
CREATE INDEX "room_checks_room_id_created_at_idx" ON "room_checks"("room_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_defects_work_order_id_key" ON "room_defects"("work_order_id");

-- CreateIndex
CREATE INDEX "room_defects_property_id_created_at_idx" ON "room_defects"("property_id", "created_at");

-- CreateIndex
CREATE INDEX "room_defects_room_id_created_at_idx" ON "room_defects"("room_id", "created_at");

-- AddForeignKey
ALTER TABLE "housekeeping_settings" ADD CONSTRAINT "housekeeping_settings_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_checks" ADD CONSTRAINT "room_checks_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_defects" ADD CONSTRAINT "room_defects_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_defects" ADD CONSTRAINT "room_defects_check_id_fkey" FOREIGN KEY ("check_id") REFERENCES "room_checks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_defects" ADD CONSTRAINT "room_defects_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "work_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- 13/12/2026: kiểm tra phòng và lỗi phòng là bằng chứng (khách khiếu nại, tính phí hư hỏng): chỉ ghi thêm, không sửa, không xoá
CREATE OR REPLACE FUNCTION hk_evidence_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: % chỉ ghi thêm, không sửa, không xoá', TG_TABLE_NAME;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER room_checks_append BEFORE UPDATE OR DELETE ON "room_checks" FOR EACH ROW EXECUTE FUNCTION hk_evidence_append_only();
CREATE TRIGGER room_defects_append BEFORE UPDATE OR DELETE ON "room_defects" FOR EACH ROW EXECUTE FUNCTION hk_evidence_append_only();

ALTER TABLE "room_checks" ADD CONSTRAINT "room_checks_result_check" CHECK ("result" IN ('OK', 'ISSUES'));
ALTER TABLE "room_defects" ADD CONSTRAINT "room_defects_severity_check" CHECK ("severity" IN ('LOW', 'MEDIUM', 'HIGH'));
ALTER TABLE "housekeeping_settings" ADD CONSTRAINT "housekeeping_settings_video_days_check" CHECK ("video_retention_days" BETWEEN 7 AND 365);
