-- Quỹ phòng đại lý: thêm loại cam kết sản lượng (COMMIT) và biên bản chốt phòng không dùng chuyển công nợ đối tác
SET lock_timeout = '3s';

-- AlterEnum (giá trị mới chưa dùng trong migration này: PostgreSQL không cho dùng ngay trong cùng giao dịch)
ALTER TYPE "AllotmentKind" ADD VALUE 'COMMIT';

-- AlterTable
ALTER TABLE "sales_contracts" ADD COLUMN     "commit_basis" TEXT NOT NULL DEFAULT 'MONTH',
ADD COLUMN     "commit_bp" INTEGER,
ADD COLUMN     "ended_on" DATE,
ADD COLUMN     "penalty_bp" INTEGER NOT NULL DEFAULT 10000;

ALTER TABLE "sales_contracts" ADD CONSTRAINT "sales_contracts_commit_chk"
  CHECK ("commit_basis" IN ('MONTH','CONTRACT') AND "penalty_bp" BETWEEN 1 AND 10000 AND ("commit_bp" IS NULL OR "commit_bp" BETWEEN 1 AND 10000)
         AND (("allotment_kind"::text = 'COMMIT') = ("commit_bp" IS NOT NULL)));

-- Hợp đồng đã ngừng tay trước bản này: coi như ngừng từ ngày kinh doanh hiện tại, để không tính tiền các đêm sau đó
UPDATE "sales_contracts" c SET "ended_on" = p."business_date" FROM "properties" p WHERE p."id" = c."property_id" AND NOT c."is_active" AND c."valid_to" >= p."business_date";

-- CreateTable
CREATE TABLE "allotment_settlements" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "kind" "AllotmentKind" NOT NULL,
    "contracted_nights" INTEGER NOT NULL,
    "guaranteed_nights" INTEGER NOT NULL,
    "picked_nights" INTEGER NOT NULL,
    "shortfall_nights" INTEGER NOT NULL,
    "penalty_bp" INTEGER NOT NULL,
    "amount" BIGINT NOT NULL,
    "lines" JSONB NOT NULL,
    "folio_id" UUID,
    "ar_invoice_no" TEXT,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "void_reason" TEXT,

    CONSTRAINT "allotment_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "allotment_settlements_contract_id_period_idx" ON "allotment_settlements"("contract_id", "period");

-- CreateIndex
CREATE INDEX "allotment_settlements_property_id_period_to_idx" ON "allotment_settlements"("property_id", "period_to");

-- AddForeignKey
ALTER TABLE "allotment_settlements" ADD CONSTRAINT "allotment_settlements_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sales_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Một kỳ của một hợp đồng chỉ có một biên bản còn hiệu lực
CREATE UNIQUE INDEX "allotment_settlements_live_key" ON "allotment_settlements"("contract_id", "period") WHERE "voided_at" IS NULL;
ALTER TABLE "allotment_settlements" ADD CONSTRAINT "allotment_settlements_chk"
  CHECK ("amount" >= 0 AND "period_from" <= "period_to" AND "contracted_nights" >= 0 AND "picked_nights" >= 0 AND "shortfall_nights" >= 0 AND ("amount" = 0 OR "folio_id" IS NOT NULL));

CREATE FUNCTION allotment_settlements_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'APPEND_ONLY: Không xoá biên bản chốt quỹ phòng (huỷ kèm lý do)';
  END IF;
  IF OLD."voided_at" IS NOT NULL OR NEW."voided_at" IS NULL
     OR (to_jsonb(NEW) - 'voided_at' - 'voided_by' - 'void_reason') <> (to_jsonb(OLD) - 'voided_at' - 'voided_by' - 'void_reason') THEN
    RAISE EXCEPTION 'APPEND_ONLY: Biên bản chốt quỹ phòng chỉ được huỷ một lần, không sửa';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER allotment_settlements_guard BEFORE UPDATE OR DELETE ON "allotment_settlements" FOR EACH ROW EXECUTE FUNCTION allotment_settlements_guard();
