-- Đặt phòng "Chờ xác nhận" do nhân viên tạo: hạn giữ chỗ, lý do chờ, ai xác nhận
ALTER TABLE "reservations" ADD COLUMN "option_until" TIMESTAMP(3);
ALTER TABLE "reservations" ADD COLUMN "tentative_reason" TEXT;
ALTER TABLE "reservations" ADD COLUMN "confirmed_at" TIMESTAMP(3);
ALTER TABLE "reservations" ADD COLUMN "confirmed_by" TEXT;

CREATE INDEX "reservations_status_option_until_idx" ON "reservations"("status", "option_until");
