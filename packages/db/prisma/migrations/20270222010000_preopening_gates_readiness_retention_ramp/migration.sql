-- Phase 161–164: ngân sách trước khai trương và cổng nghiệm thu, cổng sẵn sàng khai trương, giữ tiền bảo hành công trình, mở bán dần

CREATE TYPE "CapexBudgetType" AS ENUM ('RENOVATION', 'PRE_OPENING');
CREATE TYPE "CapexGate" AS ENUM ('SITE_HANDOVER', 'FIT_OUT_50', 'MEP_COMMISSIONED', 'FINAL_ACCEPTANCE');

ALTER TABLE "capex_projects"
  ADD COLUMN "budget_type" "CapexBudgetType" NOT NULL DEFAULT 'RENOVATION',
  ADD COLUMN "retention_bp" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "defect_liability_months" INTEGER NOT NULL DEFAULT 12,
  ADD COLUMN "final_accepted_on" DATE,
  ADD COLUMN "dlp_ends_on" DATE,
  ADD COLUMN "retention_released_at" TIMESTAMP(3),
  ADD COLUMN "retention_released_by" TEXT,
  ADD COLUMN "retention_release_note" TEXT;
ALTER TABLE "capex_projects" ADD CONSTRAINT "capex_projects_retention_chk" CHECK (("retention_bp" = 0 OR "retention_bp" BETWEEN 500 AND 1000) AND "defect_liability_months" BETWEEN 0 AND 60) NOT VALID;
ALTER TABLE "capex_projects" VALIDATE CONSTRAINT "capex_projects_retention_chk";

ALTER TABLE "capex_milestones"
  ADD COLUMN "gate" "CapexGate",
  ADD COLUMN "retention_amount" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "retention_released_at" TIMESTAMP(3);
ALTER TABLE "capex_milestones" ADD CONSTRAINT "capex_milestones_retention_chk" CHECK ("retention_amount" >= 0 AND "retention_amount" <= "amount") NOT VALID;
ALTER TABLE "capex_milestones" VALIDATE CONSTRAINT "capex_milestones_retention_chk";
CREATE UNIQUE INDEX "capex_milestones_project_id_gate_key" ON "capex_milestones"("project_id", "gate");

-- tiền giữ lại: đã trả thì không đặt lại; mốc đã nghiệm thu không đổi số giữ lại
CREATE OR REPLACE FUNCTION capex_retention_guard() RETURNS trigger AS $$
BEGIN
  IF OLD.retention_released_at IS NOT NULL AND (NEW.retention_released_at IS DISTINCT FROM OLD.retention_released_at OR NEW.retention_amount <> OLD.retention_amount) THEN
    RAISE EXCEPTION 'RETENTION_LOCKED: tiền giữ lại bảo hành đã trả';
  END IF;
  IF OLD.status = 'CERTIFIED' AND (NEW.retention_amount <> OLD.retention_amount OR NEW.gate IS DISTINCT FROM OLD.gate) THEN
    RAISE EXCEPTION 'RETENTION_LOCKED: mốc đã nghiệm thu không đổi cổng / số giữ lại';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER capex_milestones_retention_guard BEFORE UPDATE ON "capex_milestones" FOR EACH ROW EXECUTE FUNCTION capex_retention_guard();

CREATE TABLE "capex_snags" (
  "id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "room_id" UUID,
  "title" TEXT NOT NULL,
  "location" TEXT,
  "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "photo_asset_id" UUID,
  "reported_by" TEXT NOT NULL,
  "reported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closed_by" TEXT,
  "closed_at" TIMESTAMP(3),
  "close_note" TEXT,
  CONSTRAINT "capex_snags_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "capex_snags_chk" CHECK ("severity" IN ('LOW', 'MEDIUM', 'HIGH') AND "status" IN ('OPEN', 'FIXED', 'WAIVED') AND ("status" = 'OPEN' OR ("closed_by" IS NOT NULL AND "closed_at" IS NOT NULL AND length(coalesce("close_note", '')) >= 5)))
);
CREATE INDEX "capex_snags_project_id_status_idx" ON "capex_snags"("project_id", "status");
ALTER TABLE "capex_snags" ADD CONSTRAINT "capex_snags_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "capex_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE OR REPLACE FUNCTION capex_snags_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'APPEND_ONLY: lỗi công trình không xoá, đóng bằng đã sửa / miễn'; END IF;
  IF OLD.status <> 'OPEN' THEN RAISE EXCEPTION 'SNAG_LOCKED: lỗi đã đóng'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER capex_snags_guard BEFORE UPDATE OR DELETE ON "capex_snags" FOR EACH ROW EXECUTE FUNCTION capex_snags_guard();

CREATE TABLE "property_readiness_items" (
  "id" UUID NOT NULL,
  "property_id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "mandatory" BOOLEAN NOT NULL DEFAULT false,
  "due_date" DATE,
  "owner" TEXT,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "evidence_note" TEXT,
  "done_by" TEXT,
  "done_at" TIMESTAMP(3),
  "signed_off_by" TEXT,
  "signed_off_at" TIMESTAMP(3),
  "sign_off_note" TEXT,
  "created_by" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "property_readiness_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "property_readiness_items_chk" CHECK ("status" IN ('OPEN', 'DONE', 'SIGNED_OFF', 'NOT_APPLICABLE') AND ("status" <> 'SIGNED_OFF' OR ("signed_off_by" IS NOT NULL AND "signed_off_at" IS NOT NULL)))
);
CREATE UNIQUE INDEX "property_readiness_items_property_id_code_key" ON "property_readiness_items"("property_id", "code");
ALTER TABLE "property_readiness_items" ADD CONSTRAINT "property_readiness_items_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- đã ký thì khoá; cơ sở đã hoạt động thì không sửa danh mục sẵn sàng
CREATE OR REPLACE FUNCTION property_readiness_guard() RETURNS trigger AS $$
DECLARE st TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'APPEND_ONLY: hạng mục sẵn sàng khai trương không xoá'; END IF;
  IF OLD.status = 'SIGNED_OFF' THEN RAISE EXCEPTION 'READINESS_LOCKED: hạng mục đã được ký'; END IF;
  SELECT status::text INTO st FROM properties WHERE id = OLD.property_id;
  IF st <> 'SETUP' THEN RAISE EXCEPTION 'READINESS_LOCKED: cơ sở đã khai trương'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER property_readiness_items_guard BEFORE UPDATE OR DELETE ON "property_readiness_items" FOR EACH ROW EXECUTE FUNCTION property_readiness_guard();

CREATE TABLE "property_ramp_stages" (
  "id" UUID NOT NULL,
  "property_id" TEXT NOT NULL,
  "from_date" DATE NOT NULL,
  "cap_pct" INTEGER NOT NULL,
  "note" TEXT,
  "created_by" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "property_ramp_stages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "property_ramp_stages_chk" CHECK ("cap_pct" BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX "property_ramp_stages_property_id_from_date_key" ON "property_ramp_stages"("property_id", "from_date");
ALTER TABLE "property_ramp_stages" ADD CONSTRAINT "property_ramp_stages_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "preopening_hiring_plans" (
  "id" UUID NOT NULL,
  "property_id" TEXT NOT NULL,
  "department" TEXT NOT NULL,
  "need_by" DATE NOT NULL,
  "target_headcount" INTEGER NOT NULL,
  "note" TEXT,
  "created_by" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "preopening_hiring_plans_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "preopening_hiring_plans_chk" CHECK ("target_headcount" BETWEEN 1 AND 500)
);
CREATE UNIQUE INDEX "preopening_hiring_plans_property_id_department_need_by_key" ON "preopening_hiring_plans"("property_id", "department", "need_by");
ALTER TABLE "preopening_hiring_plans" ADD CONSTRAINT "preopening_hiring_plans_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
