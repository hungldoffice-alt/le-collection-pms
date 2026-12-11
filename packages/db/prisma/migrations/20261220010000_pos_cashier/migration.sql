-- POS: tách / gộp bill, ca thu ngân
ALTER TYPE "FnbCheckStatus" ADD VALUE 'MERGED';

ALTER TABLE "fnb_checks"
  ADD COLUMN "split_from_id" UUID,
  ADD COLUMN "merged_into_id" UUID;

CREATE TABLE "cashier_shifts" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "outlet_id" UUID,
    "username" TEXT NOT NULL,
    "full_name" TEXT,
    "business_date" DATE NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opening_float" BIGINT NOT NULL DEFAULT 0,
    "closed_at" TIMESTAMP(3),
    "counted_cash" BIGINT,
    "expected_cash" BIGINT,
    "summary" JSONB,
    "note" TEXT,
    CONSTRAINT "cashier_shifts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "cashier_shifts_property_id_opened_at_idx" ON "cashier_shifts"("property_id", "opened_at");
-- mỗi người một ca đang mở tại một cơ sở
CREATE UNIQUE INDEX "cashier_shifts_one_open" ON "cashier_shifts"("property_id", "username") WHERE "closed_at" IS NULL;
