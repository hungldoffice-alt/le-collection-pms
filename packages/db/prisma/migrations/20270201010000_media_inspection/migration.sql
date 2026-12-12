-- Phase 81-84: kho ảnh DAM, kiểm tra PCCC / thiết bị bằng QR
SET lock_timeout = '3s';


-- CreateEnum
CREATE TYPE "MediaCategory" AS ENUM ('HERO', 'ROOM_GALLERY', 'SPA_MENU', 'BRAND_KIT', 'FLOOR_PLAN', 'INSPECTION');

-- CreateEnum
CREATE TYPE "MediaStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "InspectionKind" AS ENUM ('FIRE_EXTINGUISHER', 'SMOKE_DETECTOR', 'FIRE_ALARM', 'EMERGENCY_LIGHT', 'GENERATOR', 'POOL', 'OTHER');

-- CreateEnum
CREATE TYPE "InspectionFrequency" AS ENUM ('SHIFT', 'DAILY', 'WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "InspectionResult" AS ENUM ('OK', 'ABNORMAL');


-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "property_id" TEXT,
    "room_type_id" TEXT,
    "category" "MediaCategory" NOT NULL,
    "status" "MediaStatus" NOT NULL DEFAULT 'PENDING',
    "title" TEXT,
    "alt_text" TEXT,
    "mime" TEXT NOT NULL,
    "ext" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "storage_key" TEXT NOT NULL,
    "thumb_key" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "uploaded_by" TEXT NOT NULL,
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "reject_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_checkpoints" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "InspectionKind" NOT NULL,
    "location" TEXT,
    "frequency" "InspectionFrequency" NOT NULL DEFAULT 'DAILY',
    "qr_token" TEXT NOT NULL,
    "requires_photo" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_checked_at" TIMESTAMP(3),
    "last_result" "InspectionResult",
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inspection_checkpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_logs" (
    "id" UUID NOT NULL,
    "checkpoint_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "period_key" TEXT NOT NULL,
    "result" "InspectionResult" NOT NULL,
    "qr_verified" BOOLEAN NOT NULL,
    "photo_asset_id" UUID,
    "readings" JSONB,
    "issues" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT,
    "checked_by" TEXT NOT NULL,
    "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inspection_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_alerts" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "checkpoint_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "period_key" TEXT NOT NULL,
    "log_id" UUID,
    "message" TEXT NOT NULL,
    "notified_at" TIMESTAMP(3),
    "acked_by" TEXT,
    "acked_at" TIMESTAMP(3),
    "ack_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inspection_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "media_assets_property_id_category_status_idx" ON "media_assets"("property_id", "category", "status");

-- CreateIndex
CREATE INDEX "media_assets_room_type_id_status_idx" ON "media_assets"("room_type_id", "status");

-- CreateIndex
CREATE INDEX "media_assets_sha256_idx" ON "media_assets"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_checkpoints_qr_token_key" ON "inspection_checkpoints"("qr_token");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_checkpoints_property_id_code_key" ON "inspection_checkpoints"("property_id", "code");

-- CreateIndex
CREATE INDEX "inspection_logs_checkpoint_id_checked_at_idx" ON "inspection_logs"("checkpoint_id", "checked_at");

-- CreateIndex
CREATE INDEX "inspection_logs_property_id_period_key_idx" ON "inspection_logs"("property_id", "period_key");

-- CreateIndex
CREATE INDEX "inspection_alerts_property_id_acked_at_idx" ON "inspection_alerts"("property_id", "acked_at");

-- CreateIndex
CREATE UNIQUE INDEX "inspection_alerts_checkpoint_id_kind_period_key_key" ON "inspection_alerts"("checkpoint_id", "kind", "period_key");

-- AddForeignKey
ALTER TABLE "inspection_logs" ADD CONSTRAINT "inspection_logs_checkpoint_id_fkey" FOREIGN KEY ("checkpoint_id") REFERENCES "inspection_checkpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_alerts" ADD CONSTRAINT "inspection_alerts_checkpoint_id_fkey" FOREIGN KEY ("checkpoint_id") REFERENCES "inspection_checkpoints"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Ràng buộc dữ liệu
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_size_chk" CHECK ("size_bytes" > 0);
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_sha_chk" CHECK ("sha256" ~ '^[0-9a-f]{64}$');
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_key_chk" CHECK ("storage_key" !~ '\.\.' AND "storage_key" !~ '^/');
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_room_type_chk" CHECK ("room_type_id" IS NULL OR "property_id" IS NOT NULL);
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_reject_chk" CHECK ("status" <> 'REJECTED' OR "reject_reason" IS NOT NULL);
ALTER TABLE "inspection_checkpoints" ADD CONSTRAINT "inspection_checkpoints_qr_chk" CHECK (length("qr_token") >= 16);

-- Nhật ký kiểm tra chỉ được thêm: không sửa, không xoá (bằng chứng cho đoàn kiểm tra PCCC)
CREATE OR REPLACE FUNCTION inspection_logs_guard() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'INSPECTION_LOG_IMMUTABLE';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER inspection_logs_guard BEFORE UPDATE OR DELETE ON "inspection_logs"
  FOR EACH ROW EXECUTE FUNCTION inspection_logs_guard();
