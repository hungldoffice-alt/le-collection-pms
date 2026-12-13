-- AlterTable
ALTER TABLE "rate_promotions" ADD COLUMN     "redemption_rule" TEXT NOT NULL DEFAULT 'UNLIMITED';

-- AlterTable
ALTER TABLE "production_batches" ADD COLUMN     "recalled_at" TIMESTAMP(3),
ADD COLUMN     "treatment_log_ids" UUID[] DEFAULT ARRAY[]::UUID[];

-- CreateTable
CREATE TABLE "promo_redemptions" (
    "id" UUID NOT NULL,
    "promotion_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "guest_id" UUID NOT NULL,
    "phone_e164" TEXT,
    "id_number_norm" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "flagged_at" TIMESTAMP(3),
    "flag_reason" TEXT,

    CONSTRAINT "promo_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_velocity_holds" (
    "id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "guest_id" UUID NOT NULL,
    "folio_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "points" BIGINT NOT NULL,
    "value" BIGINT NOT NULL,
    "base_amount" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'HELD',
    "decided_by" TEXT,
    "decided_at" TIMESTAMP(3),
    "decide_note" TEXT,
    "lot_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_velocity_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "water_treatment_logs" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "log_date" DATE NOT NULL,
    "shift" TEXT NOT NULL,
    "operator" TEXT NOT NULL,
    "ro_feed_tds" INTEGER NOT NULL,
    "ro_permeate_tds" INTEGER NOT NULL,
    "ro_pressure_bar" DECIMAL(5,2),
    "uv_ok" BOOLEAN NOT NULL,
    "uv_lamp_hours" INTEGER,
    "ozone_ppm" DECIMAL(5,2) NOT NULL,
    "issues" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ok" BOOLEAN NOT NULL,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "water_treatment_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_recalls" (
    "id" UUID NOT NULL,
    "recall_no" TEXT NOT NULL,
    "batch_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "recall_class" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "quarantined_qty" INTEGER NOT NULL,
    "dispatched_qty" INTEGER NOT NULL,
    "manifest" JSONB NOT NULL,
    "manifest_sha256" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "initiated_by" TEXT NOT NULL,
    "initiated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_by" TEXT,
    "closed_at" TIMESTAMP(3),
    "close_note" TEXT,

    CONSTRAINT "batch_recalls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_recall_lines" (
    "id" UUID NOT NULL,
    "recall_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "counterparty_property_id" TEXT,
    "customer_name" TEXT,
    "delivered_qty" INTEGER NOT NULL,
    "first_delivered_on" DATE NOT NULL,
    "last_delivered_on" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "retrieved_qty" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "batch_recall_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "key_role_assignments" (
    "id" UUID NOT NULL,
    "property_id" TEXT,
    "role_code" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "certification_ref" TEXT,
    "certified_on" DATE,
    "valid_until" DATE,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,
    "revoke_reason" TEXT,

    CONSTRAINT "key_role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acting_delegations" (
    "id" UUID NOT NULL,
    "property_id" TEXT,
    "position_id" UUID NOT NULL,
    "key_role" TEXT,
    "delegate_user_id" UUID NOT NULL,
    "for_username" TEXT,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,
    "revoke_reason" TEXT,
    "expired_at" TIMESTAMP(3),

    CONSTRAINT "acting_delegations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_register_entries" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "property_id" TEXT,
    "likelihood" INTEGER NOT NULL,
    "impact" INTEGER NOT NULL,
    "owner" TEXT NOT NULL,
    "mitigation" TEXT NOT NULL,
    "review_due" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMP(3),
    "closed_by" TEXT,

    CONSTRAINT "risk_register_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_register_reviews" (
    "id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "likelihood" INTEGER NOT NULL,
    "impact" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "reviewed_by" TEXT NOT NULL,
    "reviewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "risk_register_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "promo_redemptions_promotion_id_phone_e164_idx" ON "promo_redemptions"("promotion_id", "phone_e164");

-- CreateIndex
CREATE INDEX "promo_redemptions_promotion_id_id_number_norm_idx" ON "promo_redemptions"("promotion_id", "id_number_norm");

-- CreateIndex
CREATE INDEX "promo_redemptions_reservation_id_idx" ON "promo_redemptions"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "promo_redemptions_promotion_id_reservation_id_key" ON "promo_redemptions"("promotion_id", "reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_velocity_holds_folio_id_key" ON "loyalty_velocity_holds"("folio_id");

-- CreateIndex
CREATE INDEX "loyalty_velocity_holds_status_created_at_idx" ON "loyalty_velocity_holds"("status", "created_at");

-- CreateIndex
CREATE INDEX "loyalty_velocity_holds_wallet_id_idx" ON "loyalty_velocity_holds"("wallet_id");

-- CreateIndex
CREATE INDEX "water_treatment_logs_property_id_log_date_idx" ON "water_treatment_logs"("property_id", "log_date");

-- CreateIndex
CREATE UNIQUE INDEX "batch_recalls_recall_no_key" ON "batch_recalls"("recall_no");

-- CreateIndex
CREATE UNIQUE INDEX "batch_recalls_batch_id_key" ON "batch_recalls"("batch_id");

-- CreateIndex
CREATE INDEX "batch_recalls_property_id_status_idx" ON "batch_recalls"("property_id", "status");

-- CreateIndex
CREATE INDEX "batch_recall_lines_counterparty_property_id_status_idx" ON "batch_recall_lines"("counterparty_property_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "batch_recall_lines_recall_id_account_id_key" ON "batch_recall_lines"("recall_id", "account_id");

-- CreateIndex
CREATE INDEX "key_role_assignments_property_id_role_code_idx" ON "key_role_assignments"("property_id", "role_code");

-- CreateIndex
CREATE INDEX "key_role_assignments_employee_id_idx" ON "key_role_assignments"("employee_id");

-- CreateIndex
CREATE INDEX "acting_delegations_delegate_user_id_ends_at_idx" ON "acting_delegations"("delegate_user_id", "ends_at");

-- CreateIndex
CREATE INDEX "acting_delegations_property_id_ends_at_idx" ON "acting_delegations"("property_id", "ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "risk_register_entries_code_key" ON "risk_register_entries"("code");

-- CreateIndex
CREATE INDEX "risk_register_entries_status_domain_idx" ON "risk_register_entries"("status", "domain");

-- CreateIndex
CREATE INDEX "risk_register_reviews_entry_id_idx" ON "risk_register_reviews"("entry_id");

-- AddForeignKey
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "rate_promotions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_recalls" ADD CONSTRAINT "batch_recalls_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "production_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_recall_lines" ADD CONSTRAINT "batch_recall_lines_recall_id_fkey" FOREIGN KEY ("recall_id") REFERENCES "batch_recalls"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "key_role_assignments" ADD CONSTRAINT "key_role_assignments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acting_delegations" ADD CONSTRAINT "acting_delegations_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "positions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acting_delegations" ADD CONSTRAINT "acting_delegations_delegate_user_id_fkey" FOREIGN KEY ("delegate_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_register_reviews" ADD CONSTRAINT "risk_register_reviews_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "risk_register_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ============================================================ Phase 157: chống lạm dụng khuyến mãi, điểm thưởng
ALTER TABLE "rate_promotions" ADD CONSTRAINT "rate_promotions_redemption_rule_chk" CHECK ("redemption_rule" IN ('UNLIMITED','ONCE_PER_GUEST','FIRST_STAY'));
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_rule_chk" CHECK ("rule" IN ('ONCE_PER_GUEST','FIRST_STAY'));
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_identity_chk" CHECK ("phone_e164" IS NOT NULL OR "id_number_norm" IS NOT NULL);
CREATE OR REPLACE FUNCTION promo_redemptions_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'APPEND_ONLY: Lượt áp mã khuyến mãi không xoá được';
  END IF;
  IF NEW."promotion_id" <> OLD."promotion_id" OR NEW."reservation_id" <> OLD."reservation_id" OR NEW."guest_id" <> OLD."guest_id"
     OR NEW."phone_e164" IS DISTINCT FROM OLD."phone_e164" OR NEW."id_number_norm" IS DISTINCT FROM OLD."id_number_norm" OR NEW."created_at" <> OLD."created_at"
     OR (OLD."flagged_at" IS NOT NULL AND (NEW."flagged_at" IS DISTINCT FROM OLD."flagged_at" OR NEW."flag_reason" IS DISTINCT FROM OLD."flag_reason")) THEN
    RAISE EXCEPTION 'APPEND_ONLY: Lượt áp mã khuyến mãi chỉ được đánh dấu trùng danh tính một lần, không sửa nội dung';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER promo_redemptions_guard BEFORE UPDATE OR DELETE ON "promo_redemptions" FOR EACH ROW EXECUTE FUNCTION promo_redemptions_guard();
ALTER TABLE "loyalty_velocity_holds" ADD CONSTRAINT "loyalty_velocity_holds_status_chk" CHECK ("status" IN ('HELD','RELEASED','REJECTED'));
ALTER TABLE "loyalty_velocity_holds" ADD CONSTRAINT "loyalty_velocity_holds_values_chk" CHECK ("points" > 0 AND "value" >= 0 AND "base_amount" >= 0);
ALTER TABLE "loyalty_velocity_holds" ADD CONSTRAINT "loyalty_velocity_holds_decided_chk" CHECK ("status" = 'HELD' OR ("decided_by" IS NOT NULL AND "decided_at" IS NOT NULL AND "decide_note" IS NOT NULL AND length(trim("decide_note")) >= 5));
ALTER TABLE "loyalty_velocity_holds" ADD CONSTRAINT "loyalty_velocity_holds_released_chk" CHECK ("status" <> 'RELEASED' OR "lot_id" IS NOT NULL);
CREATE OR REPLACE FUNCTION loyalty_velocity_holds_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LOYALTY_HOLD_LOCKED: Không xoá điểm thưởng bị giữ';
  END IF;
  IF OLD."status" <> 'HELD' THEN
    RAISE EXCEPTION 'LOYALTY_HOLD_LOCKED: Điểm thưởng bị giữ đã được quyết định';
  END IF;
  IF NEW."wallet_id" <> OLD."wallet_id" OR NEW."folio_id" <> OLD."folio_id" OR NEW."points" <> OLD."points" OR NEW."value" <> OLD."value" OR NEW."reason" <> OLD."reason" THEN
    RAISE EXCEPTION 'LOYALTY_HOLD_LOCKED: Không sửa nội dung điểm bị giữ';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER loyalty_velocity_holds_guard BEFORE UPDATE OR DELETE ON "loyalty_velocity_holds" FOR EACH ROW EXECUTE FUNCTION loyalty_velocity_holds_guard();

-- ============================================================ Phase 158: truy xuất lô nước, thu hồi
ALTER TABLE "water_treatment_logs" ADD CONSTRAINT "water_treatment_logs_shift_chk" CHECK ("shift" IN ('MORNING','AFTERNOON','NIGHT'));
ALTER TABLE "water_treatment_logs" ADD CONSTRAINT "water_treatment_logs_values_chk" CHECK ("ro_feed_tds" BETWEEN 0 AND 5000 AND "ro_permeate_tds" BETWEEN 0 AND 5000 AND ("uv_lamp_hours" IS NULL OR "uv_lamp_hours" >= 0) AND "ozone_ppm" BETWEEN 0 AND 10 AND ("ro_pressure_bar" IS NULL OR "ro_pressure_bar" BETWEEN 0 AND 100) AND length(trim("operator")) >= 2);
ALTER TABLE "water_treatment_logs" ADD CONSTRAINT "water_treatment_logs_ok_chk" CHECK ("ok" = (cardinality("issues") = 0));
CREATE OR REPLACE FUNCTION water_treatment_logs_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: Nhật ký xử lý nước chỉ thêm, ghi sai thì ghi dòng mới';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER water_treatment_logs_append_only BEFORE UPDATE OR DELETE ON "water_treatment_logs" FOR EACH ROW EXECUTE FUNCTION water_treatment_logs_append_only();
ALTER TABLE "batch_recalls" ADD CONSTRAINT "batch_recalls_class_chk" CHECK ("recall_class" IN ('CLASS_I','CLASS_II','CLASS_III'));
ALTER TABLE "batch_recalls" ADD CONSTRAINT "batch_recalls_status_chk" CHECK ("status" IN ('OPEN','CLOSED'));
ALTER TABLE "batch_recalls" ADD CONSTRAINT "batch_recalls_values_chk" CHECK ("quarantined_qty" >= 0 AND "dispatched_qty" >= 0 AND length(trim("reason")) >= 10 AND "manifest_sha256" ~ '^[0-9a-f]{64}$');
ALTER TABLE "batch_recalls" ADD CONSTRAINT "batch_recalls_closed_chk" CHECK ("status" <> 'CLOSED' OR ("closed_by" IS NOT NULL AND "closed_at" IS NOT NULL AND "close_note" IS NOT NULL AND length(trim("close_note")) >= 5));
CREATE OR REPLACE FUNCTION batch_recalls_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RECALL_LOCKED: Không xoá đợt thu hồi';
  END IF;
  IF OLD."status" = 'CLOSED' THEN
    RAISE EXCEPTION 'RECALL_LOCKED: Đợt thu hồi đã đóng';
  END IF;
  IF NEW."batch_id" <> OLD."batch_id" OR NEW."recall_no" <> OLD."recall_no" OR NEW."recall_class" <> OLD."recall_class" OR NEW."reason" <> OLD."reason"
     OR NEW."quarantined_qty" <> OLD."quarantined_qty" OR NEW."dispatched_qty" <> OLD."dispatched_qty" OR NEW."manifest"::text <> OLD."manifest"::text
     OR NEW."manifest_sha256" <> OLD."manifest_sha256" OR NEW."initiated_by" <> OLD."initiated_by" OR NEW."initiated_at" <> OLD."initiated_at" THEN
    RAISE EXCEPTION 'RECALL_LOCKED: Không sửa nội dung đợt thu hồi đã lập';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER batch_recalls_guard BEFORE UPDATE OR DELETE ON "batch_recalls" FOR EACH ROW EXECUTE FUNCTION batch_recalls_guard();
ALTER TABLE "batch_recall_lines" ADD CONSTRAINT "batch_recall_lines_status_chk" CHECK ("status" IN ('PENDING','NOTIFIED','RETRIEVED','CONSUMED','DESTROYED'));
ALTER TABLE "batch_recall_lines" ADD CONSTRAINT "batch_recall_lines_qty_chk" CHECK ("delivered_qty" > 0 AND "retrieved_qty" BETWEEN 0 AND "delivered_qty");
CREATE OR REPLACE FUNCTION batch_recall_lines_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RECALL_LOCKED: Không xoá dòng thu hồi';
  END IF;
  IF EXISTS (SELECT 1 FROM "batch_recalls" r WHERE r."id" = OLD."recall_id" AND r."status" = 'CLOSED') THEN
    RAISE EXCEPTION 'RECALL_LOCKED: Đợt thu hồi đã đóng';
  END IF;
  IF NEW."recall_id" <> OLD."recall_id" OR NEW."account_id" <> OLD."account_id" OR NEW."delivered_qty" <> OLD."delivered_qty" OR NEW."label" <> OLD."label" THEN
    RAISE EXCEPTION 'RECALL_LOCKED: Không sửa nơi nhận / số đã giao của dòng thu hồi';
  END IF;
  IF NEW."retrieved_qty" < OLD."retrieved_qty" THEN
    RAISE EXCEPTION 'RECALL_LOCKED: Số đã thu về không giảm';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER batch_recall_lines_guard BEFORE UPDATE OR DELETE ON "batch_recall_lines" FOR EACH ROW EXECUTE FUNCTION batch_recall_lines_guard();
-- lô đã thu hồi: không giao thêm, không gỡ dấu thu hồi
CREATE OR REPLACE FUNCTION production_batches_recall_guard() RETURNS trigger AS $$
BEGIN
  IF OLD."recalled_at" IS NOT NULL AND (NEW."recalled_at" IS DISTINCT FROM OLD."recalled_at" OR NEW."dispatched_qty" > OLD."dispatched_qty") THEN
    RAISE EXCEPTION 'BATCH_RECALLED: Lô đã thu hồi, không giao thêm và không gỡ thu hồi';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER production_batches_recall_guard BEFORE UPDATE ON "production_batches" FOR EACH ROW EXECUTE FUNCTION production_batches_recall_guard();
CREATE OR REPLACE FUNCTION container_moves_recall_guard() RETURNS trigger AS $$
BEGIN
  IF NEW."kind" = 'DELIVER' AND NEW."batch_id" IS NOT NULL AND EXISTS (SELECT 1 FROM "production_batches" b WHERE b."id" = NEW."batch_id" AND b."recalled_at" IS NOT NULL) THEN
    RAISE EXCEPTION 'BATCH_RECALLED: Lô đã thu hồi, không giao';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER container_moves_recall_guard BEFORE INSERT ON "container_moves" FOR EACH ROW EXECUTE FUNCTION container_moves_recall_guard();

-- ============================================================ Phase 159: vị trí then chốt, quyền thay
ALTER TABLE "key_role_assignments" ADD CONSTRAINT "key_role_assignments_role_chk" CHECK ("role_code" IN ('CHIEF_ACCOUNTANT','NIGHT_AUDITOR','HEAD_HOUSEKEEPER','CHIEF_ENGINEER','PLANT_SUPERVISOR'));
ALTER TABLE "key_role_assignments" ADD CONSTRAINT "key_role_assignments_kind_chk" CHECK ("kind" IN ('PRIMARY','BACKUP'));
ALTER TABLE "key_role_assignments" ADD CONSTRAINT "key_role_assignments_backup_cert_chk" CHECK ("kind" <> 'BACKUP' OR ("certification_ref" IS NOT NULL AND length(trim("certification_ref")) >= 3 AND "certified_on" IS NOT NULL));
ALTER TABLE "key_role_assignments" ADD CONSTRAINT "key_role_assignments_dates_chk" CHECK ("valid_until" IS NULL OR "certified_on" IS NULL OR "valid_until" >= "certified_on");
ALTER TABLE "key_role_assignments" ADD CONSTRAINT "key_role_assignments_revoke_chk" CHECK ("revoked_at" IS NULL OR ("revoked_by" IS NOT NULL AND "revoke_reason" IS NOT NULL AND length(trim("revoke_reason")) >= 5));
CREATE UNIQUE INDEX "key_role_assignments_live_uq" ON "key_role_assignments" (coalesce("property_id", ''), "role_code", "employee_id", "kind") WHERE "revoked_at" IS NULL;
CREATE OR REPLACE FUNCTION key_role_assignments_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'KEYROLE_LOCKED: Không xoá phân công vị trí then chốt, thu hồi có lý do';
  END IF;
  IF OLD."revoked_at" IS NOT NULL THEN
    RAISE EXCEPTION 'KEYROLE_LOCKED: Phân công đã thu hồi';
  END IF;
  IF NEW."property_id" IS DISTINCT FROM OLD."property_id" OR NEW."role_code" <> OLD."role_code" OR NEW."employee_id" <> OLD."employee_id" OR NEW."kind" <> OLD."kind"
     OR NEW."certification_ref" IS DISTINCT FROM OLD."certification_ref" OR NEW."certified_on" IS DISTINCT FROM OLD."certified_on" OR NEW."valid_until" IS DISTINCT FROM OLD."valid_until" THEN
    RAISE EXCEPTION 'KEYROLE_LOCKED: Không sửa phân công, thu hồi rồi ghi mới';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER key_role_assignments_guard BEFORE UPDATE OR DELETE ON "key_role_assignments" FOR EACH ROW EXECUTE FUNCTION key_role_assignments_guard();
ALTER TABLE "acting_delegations" ADD CONSTRAINT "acting_delegations_window_chk" CHECK ("ends_at" > "starts_at" AND "ends_at" <= "starts_at" + interval '90 days');
ALTER TABLE "acting_delegations" ADD CONSTRAINT "acting_delegations_reason_chk" CHECK (length(trim("reason")) >= 10);
ALTER TABLE "acting_delegations" ADD CONSTRAINT "acting_delegations_key_role_chk" CHECK ("key_role" IS NULL OR "key_role" IN ('CHIEF_ACCOUNTANT','NIGHT_AUDITOR','HEAD_HOUSEKEEPER','CHIEF_ENGINEER','PLANT_SUPERVISOR'));
ALTER TABLE "acting_delegations" ADD CONSTRAINT "acting_delegations_revoke_chk" CHECK ("revoked_at" IS NULL OR ("revoked_by" IS NOT NULL AND "revoke_reason" IS NOT NULL AND length(trim("revoke_reason")) >= 5));
CREATE OR REPLACE FUNCTION acting_delegations_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ACTING_LOCKED: Không xoá quyền thay, thu hồi có lý do';
  END IF;
  IF NEW."property_id" IS DISTINCT FROM OLD."property_id" OR NEW."position_id" <> OLD."position_id" OR NEW."delegate_user_id" <> OLD."delegate_user_id"
     OR NEW."starts_at" <> OLD."starts_at" OR NEW."ends_at" <> OLD."ends_at" OR NEW."reason" <> OLD."reason" OR NEW."created_by" <> OLD."created_by" THEN
    RAISE EXCEPTION 'ACTING_LOCKED: Không sửa quyền thay đã giao (không gia hạn), thu hồi rồi giao mới';
  END IF;
  IF OLD."revoked_at" IS NOT NULL AND (NEW."revoked_at" IS DISTINCT FROM OLD."revoked_at" OR NEW."revoke_reason" IS DISTINCT FROM OLD."revoke_reason") THEN
    RAISE EXCEPTION 'ACTING_LOCKED: Quyền thay đã thu hồi';
  END IF;
  IF OLD."expired_at" IS NOT NULL AND NEW."expired_at" IS DISTINCT FROM OLD."expired_at" THEN
    RAISE EXCEPTION 'ACTING_LOCKED: Quyền thay đã hết hạn';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER acting_delegations_guard BEFORE UPDATE OR DELETE ON "acting_delegations" FOR EACH ROW EXECUTE FUNCTION acting_delegations_guard();

-- ============================================================ Phase 160: sổ rủi ro
ALTER TABLE "risk_register_entries" ADD CONSTRAINT "risk_register_entries_domain_chk" CHECK ("domain" IN ('FINANCIAL_TAX','LEGAL_STATUTORY','OPERATIONAL_QA','CYBER_PII','SUPPLY_PLANT'));
ALTER TABLE "risk_register_entries" ADD CONSTRAINT "risk_register_entries_scale_chk" CHECK ("likelihood" BETWEEN 1 AND 5 AND "impact" BETWEEN 1 AND 5);
ALTER TABLE "risk_register_entries" ADD CONSTRAINT "risk_register_entries_status_chk" CHECK ("status" IN ('OPEN','MITIGATING','ACCEPTED','CLOSED'));
ALTER TABLE "risk_register_entries" ADD CONSTRAINT "risk_register_entries_text_chk" CHECK (length(trim("title")) >= 5 AND length(trim("owner")) >= 2 AND length(trim("mitigation")) >= 10);
ALTER TABLE "risk_register_entries" ADD CONSTRAINT "risk_register_entries_closed_chk" CHECK (("status" = 'CLOSED') = ("closed_at" IS NOT NULL AND "closed_by" IS NOT NULL));
CREATE OR REPLACE FUNCTION risk_register_entries_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RISK_LOCKED: Không xoá rủi ro, đóng có ghi chú';
  END IF;
  IF OLD."status" = 'CLOSED' THEN
    RAISE EXCEPTION 'RISK_LOCKED: Rủi ro đã đóng';
  END IF;
  IF NEW."code" <> OLD."code" OR NEW."created_by" <> OLD."created_by" OR NEW."created_at" <> OLD."created_at" THEN
    RAISE EXCEPTION 'RISK_LOCKED: Không sửa mã / người lập';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER risk_register_entries_guard BEFORE UPDATE OR DELETE ON "risk_register_entries" FOR EACH ROW EXECUTE FUNCTION risk_register_entries_guard();
ALTER TABLE "risk_register_reviews" ADD CONSTRAINT "risk_register_reviews_chk" CHECK ("likelihood" BETWEEN 1 AND 5 AND "impact" BETWEEN 1 AND 5 AND "status" IN ('OPEN','MITIGATING','ACCEPTED','CLOSED') AND length(trim("note")) >= 5);
CREATE OR REPLACE FUNCTION risk_register_reviews_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: Lịch sử rà soát rủi ro chỉ thêm';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER risk_register_reviews_append_only BEFORE UPDATE OR DELETE ON "risk_register_reviews" FOR EACH ROW EXECUTE FUNCTION risk_register_reviews_append_only();
