-- Chính sách huỷ / không đến theo mã giá
ALTER TABLE "rate_plans" ADD COLUMN "cancel_free_days" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "cancel_fee_nights" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "no_show_fee_nights" INTEGER NOT NULL DEFAULT 1;
