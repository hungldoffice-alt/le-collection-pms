-- Thu ngân (theo nghiệp vụ Smile): chuyển giao dịch giữa folio, huỷ thu, đặt cọc, huỷ trả phòng.
ALTER TYPE "FolioLineType" ADD VALUE IF NOT EXISTS 'TRANSFER';

ALTER TABLE "payments"
  ADD COLUMN "is_deposit" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "reversal_of_id" UUID;

ALTER TABLE "reservations"
  ADD COLUMN "checked_out_at" TIMESTAMP(3),
  ADD COLUMN "checked_out_on" DATE;
