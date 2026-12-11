-- CreateEnum
CREATE TYPE "ArInvoiceStatus" AS ENUM ('OPEN', 'PAID', 'VOID');

-- AlterTable
ALTER TABLE "sales_agents" ADD COLUMN     "billing_email" TEXT,
ADD COLUMN     "credit_limit" BIGINT;

-- CreateTable
CREATE TABLE "ar_invoices" (
    "id" UUID NOT NULL,
    "invoice_no" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "agent_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "folio_id" UUID NOT NULL,
    "reservation_id" UUID,
    "guest_name" TEXT,
    "issue_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "status" "ArInvoiceStatus" NOT NULL DEFAULT 'OPEN',
    "note" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(3),

    CONSTRAINT "ar_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ar_receipts" (
    "id" UUID NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "agent_id" UUID NOT NULL,
    "property_id" TEXT,
    "date" DATE NOT NULL,
    "method" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "gl_entry_id" UUID NOT NULL,
    "description" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ar_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ar_allocations" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unapplied_at" TIMESTAMP(3),
    "unapplied_by" TEXT,

    CONSTRAINT "ar_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ar_invoices_invoice_no_key" ON "ar_invoices"("invoice_no");

-- CreateIndex
CREATE UNIQUE INDEX "ar_invoices_payment_id_key" ON "ar_invoices"("payment_id");

-- CreateIndex
CREATE INDEX "ar_invoices_agent_id_status_idx" ON "ar_invoices"("agent_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ar_receipts_receipt_no_key" ON "ar_receipts"("receipt_no");

-- CreateIndex
CREATE UNIQUE INDEX "ar_receipts_gl_entry_id_key" ON "ar_receipts"("gl_entry_id");

-- CreateIndex
CREATE INDEX "ar_receipts_agent_id_date_idx" ON "ar_receipts"("agent_id", "date");

-- CreateIndex
CREATE INDEX "ar_allocations_invoice_id_idx" ON "ar_allocations"("invoice_id");

-- CreateIndex
CREATE INDEX "ar_allocations_receipt_id_idx" ON "ar_allocations"("receipt_id");

-- AddForeignKey
ALTER TABLE "ar_invoices" ADD CONSTRAINT "ar_invoices_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ar_receipts" ADD CONSTRAINT "ar_receipts_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ar_allocations" ADD CONSTRAINT "ar_allocations_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "ar_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ar_allocations" ADD CONSTRAINT "ar_allocations_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "ar_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ràng buộc số tiền
ALTER TABLE "ar_invoices" ADD CONSTRAINT "ar_invoices_amount_pos" CHECK ("amount" > 0);
ALTER TABLE "ar_receipts" ADD CONSTRAINT "ar_receipts_amount_pos" CHECK ("amount" > 0);
ALTER TABLE "ar_allocations" ADD CONSTRAINT "ar_allocations_amount_pos" CHECK ("amount" > 0);
ALTER TABLE "sales_agents" ADD CONSTRAINT "sales_agents_credit_limit_nonneg" CHECK ("credit_limit" IS NULL OR "credit_limit" >= 0);

-- Hoá đơn công nợ cho các lần chuyển công nợ đã có trước PR 37 (phần chưa bị huỷ)
INSERT INTO "ar_invoices" ("id", "invoice_no", "property_id", "agent_id", "payment_id", "folio_id", "reservation_id", "guest_name", "issue_date", "due_date", "amount", "status", "note", "created_by")
SELECT gen_random_uuid(),
       'CL' || to_char(p."business_date", 'YYMM') || '-T' || lpad((row_number() OVER (ORDER BY p."created_at"))::text, 4, '0'),
       p."property_id", p."agent_id", p."id", p."folio_id", f."reservation_id", g."full_name",
       p."business_date", p."business_date" + a."payment_term_days",
       p."amount" + COALESCE((SELECT sum(x."amount") FROM "payments" x WHERE x."reversal_of_id" = p."id"), 0),
       'OPEN', 'Chuyển công nợ trước khi có cấn trừ theo hoá đơn', p."created_by"
FROM "payments" p
JOIN "folios" f ON f."id" = p."folio_id"
JOIN "sales_agents" a ON a."id" = p."agent_id"
LEFT JOIN "reservations" r ON r."id" = f."reservation_id"
LEFT JOIN "guests" g ON g."id" = r."guest_id"
WHERE p."method" = 'CITY_LEDGER' AND p."amount" > 0 AND p."reversal_of_id" IS NULL
  AND p."amount" + COALESCE((SELECT sum(x."amount") FROM "payments" x WHERE x."reversal_of_id" = p."id"), 0) > 0;
