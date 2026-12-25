-- Quầy lễ tân: báo buồng phòng dọn gấp phòng của khách sắp nhận
SET lock_timeout = '3s';

-- AlterTable
ALTER TABLE "reservation_rooms" ADD COLUMN     "rush_requested_at" TIMESTAMP(3),
ADD COLUMN     "rush_requested_by" TEXT;
