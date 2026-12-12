-- CreateEnum
CREATE TYPE "StatementLineStatus" AS ENUM ('UNMATCHED', 'MATCHED', 'IGNORED');

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "min_cash_reserve" BIGINT;

-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "allowed_ip_cidrs" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "min_cash_reserve" BIGINT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "ip_exempt" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "totp_enabled_at" TIMESTAMP(3),
ADD COLUMN     "totp_recovery" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "totp_secret" TEXT;

-- CreateTable
CREATE TABLE "bank_statement_lines" (
    "id" UUID NOT NULL,
    "bank_account" TEXT NOT NULL,
    "property_id" TEXT,
    "transaction_ref" TEXT NOT NULL,
    "value_date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "StatementLineStatus" NOT NULL DEFAULT 'UNMATCHED',
    "gl_line_id" UUID,
    "match_rule" TEXT,
    "matched_by" TEXT,
    "matched_at" TIMESTAMP(3),
    "ignore_reason" TEXT,
    "import_batch" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bank_statement_lines_gl_line_id_key" ON "bank_statement_lines"("gl_line_id");

-- CreateIndex
CREATE INDEX "bank_statement_lines_bank_account_status_value_date_idx" ON "bank_statement_lines"("bank_account", "status", "value_date");

-- CreateIndex
CREATE UNIQUE INDEX "bank_statement_lines_bank_account_transaction_ref_key" ON "bank_statement_lines"("bank_account", "transaction_ref");


-- Phase 61: ràng buộc đối soát
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_gl_line_fk" FOREIGN KEY ("gl_line_id") REFERENCES "gl_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_chk" CHECK (
  "amount" <> 0
  AND length(btrim("transaction_ref")) > 0
  AND ("status" <> 'MATCHED' OR ("gl_line_id" IS NOT NULL AND "matched_by" IS NOT NULL))
  AND ("status" <> 'IGNORED' OR length(btrim(coalesce("ignore_reason", ''))) >= 10)
  AND ("status" <> 'UNMATCHED' OR "gl_line_id" IS NULL)
);

-- Phase 63: mức tiền tối thiểu không âm
ALTER TABLE "properties" ADD CONSTRAINT "properties_min_cash_chk" CHECK ("min_cash_reserve" IS NULL OR "min_cash_reserve" >= 0);
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_min_cash_chk" CHECK ("min_cash_reserve" IS NULL OR "min_cash_reserve" >= 0);

-- Phase 64: bật 2FA thì phải có mã bí mật
ALTER TABLE "users" ADD CONSTRAINT "users_totp_chk" CHECK ("totp_enabled_at" IS NULL OR "totp_secret" IS NOT NULL);
