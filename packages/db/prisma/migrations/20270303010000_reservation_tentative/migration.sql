SET lock_timeout = '3s';
-- Đặt phòng "Chờ xác nhận" do nhân viên tạo: hạn giữ chỗ, lý do chờ, ai xác nhận (cột cho phép null, không khoá lâu)
ALTER TABLE "reservations" ADD COLUMN "option_until" TIMESTAMP(3);
ALTER TABLE "reservations" ADD COLUMN "tentative_reason" TEXT;
ALTER TABLE "reservations" ADD COLUMN "confirmed_at" TIMESTAMP(3);
ALTER TABLE "reservations" ADD COLUMN "confirmed_by" TEXT;
