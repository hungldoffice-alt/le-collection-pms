-- Phase 133-136: hồ sơ sự cố khách niêm phong (phụ lục chỉ ghi thêm, tệp INCIDENT); cộng tác viên giới thiệu, hoa hồng chờ / đủ điều kiện,
-- lần chi và sổ khấu trừ thuế TNCN; giá trần nhà cung cấp và dòng mua bị giữ giá; khoá sổ năm tài chính, số dư đầu năm, năm khoản chuyển sang.
-- Chỉ thêm bảng, thêm giá trị enum; không đổi bảng đang có dữ liệu.
SET lock_timeout = '3s';

-- CreateEnum
CREATE TYPE "LiabilityStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- CreateEnum
CREATE TYPE "AffiliateCommissionStatus" AS ENUM ('PENDING_ACCRUAL', 'ELIGIBLE_FOR_PAYOUT', 'PAID', 'VOID');

-- CreateEnum
CREATE TYPE "PriceHoldStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterEnum
ALTER TYPE "MediaCategory" ADD VALUE 'INCIDENT';


-- CreateTable
CREATE TABLE "liability_incidents" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "zone" TEXT NOT NULL,
    "zone_detail" TEXT,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "person_name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "first_aid_given" BOOLEAN,
    "first_aid_detail" TEXT,
    "medical_referral" BOOLEAN,
    "hospital_name" TEXT,
    "ambulance_called" BOOLEAN NOT NULL DEFAULT false,
    "police_notified" BOOLEAN NOT NULL DEFAULT false,
    "police_ref" TEXT,
    "witnesses" JSONB NOT NULL DEFAULT '[]',
    "cctv" JSONB NOT NULL DEFAULT '[]',
    "no_cctv_reason" TEXT,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "status" "LiabilityStatus" NOT NULL DEFAULT 'DRAFT',
    "reported_by" TEXT NOT NULL,
    "submitted_at" TIMESTAMP(3),
    "submitted_by" TEXT,
    "seal_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "liability_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "liability_addenda" (
    "id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "media_id" UUID,
    "sha256" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "liability_addenda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "affiliates" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'INDIVIDUAL',
    "property_id" TEXT,
    "commission_bp" INTEGER NOT NULL,
    "tax_code" TEXT,
    "is_resident" BOOLEAN NOT NULL DEFAULT true,
    "is_employee" BOOLEAN NOT NULL DEFAULT false,
    "contact" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "affiliates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "affiliate_commissions" (
    "id" UUID NOT NULL,
    "affiliate_id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "status" "AffiliateCommissionStatus" NOT NULL DEFAULT 'PENDING_ACCRUAL',
    "bp" INTEGER NOT NULL,
    "estimate" BIGINT NOT NULL DEFAULT 0,
    "base" BIGINT,
    "amount" BIGINT,
    "eligible_at" TIMESTAMP(3),
    "gl_entry_id" UUID,
    "payout_id" UUID,
    "voided_at" TIMESTAMP(3),
    "void_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "affiliate_commissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "affiliate_payouts" (
    "id" UUID NOT NULL,
    "affiliate_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "gross" BIGINT NOT NULL,
    "pit_withheld" BIGINT NOT NULL,
    "net" BIGINT NOT NULL,
    "paid_ref" TEXT NOT NULL,
    "paid_on" DATE NOT NULL,
    "gl_entry_id" UUID,
    "paid_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "affiliate_payouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pit_withholdings" (
    "id" UUID NOT NULL,
    "payout_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "payee_type" TEXT NOT NULL DEFAULT 'AFFILIATE',
    "payee_id" UUID NOT NULL,
    "payee_name" TEXT NOT NULL,
    "tax_code" TEXT,
    "resident" BOOLEAN NOT NULL,
    "period_month" TEXT NOT NULL,
    "paid_on" DATE NOT NULL,
    "gross" BIGINT NOT NULL,
    "rate_bp" INTEGER NOT NULL,
    "threshold_vnd" BIGINT NOT NULL,
    "withheld" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "split_warning" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pit_withholdings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_price_ceilings" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "max_unit_price" BIGINT NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "contract_ref" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,

    CONSTRAINT "supplier_price_ceilings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_variance_holds" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "order_id" UUID,
    "po_line_id" UUID,
    "supplier_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "ceiling" BIGINT,
    "avg_cost" BIGINT,
    "variance_bp" INTEGER,
    "reasons" TEXT[],
    "status" "PriceHoldStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by" TEXT NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" TEXT,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "stock_doc_id" UUID,

    CONSTRAINT "price_variance_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_year_closes" (
    "id" UUID NOT NULL,
    "fiscal_year" INTEGER NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "opening_date" DATE NOT NULL,
    "checks" JSONB NOT NULL,
    "snapshot_hash" TEXT NOT NULL,
    "retained_entry_id" UUID,
    "closed_by" TEXT NOT NULL,
    "closed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_year_closes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opening_balances" (
    "id" UUID NOT NULL,
    "close_id" UUID NOT NULL,
    "fiscal_year" INTEGER NOT NULL,
    "opening_date" DATE NOT NULL,
    "property_id" TEXT,
    "account_code" TEXT NOT NULL,
    "partner_type" TEXT,
    "partner_id" TEXT,
    "category" TEXT NOT NULL,
    "debit" BIGINT NOT NULL DEFAULT 0,
    "credit" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "opening_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_carry_forwards" (
    "id" UUID NOT NULL,
    "close_id" UUID NOT NULL,
    "fiscal_year" INTEGER NOT NULL,
    "property_id" TEXT,
    "category" TEXT NOT NULL,
    "gl_amount" BIGINT,
    "sub_amount" BIGINT,

    CONSTRAINT "fiscal_carry_forwards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "liability_incidents_code_key" ON "liability_incidents"("code");

-- CreateIndex
CREATE INDEX "liability_incidents_property_id_status_occurred_at_idx" ON "liability_incidents"("property_id", "status", "occurred_at");

-- CreateIndex
CREATE INDEX "liability_addenda_incident_id_created_at_idx" ON "liability_addenda"("incident_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "affiliates_code_key" ON "affiliates"("code");

-- CreateIndex
CREATE UNIQUE INDEX "affiliate_commissions_reservation_id_key" ON "affiliate_commissions"("reservation_id");

-- CreateIndex
CREATE INDEX "affiliate_commissions_affiliate_id_status_idx" ON "affiliate_commissions"("affiliate_id", "status");

-- CreateIndex
CREATE INDEX "affiliate_commissions_property_id_status_idx" ON "affiliate_commissions"("property_id", "status");

-- CreateIndex
CREATE INDEX "affiliate_commissions_payout_id_idx" ON "affiliate_commissions"("payout_id");

-- CreateIndex
CREATE INDEX "affiliate_payouts_affiliate_id_paid_on_idx" ON "affiliate_payouts"("affiliate_id", "paid_on");

-- CreateIndex
CREATE INDEX "affiliate_payouts_property_id_paid_on_idx" ON "affiliate_payouts"("property_id", "paid_on");

-- CreateIndex
CREATE UNIQUE INDEX "pit_withholdings_payout_id_key" ON "pit_withholdings"("payout_id");

-- CreateIndex
CREATE INDEX "pit_withholdings_period_month_property_id_idx" ON "pit_withholdings"("period_month", "property_id");

-- CreateIndex
CREATE INDEX "pit_withholdings_payee_id_idx" ON "pit_withholdings"("payee_id");

-- CreateIndex
CREATE INDEX "supplier_price_ceilings_supplier_id_item_id_idx" ON "supplier_price_ceilings"("supplier_id", "item_id");

-- CreateIndex
CREATE INDEX "price_variance_holds_property_id_status_idx" ON "price_variance_holds"("property_id", "status");

-- CreateIndex
CREATE INDEX "price_variance_holds_po_line_id_idx" ON "price_variance_holds"("po_line_id");

-- CreateIndex
CREATE INDEX "price_variance_holds_supplier_id_item_id_status_idx" ON "price_variance_holds"("supplier_id", "item_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_year_closes_fiscal_year_key" ON "fiscal_year_closes"("fiscal_year");

-- CreateIndex
CREATE INDEX "opening_balances_close_id_idx" ON "opening_balances"("close_id");

-- CreateIndex
CREATE INDEX "opening_balances_fiscal_year_account_code_idx" ON "opening_balances"("fiscal_year", "account_code");

-- CreateIndex
CREATE INDEX "fiscal_carry_forwards_close_id_idx" ON "fiscal_carry_forwards"("close_id");

-- AddForeignKey
ALTER TABLE "liability_addenda" ADD CONSTRAINT "liability_addenda_incident_fk" FOREIGN KEY ("incident_id") REFERENCES "liability_incidents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_affiliate_fk" FOREIGN KEY ("affiliate_id") REFERENCES "affiliates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_payout_fk" FOREIGN KEY ("payout_id") REFERENCES "affiliate_payouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_payouts" ADD CONSTRAINT "affiliate_payouts_affiliate_fk" FOREIGN KEY ("affiliate_id") REFERENCES "affiliates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pit_withholdings" ADD CONSTRAINT "pit_withholdings_payout_fk" FOREIGN KEY ("payout_id") REFERENCES "affiliate_payouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_close_fk" FOREIGN KEY ("close_id") REFERENCES "fiscal_year_closes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_carry_forwards" ADD CONSTRAINT "fiscal_carry_forwards_close_fk" FOREIGN KEY ("close_id") REFERENCES "fiscal_year_closes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ràng buộc dữ liệu
ALTER TABLE "liability_incidents" ADD CONSTRAINT "liability_incidents_severity_chk" CHECK ("severity" IN ('MINOR', 'MODERATE', 'SERIOUS', 'CRITICAL'));
ALTER TABLE "liability_incidents" ADD CONSTRAINT "liability_incidents_sealed_chk" CHECK ("status" = 'DRAFT' OR ("submitted_at" IS NOT NULL AND "submitted_by" IS NOT NULL AND "seal_hash" ~ '^[0-9a-f]{64}$'));
ALTER TABLE "liability_incidents" ADD CONSTRAINT "liability_incidents_json_chk" CHECK (jsonb_typeof("witnesses") = 'array' AND jsonb_typeof("cctv") = 'array' AND jsonb_typeof("attachments") = 'array');
ALTER TABLE "liability_addenda" ADD CONSTRAINT "liability_addenda_body_chk" CHECK (length(btrim("body")) >= 5 AND ("media_id" IS NULL OR "sha256" ~ '^[0-9a-f]{64}$'));
ALTER TABLE "affiliates" ADD CONSTRAINT "affiliates_code_chk" CHECK ("code" ~ '^[A-Z0-9_-]{3,30}$');
ALTER TABLE "affiliates" ADD CONSTRAINT "affiliates_kind_chk" CHECK ("kind" IN ('INDIVIDUAL', 'ORGANIZATION') AND "commission_bp" BETWEEN 0 AND 3000);
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_state_chk" CHECK (
  "bp" BETWEEN 0 AND 3000 AND "estimate" >= 0
  AND ("status" NOT IN ('ELIGIBLE_FOR_PAYOUT', 'PAID') OR ("base" IS NOT NULL AND "amount" IS NOT NULL AND "amount" >= 0 AND "eligible_at" IS NOT NULL))
  AND ("status" <> 'PAID' OR "payout_id" IS NOT NULL)
  AND ("status" <> 'VOID' OR length(btrim(coalesce("void_reason", ''))) >= 3));
ALTER TABLE "affiliate_payouts" ADD CONSTRAINT "affiliate_payouts_amount_chk" CHECK ("gross" > 0 AND "pit_withheld" >= 0 AND "net" >= 0 AND "gross" = "pit_withheld" + "net" AND length(btrim("paid_ref")) >= 2);
ALTER TABLE "pit_withholdings" ADD CONSTRAINT "pit_withholdings_amount_chk" CHECK ("gross" > 0 AND "withheld" >= 0 AND "withheld" <= "gross" AND "rate_bp" BETWEEN 0 AND 5000 AND "period_month" ~ '^[0-9]{4}-[0-9]{2}$'
  AND "reason" IN ('RESIDENT_10', 'NON_RESIDENT_20', 'BELOW_THRESHOLD', 'ORGANIZATION'));
ALTER TABLE "supplier_price_ceilings" ADD CONSTRAINT "supplier_price_ceilings_chk" CHECK ("max_unit_price" > 0 AND ("valid_to" IS NULL OR "valid_to" >= "valid_from") AND length(btrim("contract_ref")) >= 2);
ALTER TABLE "price_variance_holds" ADD CONSTRAINT "price_variance_holds_chk" CHECK ("stage" IN ('PO', 'GRN') AND "unit_price" >= 0 AND cardinality("reasons") >= 1
  AND ("status" = 'PENDING' OR ("decided_by" IS NOT NULL AND "decided_at" IS NOT NULL AND length(btrim(coalesce("decision_note", ''))) >= 10)));
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_amount_chk" CHECK ("debit" >= 0 AND "credit" >= 0 AND NOT ("debit" > 0 AND "credit" > 0));

-- Một dòng chờ duyệt cho mỗi dòng đơn, mỗi bước, mỗi mức giá (gọi lại không sinh trùng)
CREATE UNIQUE INDEX "price_variance_holds_pending_key" ON "price_variance_holds"("po_line_id", "stage", "unit_price") WHERE "status" = 'PENDING' AND "po_line_id" IS NOT NULL;
-- Mỗi giá trần còn hiệu lực chỉ một dòng cho cùng nhà cung cấp, mặt hàng, ngày bắt đầu
CREATE UNIQUE INDEX "supplier_price_ceilings_active_key" ON "supplier_price_ceilings"("supplier_id", "item_id", "valid_from") WHERE "voided_at" IS NULL;

-- Hồ sơ sự cố: không xoá; đã nộp (niêm phong) thì không sửa
CREATE FUNCTION liability_incidents_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LIABILITY_SEALED: hồ sơ sự cố không xoá' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" = 'SUBMITTED' THEN
    RAISE EXCEPTION 'LIABILITY_SEALED: hồ sơ đã niêm phong, chỉ bổ sung bằng phụ lục' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER liability_incidents_guard BEFORE UPDATE OR DELETE ON "liability_incidents" FOR EACH ROW EXECUTE FUNCTION liability_incidents_guard();

-- Phụ lục: chỉ ghi thêm, chỉ cho hồ sơ đã niêm phong
CREATE FUNCTION liability_addenda_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'LIABILITY_SEALED: phụ lục không sửa, không xoá' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM liability_incidents WHERE id = NEW."incident_id" AND "status" = 'SUBMITTED') THEN
    RAISE EXCEPTION 'LIABILITY_NOT_SEALED: hồ sơ còn nháp, sửa trực tiếp' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER liability_addenda_guard BEFORE INSERT OR UPDATE OR DELETE ON "liability_addenda" FOR EACH ROW EXECUTE FUNCTION liability_addenda_guard();

-- Hoa hồng cộng tác viên: không xoá; đã chi / đã huỷ thì không sửa; số tiền đã chốt thì không đổi
CREATE FUNCTION affiliate_commissions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'AFFILIATE_COMMISSION_LOCKED: hoa hồng không xoá; huỷ thì ghi lý do' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" IN ('PAID', 'VOID') THEN
    RAISE EXCEPTION 'AFFILIATE_COMMISSION_LOCKED: hoa hồng đã chi hoặc đã huỷ, không sửa' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" = 'ELIGIBLE_FOR_PAYOUT' AND (NEW."amount" IS DISTINCT FROM OLD."amount" OR NEW."base" IS DISTINCT FROM OLD."base" OR NEW."status" = 'PENDING_ACCRUAL') THEN
    RAISE EXCEPTION 'AFFILIATE_COMMISSION_LOCKED: hoa hồng đã chốt số tiền' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."affiliate_id" <> OLD."affiliate_id" OR NEW."reservation_id" <> OLD."reservation_id" THEN
    RAISE EXCEPTION 'AFFILIATE_COMMISSION_LOCKED: không đổi cộng tác viên / đặt phòng' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER affiliate_commissions_guard BEFORE UPDATE OR DELETE ON "affiliate_commissions" FOR EACH ROW EXECUTE FUNCTION affiliate_commissions_guard();

-- Lần chi, sổ khấu trừ TNCN, số dư đầu năm, khoản chuyển sang: chỉ ghi thêm
CREATE FUNCTION append_only_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: % không sửa, không xoá', TG_TABLE_NAME USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER affiliate_payouts_guard BEFORE UPDATE OR DELETE ON "affiliate_payouts" FOR EACH ROW EXECUTE FUNCTION append_only_guard();
CREATE TRIGGER pit_withholdings_guard BEFORE UPDATE OR DELETE ON "pit_withholdings" FOR EACH ROW EXECUTE FUNCTION append_only_guard();
CREATE TRIGGER opening_balances_guard BEFORE UPDATE OR DELETE ON "opening_balances" FOR EACH ROW EXECUTE FUNCTION append_only_guard();
CREATE TRIGGER fiscal_carry_forwards_guard BEFORE UPDATE OR DELETE ON "fiscal_carry_forwards" FOR EACH ROW EXECUTE FUNCTION append_only_guard();

-- Giá trần: không xoá; chỉ được ngừng một lần
CREATE FUNCTION supplier_price_ceilings_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."voided_at" IS NOT NULL OR NEW."voided_at" IS NULL
     OR NEW."max_unit_price" <> OLD."max_unit_price" OR NEW."supplier_id" <> OLD."supplier_id" OR NEW."item_id" <> OLD."item_id"
     OR NEW."valid_from" <> OLD."valid_from" OR NEW."valid_to" IS DISTINCT FROM OLD."valid_to" OR NEW."contract_ref" <> OLD."contract_ref" THEN
    RAISE EXCEPTION 'PRICE_CEILING_IMMUTABLE: giá trần không sửa; ngừng dòng cũ rồi khai dòng mới' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_price_ceilings_guard BEFORE UPDATE OR DELETE ON "supplier_price_ceilings" FOR EACH ROW EXECUTE FUNCTION supplier_price_ceilings_guard();

-- Dòng giữ giá: không xoá; đã quyết thì không đổi (trừ ghi phiếu nhập đã dùng lần duyệt, một lần)
CREATE FUNCTION price_variance_holds_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'PRICE_HOLD_IMMUTABLE: dòng giữ giá không xoá' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."unit_price" <> OLD."unit_price" OR NEW."item_id" <> OLD."item_id" OR NEW."supplier_id" <> OLD."supplier_id" OR NEW."po_line_id" IS DISTINCT FROM OLD."po_line_id" THEN
    RAISE EXCEPTION 'PRICE_HOLD_IMMUTABLE: không đổi giá, mặt hàng, nhà cung cấp của dòng giữ giá' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" <> 'PENDING' AND (NEW."status" <> OLD."status" OR NEW."decided_by" IS DISTINCT FROM OLD."decided_by" OR NEW."decision_note" IS DISTINCT FROM OLD."decision_note"
     OR (OLD."stock_doc_id" IS NOT NULL AND NEW."stock_doc_id" IS DISTINCT FROM OLD."stock_doc_id") OR (OLD."status" = 'REJECTED' AND NEW."stock_doc_id" IS NOT NULL)) THEN
    RAISE EXCEPTION 'PRICE_HOLD_IMMUTABLE: dòng giữ giá đã quyết' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER price_variance_holds_guard BEFORE UPDATE OR DELETE ON "price_variance_holds" FOR EACH ROW EXECUTE FUNCTION price_variance_holds_guard();

-- Khoá năm: không xoá; chỉ được ghi bút toán chuyển 4212 → 4211 một lần
CREATE FUNCTION fiscal_year_closes_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."retained_entry_id" IS NOT NULL OR NEW."fiscal_year" <> OLD."fiscal_year" OR NEW."snapshot_hash" <> OLD."snapshot_hash"
     OR NEW."from_date" <> OLD."from_date" OR NEW."to_date" <> OLD."to_date" OR NEW."checks"::text <> OLD."checks"::text OR NEW."closed_by" <> OLD."closed_by" THEN
    RAISE EXCEPTION 'FISCAL_YEAR_CLOSED: năm tài chính đã khoá không sửa, không xoá' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fiscal_year_closes_guard BEFORE UPDATE OR DELETE ON "fiscal_year_closes" FOR EACH ROW EXECUTE FUNCTION fiscal_year_closes_guard();

-- Không mở lại tháng thuộc năm đã khoá sổ năm
CREATE FUNCTION accounting_periods_year_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (TG_OP = 'DELETE' OR NEW."status" <> 'CLOSED') AND OLD."status" = 'CLOSED'
     AND EXISTS (SELECT 1 FROM fiscal_year_closes WHERE to_date((OLD."month" || '-01'), 'YYYY-MM-DD') BETWEEN "from_date" AND "to_date") THEN
    RAISE EXCEPTION 'FISCAL_YEAR_CLOSED: tháng % thuộc năm tài chính đã khoá sổ năm', OLD."month" USING ERRCODE = 'P0001';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER accounting_periods_year_guard BEFORE UPDATE OR DELETE ON "accounting_periods" FOR EACH ROW EXECUTE FUNCTION accounting_periods_year_guard();
