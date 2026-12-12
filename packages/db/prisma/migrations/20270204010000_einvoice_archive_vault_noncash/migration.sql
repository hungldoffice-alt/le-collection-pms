-- Phase 93-96: nhóm thuế dòng hoá đơn điện tử + lưu XML đã gửi + mốc gửi CQT, tài sản số (tên miền, chữ ký số, SSL...) trong kho giấy phép,
-- hoá đơn mua từ 5 triệu: chứng từ thanh toán không dùng tiền mặt / cờ loại khỏi khấu trừ
SET lock_timeout = '3s';
-- CreateEnum
CREATE TYPE "TaxDeductibility" AS ENUM ('NOT_REQUIRED', 'PENDING_PAYMENT', 'DEDUCTIBLE', 'NON_DEDUCTIBLE_TAX_ADJUSTMENT');

-- AlterEnum
ALTER TYPE "ComplianceKind" ADD VALUE 'DOMAIN_NAME';
ALTER TYPE "ComplianceKind" ADD VALUE 'DIGITAL_SIGNATURE_CA';
ALTER TYPE "ComplianceKind" ADD VALUE 'SSL_CERT';
ALTER TYPE "ComplianceKind" ADD VALUE 'OTA_SUBSCRIPTION';
ALTER TYPE "ComplianceKind" ADD VALUE 'WORKSPACE_TENANT';

-- AlterTable
ALTER TABLE "compliance_documents" ADD COLUMN     "auto_renew" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "owner_role" TEXT,
ADD COLUMN     "renewal_cost" BIGINT;

-- AlterTable
ALTER TABLE "einvoice_lines" ADD COLUMN     "tax_category" TEXT;

-- AlterTable
ALTER TABLE "einvoices" ADD COLUMN     "alerted_at" TIMESTAMP(3),
ADD COLUMN     "cqt_received_at" TIMESTAMP(3),
ADD COLUMN     "submitted_at" TIMESTAMP(3),
ADD COLUMN     "xml_sha256" TEXT;

-- AlterTable
ALTER TABLE "purchase_invoices" ADD COLUMN     "non_cash_payment_ref" TEXT,
ADD COLUMN     "paid_at" DATE,
ADD COLUMN     "paid_entry_id" UUID,
ADD COLUMN     "paid_method" TEXT,
ADD COLUMN     "tax_deductibility" "TaxDeductibility" NOT NULL DEFAULT 'NOT_REQUIRED';

-- CreateTable
CREATE TABLE "einvoice_xml_archives" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "attempt" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "xml" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "einvoice_xml_archives_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "einvoice_xml_archives_invoice_id_idx" ON "einvoice_xml_archives"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "einvoice_xml_archives_invoice_id_sha256_key" ON "einvoice_xml_archives"("invoice_id", "sha256");

-- AddForeignKey
ALTER TABLE "einvoice_xml_archives" ADD CONSTRAINT "einvoice_xml_archives_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "einvoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Bản XML đã gửi không sửa, không xoá
CREATE OR REPLACE FUNCTION einvoice_xml_archives_guard() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'EINVOICE_XML_ARCHIVE_IMMUTABLE';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER einvoice_xml_archives_guard BEFORE UPDATE OR DELETE ON "einvoice_xml_archives" FOR EACH ROW EXECUTE FUNCTION einvoice_xml_archives_guard();

ALTER TABLE "einvoice_xml_archives" ADD CONSTRAINT "einvoice_xml_archives_sha_chk" CHECK ("sha256" ~ '^[0-9a-f]{64}$');
ALTER TABLE "einvoice_lines" ADD CONSTRAINT "einvoice_lines_tax_category_chk" CHECK ("tax_category" IS NULL OR "tax_category" IN ('ROOM_SERVICES', 'SPA_WELLNESS', 'FNB_STANDARD', 'ALCOHOL_EXCISE', 'PASS_THROUGH_DISBURSEMENT', 'SERVICE_CHARGE', 'OTHER_SERVICES'));
ALTER TABLE "compliance_documents" ADD CONSTRAINT "compliance_documents_renewal_cost_chk" CHECK ("renewal_cost" IS NULL OR "renewal_cost" >= 0);
-- Đã trả không dùng tiền mặt thì phải có số chứng từ ngân hàng
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_noncash_ref_chk" CHECK ("tax_deductibility" <> 'DEDUCTIBLE' OR length(coalesce("non_cash_payment_ref", '')) >= 4);
CREATE INDEX "purchase_invoices_tax_deductibility_paid_at_idx" ON "purchase_invoices"("tax_deductibility", "paid_at");
