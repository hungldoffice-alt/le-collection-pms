-- CreateEnum
CREATE TYPE "EInvoiceKind" AS ENUM ('ORIGINAL', 'REPLACEMENT', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "EInvoiceStatus" AS ENUM ('PENDING', 'ISSUED', 'FAILED', 'REPLACED');

-- CreateEnum
CREATE TYPE "BuyerType" AS ENUM ('CONSUMER', 'INDIVIDUAL', 'BUSINESS');

-- AlterTable
ALTER TABLE "folios" ADD COLUMN     "closed_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "company_profile" (
    "id" TEXT NOT NULL DEFAULT 'company',
    "name" TEXT NOT NULL,
    "tax_code" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "bank_info" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" TEXT,

    CONSTRAINT "company_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "einvoice_series" (
    "property_id" TEXT NOT NULL,
    "template" TEXT NOT NULL DEFAULT '1',
    "suffix" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'DEMO',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" TEXT,

    CONSTRAINT "einvoice_series_pkey" PRIMARY KEY ("property_id")
);

-- CreateTable
CREATE TABLE "einvoices" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "folio_id" UUID,
    "kind" "EInvoiceKind" NOT NULL DEFAULT 'ORIGINAL',
    "status" "EInvoiceStatus" NOT NULL DEFAULT 'PENDING',
    "related_id" UUID,
    "template" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "number" INTEGER,
    "issued_at" TIMESTAMP(3),
    "tax_authority_code" TEXT,
    "lookup_code" TEXT NOT NULL,
    "lookup_url" TEXT,
    "provider" TEXT NOT NULL,
    "provider_ref" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "buyer_type" "BuyerType" NOT NULL,
    "buyer_name" TEXT,
    "buyer_company" TEXT,
    "buyer_tax_code" TEXT,
    "buyer_address" TEXT,
    "buyer_id_number" TEXT,
    "buyer_passport" TEXT,
    "buyer_nationality" TEXT,
    "buyer_budget_code" TEXT,
    "buyer_email" TEXT,
    "payment_method" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'VND',
    "net" BIGINT NOT NULL,
    "vat" BIGINT NOT NULL,
    "total" BIGINT NOT NULL,
    "excluded" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "reason" TEXT,
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "sent_to_buyer_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "einvoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "einvoice_lines" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "net" BIGINT NOT NULL,
    "vat_bp" INTEGER NOT NULL,
    "vat" BIGINT NOT NULL,
    "amount" BIGINT NOT NULL,

    CONSTRAINT "einvoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "einvoices_lookup_code_key" ON "einvoices"("lookup_code");

-- CreateIndex
CREATE INDEX "einvoices_property_id_created_at_idx" ON "einvoices"("property_id", "created_at");

-- CreateIndex
CREATE INDEX "einvoices_folio_id_idx" ON "einvoices"("folio_id");

-- CreateIndex
CREATE UNIQUE INDEX "einvoices_template_symbol_number_key" ON "einvoices"("template", "symbol", "number");

-- CreateIndex
CREATE UNIQUE INDEX "einvoice_lines_invoice_id_line_no_key" ON "einvoice_lines"("invoice_id", "line_no");

-- AddForeignKey
ALTER TABLE "einvoices" ADD CONSTRAINT "einvoices_folio_id_fkey" FOREIGN KEY ("folio_id") REFERENCES "folios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "einvoice_lines" ADD CONSTRAINT "einvoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "einvoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Mỗi folio chỉ một hoá đơn gốc; sai thì lập hoá đơn thay thế/điều chỉnh tham chiếu hoá đơn gốc
CREATE UNIQUE INDEX "einvoices_one_original_per_folio" ON "einvoices"("folio_id") WHERE "kind" = 'ORIGINAL' AND "folio_id" IS NOT NULL;

ALTER TABLE "einvoice_series" ADD CONSTRAINT "einvoice_series_suffix_chk" CHECK ("suffix" ~ '^[A-Z]{2}$' AND "template" ~ '^[1-9]$');
ALTER TABLE "einvoices" ADD CONSTRAINT "einvoices_symbol_chk" CHECK ("symbol" ~ '^C[0-9]{2}M[A-Z]{2}$');
ALTER TABLE "einvoices" ADD CONSTRAINT "einvoices_total_chk" CHECK ("total" = "net" + "vat");
ALTER TABLE "einvoices" ADD CONSTRAINT "einvoices_business_chk" CHECK ("buyer_type" <> 'BUSINESS' OR ("buyer_tax_code" IS NOT NULL AND "buyer_company" IS NOT NULL));
ALTER TABLE "einvoices" ADD CONSTRAINT "einvoices_related_chk" CHECK (("kind" = 'ORIGINAL') = ("related_id" IS NULL));
ALTER TABLE "einvoices" ADD CONSTRAINT "einvoices_issued_chk" CHECK ("status" NOT IN ('ISSUED', 'REPLACED') OR ("number" IS NOT NULL AND "issued_at" IS NOT NULL AND "tax_authority_code" IS NOT NULL));
ALTER TABLE "einvoice_lines" ADD CONSTRAINT "einvoice_lines_amount_chk" CHECK ("amount" = "net" + "vat" AND "quantity" <> 0);

-- Hoá đơn đã có mã của cơ quan thuế không được sửa nội dung, không được xoá (NĐ 70/2025 bỏ huỷ hoá đơn)
CREATE OR REPLACE FUNCTION einvoice_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Không được xoá hoá đơn điện tử';
  END IF;
  IF OLD.status IN ('ISSUED', 'REPLACED') THEN
    IF NEW.net <> OLD.net OR NEW.vat <> OLD.vat OR NEW.total <> OLD.total OR NEW.number IS DISTINCT FROM OLD.number
       OR NEW.symbol <> OLD.symbol OR NEW.tax_authority_code IS DISTINCT FROM OLD.tax_authority_code
       OR NEW.buyer_type <> OLD.buyer_type OR NEW.buyer_name IS DISTINCT FROM OLD.buyer_name OR NEW.buyer_company IS DISTINCT FROM OLD.buyer_company
       OR NEW.buyer_tax_code IS DISTINCT FROM OLD.buyer_tax_code OR NEW.buyer_address IS DISTINCT FROM OLD.buyer_address
       OR NEW.buyer_id_number IS DISTINCT FROM OLD.buyer_id_number OR NEW.buyer_passport IS DISTINCT FROM OLD.buyer_passport
       OR (OLD.status = 'REPLACED' AND NEW.status <> 'REPLACED') OR (OLD.status = 'ISSUED' AND NEW.status NOT IN ('ISSUED', 'REPLACED')) THEN
      RAISE EXCEPTION 'Hoá đơn % đã có mã của cơ quan thuế, chỉ được thay thế hoặc điều chỉnh bằng hoá đơn khác', OLD.symbol || '-' || OLD.number;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER einvoice_guard BEFORE UPDATE OR DELETE ON "einvoices" FOR EACH ROW EXECUTE FUNCTION einvoice_guard();

CREATE OR REPLACE FUNCTION einvoice_line_guard() RETURNS trigger AS $$
DECLARE st "EInvoiceStatus";
BEGIN
  SELECT status INTO st FROM einvoices WHERE id = COALESCE(NEW.invoice_id, OLD.invoice_id);
  IF st IN ('ISSUED', 'REPLACED') THEN
    RAISE EXCEPTION 'Không được sửa dòng của hoá đơn đã có mã của cơ quan thuế';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;
CREATE TRIGGER einvoice_line_guard BEFORE INSERT OR UPDATE OR DELETE ON "einvoice_lines" FOR EACH ROW EXECUTE FUNCTION einvoice_line_guard();

-- Ký hiệu mặc định cho từng cơ sở (đổi được ở màn hình Hoá đơn)
INSERT INTO "einvoice_series" ("property_id", "suffix", "updated_at") VALUES
  ('LE_BOUTIQUE', 'BT', now()), ('LE_GARDEN', 'GD', now()), ('LE_LODGE', 'LD', now()), ('LE_JARDIN', 'JD', now()), ('LE_HARMONY', 'HM', now());
