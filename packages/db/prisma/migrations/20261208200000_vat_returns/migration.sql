-- CreateEnum
CREATE TYPE "VatReturnStatus" AS ENUM ('FILED', 'REVOKED');

-- CreateTable
CREATE TABLE "vat_returns" (
    "id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "data" JSONB NOT NULL,
    "carry_forward" BIGINT NOT NULL DEFAULT 0,
    "payable" BIGINT NOT NULL DEFAULT 0,
    "status" "VatReturnStatus" NOT NULL DEFAULT 'FILED',
    "offset_entry_id" UUID,
    "filed_by" TEXT NOT NULL,
    "filed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_by" TEXT,
    "revoked_at" TIMESTAMP(3),
    "revoke_reason" TEXT,

    CONSTRAINT "vat_returns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vat_returns_period_key" ON "vat_returns"("period");

-- CreateIndex
CREATE INDEX "vat_returns_to_date_idx" ON "vat_returns"("to_date");


ALTER TABLE "vat_returns" ADD CONSTRAINT "vat_returns_amounts_chk" CHECK (carry_forward >= 0 AND payable >= 0 AND NOT (carry_forward > 0 AND payable > 0) AND to_date >= from_date);
