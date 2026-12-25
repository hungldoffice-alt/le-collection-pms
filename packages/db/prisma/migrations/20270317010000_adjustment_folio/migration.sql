SET lock_timeout = '3s';
-- 25/12/2026: folio điều chỉnh sau trả phòng (ghi phần chênh mà không mở lại folio đã đóng, không xuất hoá đơn mới).
ALTER TABLE "folios" ADD COLUMN "adjustment_reason" TEXT;
