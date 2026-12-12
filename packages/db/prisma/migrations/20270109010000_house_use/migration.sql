-- Phòng nội bộ (house use): loại phòng không mở bán, không tính công suất.
ALTER TABLE "room_types" ADD COLUMN "is_sellable" BOOLEAN NOT NULL DEFAULT true;
-- Đặt phòng dạng Nội bộ / Khách mời: giá 0, không tính vào phòng bán.
ALTER TABLE "reservations" ADD COLUMN "house_use" BOOLEAN NOT NULL DEFAULT false;
