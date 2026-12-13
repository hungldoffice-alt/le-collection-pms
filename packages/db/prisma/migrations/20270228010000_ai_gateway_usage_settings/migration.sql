-- Bộ AI (13/12/2026): cài đặt AI theo cơ sở (mặc định tắt) và nhật ký mỗi lần gọi nhà cung cấp AI (token, thời gian, kết quả; không lưu nội dung)
-- CreateEnum
CREATE TYPE "AiFeature" AS ENUM ('OCR', 'COPILOT', 'CONCIERGE');

-- CreateEnum
CREATE TYPE "AiCallStatus" AS ENUM ('OK', 'ERROR', 'TIMEOUT', 'REFUSED', 'BUDGET', 'INVALID_OUTPUT');

-- CreateEnum
CREATE TYPE "AiOcrMode" AS ENUM ('OFF', 'FALLBACK');

-- CreateTable
CREATE TABLE "ai_settings" (
    "property_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "ocr_mode" "AiOcrMode" NOT NULL DEFAULT 'OFF',
    "copilot_enabled" BOOLEAN NOT NULL DEFAULT false,
    "concierge_enabled" BOOLEAN NOT NULL DEFAULT false,
    "daily_token_cap" INTEGER,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_settings_pkey" PRIMARY KEY ("property_id")
);

-- CreateTable
CREATE TABLE "ai_usage_logs" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "feature" "AiFeature" NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "status" "AiCallStatus" NOT NULL,
    "error_code" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cached_tokens" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "fallback_used" BOOLEAN NOT NULL DEFAULT false,
    "pii_redacted" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_usage_logs_property_id_day_idx" ON "ai_usage_logs"("property_id", "day");

-- CreateIndex
CREATE INDEX "ai_usage_logs_created_at_idx" ON "ai_usage_logs"("created_at");

-- AddForeignKey
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Nhật ký dùng AI là bằng chứng chi phí: chỉ ghi thêm
CREATE OR REPLACE FUNCTION ai_usage_logs_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: % chỉ ghi thêm, không sửa, không xoá', TG_TABLE_NAME;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER ai_usage_logs_append BEFORE UPDATE OR DELETE ON "ai_usage_logs" FOR EACH ROW EXECUTE FUNCTION ai_usage_logs_append_only();

-- Giới hạn token không âm
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_daily_token_cap_check" CHECK ("daily_token_cap" IS NULL OR "daily_token_cap" >= 0);
