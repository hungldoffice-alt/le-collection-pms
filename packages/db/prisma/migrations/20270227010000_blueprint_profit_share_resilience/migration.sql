-- Phase 177–180: nhân bản cơ sở mẫu (không cần bảng mới), chia lợi nhuận BCC / liên doanh, khoá tác vụ nền dự phòng Redis, chặn ghi vào folio đã đóng khi chạy đồng thời
SET lock_timeout = '3s';
-- AlterTable
ALTER TABLE "folios" ADD COLUMN     "posting_seq" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "profit_share_contracts" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'BCC',
    "name" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "base_fee_bp" INTEGER NOT NULL DEFAULT 0,
    "base_fee_on" TEXT NOT NULL DEFAULT 'REVENUE',
    "incentive_fee_bp" INTEGER NOT NULL DEFAULT 0,
    "incentive_hurdle_bp" INTEGER NOT NULL DEFAULT 0,
    "ffe_reserve_bp" INTEGER NOT NULL DEFAULT 0,
    "include_corporate_alloc" BOOLEAN NOT NULL DEFAULT false,
    "loss_carry_forward" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profit_share_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profit_share_partners" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'INVESTOR',
    "organization_id" UUID,
    "share_bp" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "profit_share_partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profit_share_statements" (
    "id" UUID NOT NULL,
    "statement_no" TEXT NOT NULL,
    "contract_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "revenue" BIGINT NOT NULL,
    "direct_cost" BIGINT NOT NULL,
    "fixed_cost" BIGINT NOT NULL,
    "corporate_alloc" BIGINT NOT NULL,
    "gop" BIGINT NOT NULL,
    "base_fee" BIGINT NOT NULL,
    "incentive_fee" BIGINT NOT NULL,
    "ffe_reserve" BIGINT NOT NULL,
    "ndp" BIGINT NOT NULL,
    "loss_in" BIGINT NOT NULL,
    "loss_used" BIGINT NOT NULL,
    "loss_out" BIGINT NOT NULL,
    "shortfall" BIGINT NOT NULL,
    "distributable" BIGINT NOT NULL,
    "terms" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "issued_by" TEXT NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_by" TEXT,
    "voided_at" TIMESTAMP(3),
    "void_reason" TEXT,

    CONSTRAINT "profit_share_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profit_share_allocations" (
    "id" UUID NOT NULL,
    "statement_id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "partner_name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "share_bp" INTEGER NOT NULL,
    "amount" BIGINT NOT NULL,

    CONSTRAINT "profit_share_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_leases" (
    "key" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_leases_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "profit_share_contracts_code_key" ON "profit_share_contracts"("code");

-- CreateIndex
CREATE INDEX "profit_share_contracts_property_id_idx" ON "profit_share_contracts"("property_id");

-- CreateIndex
CREATE INDEX "profit_share_partners_organization_id_idx" ON "profit_share_partners"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "profit_share_partners_contract_id_name_key" ON "profit_share_partners"("contract_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "profit_share_statements_statement_no_key" ON "profit_share_statements"("statement_no");

-- CreateIndex
CREATE INDEX "profit_share_statements_contract_id_period_idx" ON "profit_share_statements"("contract_id", "period");

-- CreateIndex
CREATE INDEX "profit_share_statements_property_id_period_idx" ON "profit_share_statements"("property_id", "period");

-- CreateIndex
CREATE INDEX "profit_share_allocations_partner_id_idx" ON "profit_share_allocations"("partner_id");

-- CreateIndex
CREATE UNIQUE INDEX "profit_share_allocations_statement_id_partner_id_key" ON "profit_share_allocations"("statement_id", "partner_id");

-- AddForeignKey
ALTER TABLE "profit_share_contracts" ADD CONSTRAINT "profit_share_contracts_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profit_share_partners" ADD CONSTRAINT "profit_share_partners_contract_fk" FOREIGN KEY ("contract_id") REFERENCES "profit_share_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profit_share_partners" ADD CONSTRAINT "profit_share_partners_org_fk" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profit_share_statements" ADD CONSTRAINT "profit_share_statements_contract_fk" FOREIGN KEY ("contract_id") REFERENCES "profit_share_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profit_share_allocations" ADD CONSTRAINT "profit_share_allocations_statement_fk" FOREIGN KEY ("statement_id") REFERENCES "profit_share_statements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profit_share_allocations" ADD CONSTRAINT "profit_share_allocations_partner_fk" FOREIGN KEY ("partner_id") REFERENCES "profit_share_partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Phase 178: mỗi hợp đồng, mỗi kỳ chỉ một bảng chia đang chốt
CREATE UNIQUE INDEX "profit_share_statements_one_issued" ON "profit_share_statements"("contract_id", "period") WHERE "status" = 'ISSUED';

-- Phase 178: bảng chia đã chốt không sửa, không xoá; chỉ được huỷ (ISSUED -> VOID, có lý do)
CREATE FUNCTION profit_share_statement_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'PROFIT_SHARE_LOCKED: bảng chia lợi nhuận đã chốt không xoá được; huỷ có lý do rồi chốt lại' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status <> 'ISSUED' OR NEW.status <> 'VOID' OR NEW.void_reason IS NULL OR length(trim(NEW.void_reason)) < 10 OR NEW.voided_by IS NULL
     OR (to_jsonb(NEW) - 'status' - 'voided_by' - 'voided_at' - 'void_reason') <> (to_jsonb(OLD) - 'status' - 'voided_by' - 'voided_at' - 'void_reason') THEN
    RAISE EXCEPTION 'PROFIT_SHARE_LOCKED: bảng chia lợi nhuận đã chốt chỉ được huỷ (kèm lý do từ 10 ký tự), không sửa số liệu' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER profit_share_statements_guard BEFORE UPDATE OR DELETE ON "profit_share_statements" FOR EACH ROW EXECUTE FUNCTION profit_share_statement_guard();

CREATE FUNCTION profit_share_allocation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'PROFIT_SHARE_LOCKED: phần chia của từng bên trên bảng chia đã chốt không sửa, không xoá được' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER profit_share_allocations_guard BEFORE UPDATE OR DELETE ON "profit_share_allocations" FOR EACH ROW EXECUTE FUNCTION profit_share_allocation_guard();

-- Phase 178: hợp đồng đã có bảng chia chốt thì khoá điều khoản và các bên (chỉ được ghi ngày kết thúc, ngừng, ghi chú)
CREATE FUNCTION profit_share_contract_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE last_period text;
BEGIN
  SELECT max(period) INTO last_period FROM profit_share_statements WHERE contract_id = OLD.id AND status = 'ISSUED';
  IF last_period IS NULL THEN RETURN NEW; END IF;
  IF NEW.property_id <> OLD.property_id OR NEW.start_date <> OLD.start_date OR NEW.base_fee_bp <> OLD.base_fee_bp OR NEW.base_fee_on <> OLD.base_fee_on
     OR NEW.incentive_fee_bp <> OLD.incentive_fee_bp OR NEW.incentive_hurdle_bp <> OLD.incentive_hurdle_bp OR NEW.ffe_reserve_bp <> OLD.ffe_reserve_bp
     OR NEW.include_corporate_alloc <> OLD.include_corporate_alloc OR NEW.loss_carry_forward <> OLD.loss_carry_forward OR NEW.kind <> OLD.kind THEN
    RAISE EXCEPTION 'PROFIT_SHARE_LOCKED: hợp đồng đã có bảng chia chốt, không sửa điều khoản; ghi ngày kết thúc và lập hợp đồng mới (phụ lục) từ kỳ sau' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.end_date IS NOT NULL AND to_char(NEW.end_date, 'YYYY-MM') < last_period THEN
    RAISE EXCEPTION 'PROFIT_SHARE_LOCKED: ngày kết thúc trước kỳ % đã chốt', last_period USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER profit_share_contracts_guard BEFORE UPDATE ON "profit_share_contracts" FOR EACH ROW EXECUTE FUNCTION profit_share_contract_guard();

CREATE FUNCTION profit_share_partner_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid uuid := COALESCE(NEW.contract_id, OLD.contract_id);
BEGIN
  IF EXISTS (SELECT 1 FROM profit_share_statements WHERE contract_id = cid AND status = 'ISSUED') THEN
    RAISE EXCEPTION 'PROFIT_SHARE_LOCKED: hợp đồng đã có bảng chia chốt, không đổi các bên và tỉ lệ' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER profit_share_partners_guard BEFORE INSERT OR UPDATE OR DELETE ON "profit_share_partners" FOR EACH ROW EXECUTE FUNCTION profit_share_partner_guard();

-- Phase 179: mỗi lần ghi dòng / thanh toán vào folio, tăng posting_seq của folio (khoá dòng folio):
-- giao dịch đóng folio / trả phòng chạy đồng thời thấy xung đột thay vì đóng folio còn số dư; folio đã đóng không nhận thêm.
CREATE FUNCTION folio_posting_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
  UPDATE folios SET posting_seq = posting_seq + 1 WHERE id = NEW.folio_id RETURNING status::text INTO st;
  IF st = 'CLOSED' THEN
    RAISE EXCEPTION 'FOLIO_CLOSED: folio đã đóng, không ghi thêm phát sinh hay thanh toán; mở lại (huỷ trả phòng) hoặc ghi vào folio khác' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER folio_lines_posting_guard BEFORE INSERT ON "folio_lines" FOR EACH ROW EXECUTE FUNCTION folio_posting_guard();
CREATE TRIGGER payments_posting_guard BEFORE INSERT ON "payments" FOR EACH ROW EXECUTE FUNCTION folio_posting_guard();
CREATE TRIGGER folio_lines_move_guard BEFORE UPDATE OF "folio_id" ON "folio_lines" FOR EACH ROW WHEN (OLD."folio_id" IS DISTINCT FROM NEW."folio_id") EXECUTE FUNCTION folio_posting_guard();
CREATE TRIGGER payments_move_guard BEFORE UPDATE OF "folio_id" ON "payments" FOR EACH ROW WHEN (OLD."folio_id" IS DISTINCT FROM NEW."folio_id") EXECUTE FUNCTION folio_posting_guard();
