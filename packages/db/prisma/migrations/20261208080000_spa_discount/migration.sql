-- Giảm giá khuyến mãi trên lịch hẹn spa: lưu giá niêm yết, tỷ lệ giảm và tên chương trình
ALTER TABLE "spa_appointments" ADD COLUMN "list_price" BIGINT;
UPDATE "spa_appointments" SET "list_price" = "price";
ALTER TABLE "spa_appointments" ALTER COLUMN "list_price" SET NOT NULL;
ALTER TABLE "spa_appointments" ADD COLUMN "discount_bp" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "spa_appointments" ADD COLUMN "discount_note" TEXT;
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appt_discount_ok" CHECK ("discount_bp" BETWEEN 0 AND 10000 AND "price" <= "list_price");
