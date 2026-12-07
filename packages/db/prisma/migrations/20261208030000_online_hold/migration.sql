-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "hold_expires_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "reservations_status_hold_expires_at_idx" ON "reservations"("status", "hold_expires_at");

