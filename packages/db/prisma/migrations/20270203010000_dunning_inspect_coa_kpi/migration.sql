-- Phase 89-92: nhắc nợ theo mốc + khoá tín dụng, kiểm phòng khi trả phòng, ánh xạ tài khoản xuất MISA/FAST, bảng KPI tháng
SET lock_timeout = '3s';

-- CreateEnum
CREATE TYPE "ArDunningStage" AS ENUM ('T_MINUS_3', 'T_PLUS_1', 'T_PLUS_15');

-- AlterEnum
ALTER TYPE "MediaCategory" ADD VALUE 'DAMAGE';

-- AlterTable
ALTER TABLE "reservation_rooms" ADD COLUMN     "departure_photo_id" UUID,
ADD COLUMN     "departure_result" TEXT,
ADD COLUMN     "inspection_requested_at" TIMESTAMP(3),
ADD COLUMN     "inspection_requested_by" TEXT;

-- AlterTable
ALTER TABLE "sales_agents" ADD COLUMN     "credit_hold_at" TIMESTAMP(3),
ADD COLUMN     "credit_hold_reason" TEXT,
ADD COLUMN     "credit_override_by" TEXT,
ADD COLUMN     "credit_override_reason" TEXT,
ADD COLUMN     "credit_override_until" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ar_dunning_notices" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "stage" "ArDunningStage" NOT NULL,
    "status" TEXT NOT NULL,
    "sent_to" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ar_dunning_notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coa_mappings" (
    "id" UUID NOT NULL,
    "target" TEXT NOT NULL DEFAULT 'ALL',
    "account_code" TEXT NOT NULL,
    "usali_dept" TEXT NOT NULL DEFAULT '',
    "export_code" TEXT NOT NULL,
    "note" TEXT,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coa_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kpi_scorecards" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "full_name" TEXT,
    "employee_id" UUID,
    "department" TEXT NOT NULL,
    "metrics" JSONB NOT NULL,
    "score" INTEGER NOT NULL,
    "frozen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "frozen_by" TEXT NOT NULL,
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,

    CONSTRAINT "kpi_scorecards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ar_dunning_notices_agent_id_created_at_idx" ON "ar_dunning_notices"("agent_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ar_dunning_notices_invoice_id_stage_key" ON "ar_dunning_notices"("invoice_id", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "coa_mappings_target_account_code_usali_dept_key" ON "coa_mappings"("target", "account_code", "usali_dept");

-- CreateIndex
CREATE INDEX "kpi_scorecards_property_id_month_idx" ON "kpi_scorecards"("property_id", "month");

-- AddForeignKey
ALTER TABLE "ar_dunning_notices" ADD CONSTRAINT "ar_dunning_notices_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "ar_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ar_dunning_notices" ADD CONSTRAINT "ar_dunning_notices_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Chặn hai lần nhắc cùng mốc là UNIQUE(invoice_id, stage); trạng thái hợp lệ
ALTER TABLE "ar_dunning_notices" ADD CONSTRAINT "ar_dunning_notices_status_chk" CHECK ("status" IN ('SENT', 'SKIPPED', 'FAILED'));
ALTER TABLE "reservation_rooms" ADD CONSTRAINT "reservation_rooms_departure_result_chk" CHECK ("departure_result" IS NULL OR "departure_result" IN ('NO_CONSUMPTION', 'CHARGED'));
ALTER TABLE "coa_mappings" ADD CONSTRAINT "coa_mappings_target_chk" CHECK ("target" IN ('ALL', 'MISA', 'FAST'));
ALTER TABLE "coa_mappings" ADD CONSTRAINT "coa_mappings_export_code_chk" CHECK ("export_code" ~ '^[0-9A-Za-z._-]{2,20}$');
ALTER TABLE "kpi_scorecards" ADD CONSTRAINT "kpi_scorecards_month_chk" CHECK ("month" ~ '^\d{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "kpi_scorecards" ADD CONSTRAINT "kpi_scorecards_score_chk" CHECK ("score" BETWEEN 0 AND 100);
ALTER TABLE "kpi_scorecards" ADD CONSTRAINT "kpi_scorecards_dept_chk" CHECK ("department" IN ('FO', 'HK', 'OPS'));
-- Mỗi nhân viên mỗi tháng mỗi cơ sở chỉ một bảng KPI còn hiệu lực
CREATE UNIQUE INDEX "kpi_scorecards_live_key" ON "kpi_scorecards"("property_id", "month", "username", "department") WHERE "voided_at" IS NULL;
-- Bảng KPI đã chốt: chỉ được đánh dấu huỷ, không sửa số, không xoá
CREATE OR REPLACE FUNCTION kpi_scorecards_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'KPI_SCORECARD_IMMUTABLE'; END IF;
  IF NEW.metrics IS DISTINCT FROM OLD.metrics OR NEW.score <> OLD.score OR NEW.username <> OLD.username OR NEW.month <> OLD.month OR NEW.property_id <> OLD.property_id OR OLD.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'KPI_SCORECARD_IMMUTABLE';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER kpi_scorecards_guard BEFORE UPDATE OR DELETE ON "kpi_scorecards" FOR EACH ROW EXECUTE FUNCTION kpi_scorecards_guard();
