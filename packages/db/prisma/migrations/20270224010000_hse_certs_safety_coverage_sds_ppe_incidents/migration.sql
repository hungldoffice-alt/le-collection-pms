-- Phase 169–172: giấy sức khoẻ / ATTP / chứng chỉ an toàn, người trực an toàn theo ca và diễn tập, phiếu an toàn hoá chất + đồ bảo hộ, sổ tai nạn lao động
SET lock_timeout = '3s';


-- CreateTable
CREATE TABLE "hse_certificates" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "issued_on" DATE NOT NULL,
    "expires_on" DATE,
    "issuer" TEXT,
    "certificate_no" TEXT,
    "result" TEXT,
    "restriction" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,
    "revoke_reason" TEXT,
    "alerted_at" TIMESTAMP(3),

    CONSTRAINT "hse_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_coverage_rules" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "min_per_shift" INTEGER NOT NULL,
    "window_start" TEXT,
    "window_end" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "safety_coverage_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_drills" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "held_on" DATE NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "participant_ids" UUID[],
    "scenario" TEXT NOT NULL,
    "findings" TEXT,
    "authority_present" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "safety_drills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chemical_sds" (
    "id" UUID NOT NULL,
    "property_id" TEXT,
    "stock_item_id" UUID,
    "name" TEXT NOT NULL,
    "supplier" TEXT,
    "cas_numbers" TEXT,
    "hazards" TEXT[],
    "areas" TEXT[],
    "ppe" TEXT[],
    "sds_ref" TEXT NOT NULL,
    "revision_date" DATE NOT NULL,
    "first_aid" TEXT,
    "storage" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawn_at" TIMESTAMP(3),
    "withdrawn_by" TEXT,
    "withdraw_reason" TEXT,

    CONSTRAINT "chemical_sds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppe_issues" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "ppe_type" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "size" TEXT,
    "issued_on" DATE NOT NULL,
    "signed" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "issued_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ppe_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_incidents" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "severity" TEXT,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "location" TEXT NOT NULL,
    "department" TEXT,
    "description" TEXT NOT NULL,
    "immediate_action" TEXT,
    "injured_employee_ids" UUID[],
    "injured_count" INTEGER NOT NULL DEFAULT 0,
    "days_lost" INTEGER NOT NULL DEFAULT 0,
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "reported_by" TEXT NOT NULL,
    "reported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "root_cause" TEXT,
    "root_cause_category" TEXT,
    "investigated_by" TEXT,
    "investigated_at" TIMESTAMP(3),
    "no_action_reason" TEXT,
    "checklist" JSONB NOT NULL DEFAULT '{}',
    "closed_by" TEXT,
    "closed_at" TIMESTAMP(3),
    "close_note" TEXT,

    CONSTRAINT "safety_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_incident_actions" (
    "id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "due_date" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "done_by" TEXT,
    "done_at" TIMESTAMP(3),
    "done_note" TEXT,
    "verified_by" TEXT,
    "verified_at" TIMESTAMP(3),
    "overdue_alerted_at" TIMESTAMP(3),
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "safety_incident_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hse_certificates_employee_id_kind_idx" ON "hse_certificates"("employee_id", "kind");

-- CreateIndex
CREATE INDEX "hse_certificates_property_id_kind_expires_on_idx" ON "hse_certificates"("property_id", "kind", "expires_on");

-- CreateIndex
CREATE UNIQUE INDEX "safety_coverage_rules_property_id_role_key" ON "safety_coverage_rules"("property_id", "role");

-- CreateIndex
CREATE INDEX "safety_drills_property_id_kind_held_on_idx" ON "safety_drills"("property_id", "kind", "held_on");

-- CreateIndex
CREATE INDEX "chemical_sds_property_id_idx" ON "chemical_sds"("property_id");

-- CreateIndex
CREATE INDEX "chemical_sds_stock_item_id_idx" ON "chemical_sds"("stock_item_id");

-- CreateIndex
CREATE INDEX "ppe_issues_employee_id_ppe_type_issued_on_idx" ON "ppe_issues"("employee_id", "ppe_type", "issued_on");

-- CreateIndex
CREATE INDEX "ppe_issues_property_id_issued_on_idx" ON "ppe_issues"("property_id", "issued_on");

-- CreateIndex
CREATE UNIQUE INDEX "safety_incidents_code_key" ON "safety_incidents"("code");

-- CreateIndex
CREATE INDEX "safety_incidents_property_id_status_idx" ON "safety_incidents"("property_id", "status");

-- CreateIndex
CREATE INDEX "safety_incidents_property_id_occurred_at_idx" ON "safety_incidents"("property_id", "occurred_at");

-- CreateIndex
CREATE INDEX "safety_incident_actions_incident_id_idx" ON "safety_incident_actions"("incident_id");

-- CreateIndex
CREATE INDEX "safety_incident_actions_status_due_date_idx" ON "safety_incident_actions"("status", "due_date");

-- AddForeignKey
ALTER TABLE "hse_certificates" ADD CONSTRAINT "hse_certificates_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chemical_sds" ADD CONSTRAINT "chemical_sds_stock_item_id_fkey" FOREIGN KEY ("stock_item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppe_issues" ADD CONSTRAINT "ppe_issues_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_incident_actions" ADD CONSTRAINT "safety_incident_actions_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "safety_incidents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ràng buộc dữ liệu
ALTER TABLE "hse_certificates" ADD CONSTRAINT "hse_certificates_chk" CHECK (
  "kind" IN ('HEALTH_CHECK', 'FOOD_SAFETY', 'FIRE_WARDEN', 'LIFEGUARD', 'FIRST_AID')
  AND ("result" IS NULL OR "result" IN ('FIT', 'RESTRICTED', 'UNFIT'))
  AND ("kind" <> 'HEALTH_CHECK' OR "result" IS NOT NULL)
  AND ("expires_on" IS NULL OR "expires_on" >= "issued_on")
  AND ("revoked_at" IS NULL OR ("revoked_by" IS NOT NULL AND length(coalesce("revoke_reason", '')) >= 5))
);
ALTER TABLE "safety_coverage_rules" ADD CONSTRAINT "safety_coverage_rules_chk" CHECK (
  "role" IN ('FIRE_WARDEN', 'LIFEGUARD', 'FIRST_AID') AND "min_per_shift" BETWEEN 1 AND 20
  AND (("window_start" IS NULL AND "window_end" IS NULL) OR ("window_start" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "window_end" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'))
);
ALTER TABLE "safety_drills" ADD CONSTRAINT "safety_drills_chk" CHECK ("kind" IN ('FIRE_EVACUATION', 'WATER_RESCUE', 'FIRST_AID') AND "duration_min" BETWEEN 5 AND 1440 AND length("scenario") >= 10);
ALTER TABLE "chemical_sds" ADD CONSTRAINT "chemical_sds_chk" CHECK (
  "hazards" <@ ARRAY['EXPLOSIVE', 'FLAMMABLE', 'OXIDIZER', 'GAS', 'CORROSIVE', 'TOXIC', 'IRRITANT', 'HEALTH_HAZARD', 'ENVIRONMENT']::text[]
  AND cardinality("areas") >= 1 AND "areas" <@ ARRAY['LAUNDRY', 'HOUSEKEEPING', 'POOL', 'WATER_PLANT', 'KITCHEN', 'ENGINEERING', 'SPA']::text[]
  AND "ppe" <@ ARRAY['CHEMICAL_GLOVES', 'GOGGLES', 'FACE_SHIELD', 'RESPIRATOR', 'APRON', 'RUBBER_BOOTS', 'SAFETY_SHOES', 'EAR_PROTECTION', 'HELMET']::text[]
  AND length("sds_ref") >= 3
  AND ("withdrawn_at" IS NULL OR ("withdrawn_by" IS NOT NULL AND length(coalesce("withdraw_reason", '')) >= 5))
);
ALTER TABLE "ppe_issues" ADD CONSTRAINT "ppe_issues_chk" CHECK ("qty" BETWEEN 1 AND 100 AND "ppe_type" IN ('CHEMICAL_GLOVES', 'GOGGLES', 'FACE_SHIELD', 'RESPIRATOR', 'APRON', 'RUBBER_BOOTS', 'SAFETY_SHOES', 'EAR_PROTECTION', 'HELMET'));
ALTER TABLE "safety_incidents" ADD CONSTRAINT "safety_incidents_chk" CHECK (
  "kind" IN ('INJURY', 'OCCUPATIONAL_DISEASE', 'NEAR_MISS', 'UNSAFE_CONDITION')
  AND ("severity" IS NULL OR "severity" IN ('MINOR', 'SERIOUS', 'FATAL'))
  AND ("kind" <> 'INJURY' OR "severity" IS NOT NULL)
  AND "status" IN ('OPEN', 'INVESTIGATING', 'ACTIONS', 'CLOSED')
  AND "injured_count" >= 0 AND "days_lost" >= 0
  AND ("root_cause_category" IS NULL OR "root_cause_category" IN ('PEOPLE', 'PROCESS', 'EQUIPMENT', 'ENVIRONMENT', 'MATERIAL'))
  AND ("status" <> 'CLOSED' OR ("closed_by" IS NOT NULL AND "closed_at" IS NOT NULL AND "root_cause" IS NOT NULL))
);
ALTER TABLE "safety_incident_actions" ADD CONSTRAINT "safety_incident_actions_chk" CHECK (
  "kind" IN ('CORRECTIVE', 'PREVENTIVE') AND "status" IN ('OPEN', 'DONE', 'VERIFIED')
  AND ("status" = 'OPEN' OR ("done_by" IS NOT NULL AND "done_at" IS NOT NULL))
  AND ("status" <> 'VERIFIED' OR ("verified_by" IS NOT NULL AND "verified_at" IS NOT NULL AND "verified_by" <> "done_by"))
);

-- Sổ chỉ thêm: không xoá; giấy / phiếu SDS chỉ được thu hồi; sự cố đã đóng và hành động đã xác nhận thì khoá
CREATE OR REPLACE FUNCTION hse_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: % là sổ chỉ thêm, không sửa / xoá', TG_TABLE_NAME;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER safety_drills_append_only BEFORE UPDATE OR DELETE ON "safety_drills" FOR EACH ROW EXECUTE FUNCTION hse_append_only();
CREATE TRIGGER ppe_issues_append_only BEFORE UPDATE OR DELETE ON "ppe_issues" FOR EACH ROW EXECUTE FUNCTION hse_append_only();

CREATE OR REPLACE FUNCTION hse_certificates_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'APPEND_ONLY: giấy đã ghi không xoá, thu hồi kèm lý do'; END IF;
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN RAISE EXCEPTION 'HSE_LOCKED: giấy đã thu hồi'; END IF;
  IF (NEW.employee_id, NEW.kind, NEW.issued_on, NEW.expires_on, NEW.result, NEW.certificate_no, NEW.issuer) IS DISTINCT FROM (OLD.employee_id, OLD.kind, OLD.issued_on, OLD.expires_on, OLD.result, OLD.certificate_no, OLD.issuer) THEN
    RAISE EXCEPTION 'HSE_LOCKED: không sửa giấy đã ghi, thu hồi rồi ghi lại';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER hse_certificates_guard BEFORE UPDATE OR DELETE ON "hse_certificates" FOR EACH ROW EXECUTE FUNCTION hse_certificates_guard();

CREATE OR REPLACE FUNCTION chemical_sds_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'APPEND_ONLY: phiếu SDS không xoá, ngừng dùng kèm lý do'; END IF;
  IF OLD.withdrawn_at IS NOT NULL THEN RAISE EXCEPTION 'HSE_LOCKED: phiếu SDS đã ngừng dùng'; END IF;
  IF (NEW.name, NEW.hazards, NEW.areas, NEW.ppe, NEW.sds_ref, NEW.revision_date, NEW.stock_item_id, NEW.property_id) IS DISTINCT FROM (OLD.name, OLD.hazards, OLD.areas, OLD.ppe, OLD.sds_ref, OLD.revision_date, OLD.stock_item_id, OLD.property_id) THEN
    RAISE EXCEPTION 'HSE_LOCKED: không sửa phiếu SDS, ngừng bản cũ rồi ghi bản mới';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER chemical_sds_guard BEFORE UPDATE OR DELETE ON "chemical_sds" FOR EACH ROW EXECUTE FUNCTION chemical_sds_guard();

CREATE OR REPLACE FUNCTION safety_incidents_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'APPEND_ONLY: sổ sự cố không xoá'; END IF;
  IF OLD.status = 'CLOSED' THEN RAISE EXCEPTION 'HSE_LOCKED: sự cố đã đóng'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER safety_incidents_guard BEFORE UPDATE OR DELETE ON "safety_incidents" FOR EACH ROW EXECUTE FUNCTION safety_incidents_guard();

CREATE OR REPLACE FUNCTION safety_incident_actions_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'APPEND_ONLY: hành động khắc phục không xoá'; END IF;
  IF OLD.status = 'VERIFIED' THEN RAISE EXCEPTION 'HSE_LOCKED: hành động đã được xác nhận'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER safety_incident_actions_guard BEFORE UPDATE OR DELETE ON "safety_incident_actions" FOR EACH ROW EXECUTE FUNCTION safety_incident_actions_guard();
