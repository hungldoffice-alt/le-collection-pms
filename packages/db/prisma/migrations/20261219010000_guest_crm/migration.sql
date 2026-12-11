-- CRM khách: VIP, nhãn, sở thích, ghi chú, blacklist, gộp hồ sơ trùng
ALTER TABLE "guests"
  ADD COLUMN "vip" TEXT,
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "preferences" TEXT,
  ADD COLUMN "notes" TEXT,
  ADD COLUMN "blacklisted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "blacklist_reason" TEXT,
  ADD COLUMN "merged_into_id" UUID,
  ADD COLUMN "merged_at" TIMESTAMP(3);

CREATE INDEX "guests_email_idx" ON "guests"("email");
CREATE INDEX "guests_id_number_idx" ON "guests"("id_number");
