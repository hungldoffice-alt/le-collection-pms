-- AlterTable
ALTER TABLE "folio_lines" ADD COLUMN     "source_key" TEXT;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "night_audit_id" UUID;

-- CreateTable
CREATE TABLE "journal_lines" (
    "id" UUID NOT NULL,
    "night_audit_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "business_date" DATE NOT NULL,
    "voucher_no" TEXT NOT NULL,
    "line_no" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "debit_account" TEXT NOT NULL,
    "credit_account" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "usali_dept" TEXT,

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "journal_lines_property_id_business_date_idx" ON "journal_lines"("property_id", "business_date");

-- CreateIndex
CREATE UNIQUE INDEX "journal_lines_night_audit_id_line_no_key" ON "journal_lines"("night_audit_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "folio_lines_source_key_key" ON "folio_lines"("source_key");

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_night_audit_id_fkey" FOREIGN KEY ("night_audit_id") REFERENCES "night_audits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

