-- CreateEnum
CREATE TYPE "PurchaseInvoiceStatus" AS ENUM ('POSTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "agent_id" UUID;

-- CreateTable
CREATE TABLE "suppliers" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tax_code" TEXT,
    "address" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "bank_account" TEXT,
    "payment_term_days" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_invoices" (
    "id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "serial" TEXT NOT NULL,
    "invoice_no" TEXT NOT NULL,
    "invoice_date" DATE NOT NULL,
    "posting_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "expense_account" TEXT NOT NULL,
    "usali_dept" TEXT,
    "net" BIGINT NOT NULL,
    "vat_rate_bp" INTEGER,
    "vat" BIGINT NOT NULL DEFAULT 0,
    "total" BIGINT NOT NULL,
    "status" "PurchaseInvoiceStatus" NOT NULL DEFAULT 'POSTED',
    "gl_entry_id" UUID,
    "cancel_entry_id" UUID,
    "cancel_reason" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_code_key" ON "suppliers"("code");

-- CreateIndex
CREATE INDEX "purchase_invoices_posting_date_idx" ON "purchase_invoices"("posting_date");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_invoices_supplier_id_serial_invoice_no_key" ON "purchase_invoices"("supplier_id", "serial", "invoice_no");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ràng buộc nghiệp vụ
ALTER TABLE "purchase_invoices"
  ADD CONSTRAINT "purchase_invoices_amounts_chk" CHECK (net >= 0 AND vat >= 0 AND total = net + vat AND total > 0),
  ADD CONSTRAINT "purchase_invoices_vat_rate_chk" CHECK (vat_rate_bp IS NULL OR vat_rate_bp IN (0, 500, 800, 1000)),
  ADD CONSTRAINT "purchase_invoices_vat_none_chk" CHECK (vat_rate_bp IS NOT NULL OR vat = 0),
  ADD CONSTRAINT "purchase_invoices_dates_chk" CHECK (due_date >= invoice_date);
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_term_chk" CHECK (payment_term_days BETWEEN 0 AND 365);
-- Chuyển công nợ (city ledger) phải ghi rõ đối tác
ALTER TABLE "payments" ADD CONSTRAINT "payments_city_ledger_agent_chk" CHECK (method <> 'CITY_LEDGER' OR agent_id IS NOT NULL) NOT VALID;
