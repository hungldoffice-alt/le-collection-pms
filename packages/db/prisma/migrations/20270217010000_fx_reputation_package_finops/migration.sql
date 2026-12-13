-- Phase 141-144: công nợ đối tác bằng ngoại tệ và lãi lỗ tỷ giá đã thực hiện; trung tâm danh tiếng (chủ đề, đặt phòng liên quan,
-- việc khôi phục 30 phút); quyền dùng gói do cơ sở anh em cung cấp; vòng đời lưu trữ tệp và chi phí hạ tầng mỗi phòng.
-- Chỉ thêm bảng, thêm cột có mặc định; không đổi dữ liệu đang có (trừ thêm 2 tài khoản chi tiết ngoại tệ nếu hệ thống tài khoản đã có).
SET lock_timeout = '3s';

-- AlterTable
ALTER TABLE "sales_agents" ADD COLUMN     "billing_currency" TEXT NOT NULL DEFAULT 'VND';

-- AlterTable
ALTER TABLE "rate_plan_packages" ADD COLUMN     "delivery_property_id" TEXT,
ADD COLUMN     "entitlement_qty" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ar_invoices" ADD COLUMN     "booked_fx_rate" DECIMAL(19,4),
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'VND',
ADD COLUMN     "foreign_amount" DECIMAL(19,2),
ADD COLUMN     "invoiced_fx_rate" DECIMAL(19,4);

-- AlterTable
ALTER TABLE "ar_receipts" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'VND',
ADD COLUMN     "foreign_amount" DECIMAL(19,2),
ADD COLUMN     "settled_fx_rate" DECIMAL(19,4);

-- AlterTable
ALTER TABLE "ar_allocations" ADD COLUMN     "foreign_amount" DECIMAL(19,2),
ADD COLUMN     "fx_diff" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "fx_gl_entry_id" UUID,
ADD COLUMN     "fx_reversal_gl_entry_id" UUID,
ADD COLUMN     "receipt_amount" BIGINT;

-- AlterTable
ALTER TABLE "guest_reviews" ADD COLUMN     "outreach_at" TIMESTAMP(3),
ADD COLUMN     "outreach_by" TEXT,
ADD COLUMN     "outreach_channel" TEXT,
ADD COLUMN     "outreach_note" TEXT,
ADD COLUMN     "rating_raw" DECIMAL(4,1),
ADD COLUMN     "rating_scale" INTEGER,
ADD COLUMN     "recovery_alerted_at" TIMESTAMP(3),
ADD COLUMN     "recovery_due_at" TIMESTAMP(3),
ADD COLUMN     "recovery_escalated_at" TIMESTAMP(3),
ADD COLUMN     "recovery_status" TEXT,
ADD COLUMN     "reservation_id" UUID,
ADD COLUMN     "resolution_note" TEXT,
ADD COLUMN     "resolved_at" TIMESTAMP(3),
ADD COLUMN     "resolved_by" TEXT,
ADD COLUMN     "survey_id" UUID,
ADD COLUMN     "topics" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "media_assets" ADD COLUMN     "cold_at" TIMESTAMP(3),
ADD COLUMN     "compressed_at" TIMESTAMP(3),
ADD COLUMN     "original_sha256" TEXT,
ADD COLUMN     "original_size_bytes" INTEGER,
ADD COLUMN     "tier" TEXT NOT NULL DEFAULT 'HOT';

-- CreateTable
CREATE TABLE "package_entitlements" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "folio_line_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "package_id" UUID,
    "selling_property_id" TEXT NOT NULL,
    "delivery_property_id" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "usali_dept" TEXT NOT NULL,
    "revenue_account" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "net_amount" BIGINT NOT NULL,
    "valid_until" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "redeemed_at" TIMESTAMP(3),
    "redeemed_by" TEXT,
    "reference" TEXT,
    "transfer_entry_id" UUID,
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "void_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "package_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finops_costs" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "void_reason" TEXT,

    CONSTRAINT "finops_costs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finops_snapshots" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "rooms" INTEGER NOT NULL,
    "hot_bytes" BIGINT NOT NULL,
    "cold_bytes" BIGINT NOT NULL,
    "saved_bytes" BIGINT NOT NULL,
    "storage_cost" BIGINT NOT NULL,
    "other_cost" BIGINT NOT NULL,
    "cost" BIGINT NOT NULL,
    "cost_per_room" BIGINT,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "computed_by" TEXT,

    CONSTRAINT "finops_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storage_tier_runs" (
    "id" UUID NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "actor" TEXT NOT NULL,
    "compressed" INTEGER NOT NULL DEFAULT 0,
    "saved_bytes" BIGINT NOT NULL DEFAULT 0,
    "moved_cold" INTEGER NOT NULL DEFAULT 0,
    "cold_bytes" BIGINT NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,

    CONSTRAINT "storage_tier_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "package_entitlements_transfer_entry_id_key" ON "package_entitlements"("transfer_entry_id");

-- CreateIndex
CREATE INDEX "package_entitlements_delivery_property_id_status_idx" ON "package_entitlements"("delivery_property_id", "status");

-- CreateIndex
CREATE INDEX "package_entitlements_selling_property_id_status_idx" ON "package_entitlements"("selling_property_id", "status");

-- CreateIndex
CREATE INDEX "package_entitlements_reservation_id_idx" ON "package_entitlements"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "package_entitlements_folio_line_id_seq_key" ON "package_entitlements"("folio_line_id", "seq");

-- CreateIndex
CREATE INDEX "finops_costs_month_idx" ON "finops_costs"("month");

-- CreateIndex
CREATE UNIQUE INDEX "finops_snapshots_month_property_id_key" ON "finops_snapshots"("month", "property_id");

-- CreateIndex
CREATE INDEX "storage_tier_runs_started_at_idx" ON "storage_tier_runs"("started_at");

-- CreateIndex
CREATE UNIQUE INDEX "ar_allocations_fx_gl_entry_id_key" ON "ar_allocations"("fx_gl_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "ar_allocations_fx_reversal_gl_entry_id_key" ON "ar_allocations"("fx_reversal_gl_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "guest_reviews_survey_id_key" ON "guest_reviews"("survey_id");

-- CreateIndex
CREATE INDEX "guest_reviews_reservation_id_idx" ON "guest_reviews"("reservation_id");

-- CreateIndex
CREATE INDEX "guest_reviews_recovery_status_recovery_due_at_idx" ON "guest_reviews"("recovery_status", "recovery_due_at");

-- AddForeignKey
ALTER TABLE "guest_reviews" ADD CONSTRAINT "guest_reviews_reservation_fk" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_entitlements" ADD CONSTRAINT "package_entitlements_reservation_fk" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_entitlements" ADD CONSTRAINT "package_entitlements_folio_line_fk" FOREIGN KEY ("folio_line_id") REFERENCES "folio_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------- ràng buộc
ALTER TABLE "sales_agents" ADD CONSTRAINT "sales_agents_billing_currency_chk" CHECK ("billing_currency" IN ('VND', 'USD', 'EUR', 'KRW', 'CNY', 'JPY', 'AUD'));
ALTER TABLE "ar_invoices" ADD CONSTRAINT "ar_invoices_fx_chk" CHECK (
  ("currency" = 'VND' AND "foreign_amount" IS NULL AND "invoiced_fx_rate" IS NULL)
  OR ("currency" IN ('USD', 'EUR', 'KRW', 'CNY', 'JPY', 'AUD') AND "foreign_amount" >= 0 AND "invoiced_fx_rate" > 0)
);
ALTER TABLE "ar_receipts" ADD CONSTRAINT "ar_receipts_fx_chk" CHECK (
  ("currency" = 'VND' AND "foreign_amount" IS NULL AND "settled_fx_rate" IS NULL)
  OR ("currency" IN ('USD', 'EUR', 'KRW', 'CNY', 'JPY', 'AUD') AND "foreign_amount" > 0 AND "settled_fx_rate" > 0)
);
ALTER TABLE "ar_allocations" ADD CONSTRAINT "ar_allocations_fx_chk" CHECK (
  ("receipt_amount" IS NULL AND "foreign_amount" IS NULL AND "fx_diff" = 0)
  OR ("receipt_amount" > 0 AND "foreign_amount" > 0 AND "fx_diff" = "receipt_amount" - "amount")
);
ALTER TABLE "guest_reviews" ADD CONSTRAINT "guest_reviews_recovery_chk" CHECK ("recovery_status" IS NULL OR "recovery_status" IN ('UNANSWERED', 'OUTREACH_SENT', 'RESOLVED'));
ALTER TABLE "guest_reviews" ADD CONSTRAINT "guest_reviews_scale_chk" CHECK ("rating_scale" IS NULL OR "rating_scale" IN (5, 10));
ALTER TABLE "guest_reviews" ADD CONSTRAINT "guest_reviews_resolved_chk" CHECK ("recovery_status" IS DISTINCT FROM 'RESOLVED' OR (char_length(coalesce("resolution_note", '')) >= 10 AND "resolved_at" IS NOT NULL));
ALTER TABLE "rate_plan_packages" ADD CONSTRAINT "rate_plan_packages_entitlement_qty_chk" CHECK ("entitlement_qty" BETWEEN 1 AND 20);
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_tier_chk" CHECK ("tier" IN ('HOT', 'COLD'));
ALTER TABLE "package_entitlements" ADD CONSTRAINT "package_entitlements_chk" CHECK (
  "status" IN ('OPEN', 'REDEEMED', 'EXPIRED', 'VOID') AND "net_amount" >= 0 AND "seq" >= 1
  AND "selling_property_id" <> "delivery_property_id"
  AND ("status" <> 'REDEEMED' OR "redeemed_at" IS NOT NULL)
  AND ("status" <> 'VOID' OR char_length(coalesce("void_reason", '')) >= 10)
);
ALTER TABLE "finops_costs" ADD CONSTRAINT "finops_costs_chk" CHECK (
  "month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND "category" IN ('STORAGE', 'COMPUTE', 'DATABASE', 'BACKUP', 'NETWORK', 'OTHER')
  AND "amount" > 0 AND char_length("vendor") >= 2
  AND ("voided_at" IS NULL OR char_length(coalesce("void_reason", '')) >= 10)
);
ALTER TABLE "finops_snapshots" ADD CONSTRAINT "finops_snapshots_chk" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND "rooms" >= 0 AND "cost" = "storage_cost" + "other_cost");

-- ---------------------------------------------------------------- quyền dùng gói: không xoá, không sửa số tiền; trạng thái chỉ đi tiếp từ OPEN
CREATE OR REPLACE FUNCTION package_entitlements_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'PACKAGE_ENTITLEMENT_LOCKED: quyền dùng gói không xoá được';
  END IF;
  IF NEW."reservation_id" <> OLD."reservation_id" OR NEW."folio_line_id" <> OLD."folio_line_id" OR NEW."seq" <> OLD."seq"
     OR NEW."selling_property_id" <> OLD."selling_property_id" OR NEW."delivery_property_id" <> OLD."delivery_property_id"
     OR NEW."department" <> OLD."department" OR NEW."revenue_account" <> OLD."revenue_account" OR NEW."net_amount" <> OLD."net_amount"
     OR NEW."valid_until" <> OLD."valid_until" THEN
    RAISE EXCEPTION 'PACKAGE_ENTITLEMENT_LOCKED: không sửa thông tin quyền dùng gói';
  END IF;
  IF OLD."status" <> 'OPEN' AND (NEW."status" <> OLD."status" OR NEW."redeemed_at" IS DISTINCT FROM OLD."redeemed_at"
     OR NEW."voided_at" IS DISTINCT FROM OLD."voided_at" OR NEW."transfer_entry_id" IS DISTINCT FROM OLD."transfer_entry_id") THEN
    RAISE EXCEPTION 'PACKAGE_ENTITLEMENT_LOCKED: quyền dùng gói đã %', OLD."status";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER package_entitlements_guard BEFORE UPDATE OR DELETE ON "package_entitlements" FOR EACH ROW EXECUTE FUNCTION package_entitlements_guard();

-- ---------------------------------------------------------------- chi phí hạ tầng: không xoá; chỉ ghi huỷ một lần
CREATE OR REPLACE FUNCTION finops_costs_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'FINOPS_COST_LOCKED: dòng chi phí không xoá được, hãy huỷ có lý do';
  END IF;
  IF OLD."voided_at" IS NOT NULL OR NEW."month" <> OLD."month" OR NEW."category" <> OLD."category" OR NEW."vendor" <> OLD."vendor"
     OR NEW."amount" <> OLD."amount" OR NEW."note" IS DISTINCT FROM OLD."note" OR NEW."created_by" <> OLD."created_by" OR NEW."created_at" <> OLD."created_at" THEN
    RAISE EXCEPTION 'FINOPS_COST_LOCKED: dòng chi phí không sửa được';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER finops_costs_guard BEFORE UPDATE OR DELETE ON "finops_costs" FOR EACH ROW EXECUTE FUNCTION finops_costs_guard();

-- ---------------------------------------------------------------- tài khoản chi tiết ngoại tệ (Thông tư 99/2025 cho doanh nghiệp tự mở tài khoản chi tiết)
INSERT INTO "ledger_accounts" ("code", "name", "parent_code", "kind", "normal_side", "is_postable", "is_custom", "is_active")
SELECT '1112', 'Tiền mặt ngoại tệ', '111', 'ASSET', 'DEBIT', true, true, true WHERE EXISTS (SELECT 1 FROM "ledger_accounts" WHERE "code" = '111')
ON CONFLICT ("code") DO NOTHING;
INSERT INTO "ledger_accounts" ("code", "name", "parent_code", "kind", "normal_side", "is_postable", "is_custom", "is_active")
SELECT '1122', 'Tiền gửi không kỳ hạn ngoại tệ', '112', 'ASSET', 'DEBIT', true, true, true WHERE EXISTS (SELECT 1 FROM "ledger_accounts" WHERE "code" = '112')
ON CONFLICT ("code") DO NOTHING;
