-- CreateEnum
CREATE TYPE "GiftVoucherStatus" AS ENUM ('ACTIVE', 'USED', 'VOID');

-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'GIFT_VOUCHER';

-- CreateTable
CREATE TABLE "gift_vouchers" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "face_value" BIGINT NOT NULL,
    "balance" BIGINT NOT NULL,
    "status" "GiftVoucherStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_on" DATE NOT NULL,
    "buyer_name" TEXT,
    "recipient" TEXT,
    "note" TEXT,
    "sale_folio_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "void_reason" TEXT,

    CONSTRAINT "gift_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gift_voucher_redemptions" (
    "id" UUID NOT NULL,
    "voucher_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "gift_voucher_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "gift_vouchers_code_key" ON "gift_vouchers"("code");

-- CreateIndex
CREATE UNIQUE INDEX "gift_vouchers_sale_folio_id_key" ON "gift_vouchers"("sale_folio_id");

-- CreateIndex
CREATE INDEX "gift_vouchers_property_id_created_at_idx" ON "gift_vouchers"("property_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "gift_voucher_redemptions_payment_id_key" ON "gift_voucher_redemptions"("payment_id");

-- CreateIndex
CREATE INDEX "gift_voucher_redemptions_voucher_id_idx" ON "gift_voucher_redemptions"("voucher_id");

-- AddForeignKey
ALTER TABLE "gift_voucher_redemptions" ADD CONSTRAINT "gift_voucher_redemptions_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "gift_vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gift_voucher_redemptions" ADD CONSTRAINT "gift_voucher_redemptions_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

