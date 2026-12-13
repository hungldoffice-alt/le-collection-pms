-- Phase 101-104: khách sạn đối thủ + giá chụp (ARI), giờ chạy mẻ sản xuất theo khung giá điện, công tơ 3 giá, nhật ký chạy song song bộ tính mới
SET lock_timeout = '3s';
ALTER TABLE "production_batches" ADD COLUMN     "ended_at" TIMESTAMP(3),
ADD COLUMN     "peak_alerted_at" TIMESTAMP(3),
ADD COLUMN     "peak_minutes" INTEGER,
ADD COLUMN     "peak_override_reason" TEXT,
ADD COLUMN     "started_at" TIMESTAMP(3),
ADD COLUMN     "tariff_window" TEXT;


ALTER TABLE "utility_readings" ADD COLUMN     "tariff_window" TEXT;

-- CreateTable
CREATE TABLE "compset_properties" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "reference" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compset_properties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compset_rates" (
    "id" UUID NOT NULL,
    "compset_id" UUID NOT NULL,
    "stay_date" DATE NOT NULL,
    "rate" BIGINT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "captured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "captured_by" TEXT,

    CONSTRAINT "compset_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shadow_run_diffs" (
    "id" BIGSERIAL NOT NULL,
    "engine" TEXT NOT NULL,
    "input_hash" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "live" JSONB,
    "candidate" JSONB,
    "diff_paths" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "error" TEXT,
    "live_ms" INTEGER,
    "cand_ms" INTEGER,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shadow_run_diffs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "compset_properties_property_id_name_key" ON "compset_properties"("property_id", "name");

-- CreateIndex
CREATE INDEX "compset_rates_stay_date_idx" ON "compset_rates"("stay_date");

-- CreateIndex
CREATE UNIQUE INDEX "compset_rates_compset_id_stay_date_key" ON "compset_rates"("compset_id", "stay_date");

-- CreateIndex
CREATE INDEX "shadow_run_diffs_engine_at_idx" ON "shadow_run_diffs"("engine", "at");

-- AddForeignKey
ALTER TABLE "compset_rates" ADD CONSTRAINT "compset_rates_compset_id_fkey" FOREIGN KEY ("compset_id") REFERENCES "compset_properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Ràng buộc nghiệp vụ
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_tariff_chk" CHECK ("tariff_window" IS NULL OR "tariff_window" IN ('OFF_PEAK', 'STANDARD', 'PEAK'));
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_run_time_chk" CHECK ("ended_at" IS NULL OR ("started_at" IS NOT NULL AND "ended_at" > "started_at"));
ALTER TABLE "utility_readings" ADD CONSTRAINT "utility_readings_tariff_chk" CHECK ("tariff_window" IS NULL OR ("meter" = 'ELECTRIC' AND "tariff_window" IN ('OFF_PEAK', 'STANDARD', 'PEAK') AND "meter_code" LIKE '%:' || "tariff_window"));
ALTER TABLE "compset_rates" ADD CONSTRAINT "compset_rates_rate_chk" CHECK ("rate" > 0 AND "source" IN ('MANUAL', 'CSV'));
