-- CreateEnum
CREATE TYPE "PaymentRequestStatus" AS ENUM ('PENDING', 'PARTIAL', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BankTransactionStatus" AS ENUM ('MATCHED', 'UNMATCHED', 'IGNORED');

-- CreateTable
CREATE TABLE "payment_requests" (
    "id" UUID NOT NULL,
    "payment_ref" TEXT NOT NULL,
    "folio_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "received" BIGINT NOT NULL DEFAULT 0,
    "status" "PaymentRequestStatus" NOT NULL DEFAULT 'PENDING',
    "bank_bin" TEXT NOT NULL,
    "account_no" TEXT NOT NULL,
    "account_name" TEXT NOT NULL,
    "qr_payload" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "payment_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_transactions" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_txn_id" TEXT NOT NULL,
    "account_number" TEXT,
    "amount" BIGINT NOT NULL,
    "content" TEXT NOT NULL,
    "bank_reference" TEXT,
    "occurred_at" TIMESTAMP(3),
    "status" "BankTransactionStatus" NOT NULL,
    "note" TEXT,
    "payment_request_id" UUID,
    "payment_id" UUID,
    "raw" JSONB NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_requests_payment_ref_key" ON "payment_requests"("payment_ref");

-- CreateIndex
CREATE INDEX "payment_requests_folio_id_idx" ON "payment_requests"("folio_id");

-- CreateIndex
CREATE UNIQUE INDEX "bank_transactions_payment_id_key" ON "bank_transactions"("payment_id");

-- CreateIndex
CREATE INDEX "bank_transactions_status_idx" ON "bank_transactions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "bank_transactions_provider_provider_txn_id_key" ON "bank_transactions"("provider", "provider_txn_id");

-- AddForeignKey
ALTER TABLE "bank_transactions" ADD CONSTRAINT "bank_transactions_payment_request_id_fkey" FOREIGN KEY ("payment_request_id") REFERENCES "payment_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

