-- Địa chỉ hiển thị của Le Harmony Spa & Wellness: anh HungLD chốt 27/12/2026 dùng "Bãi Trường" thay cho "Khu biệt thự Sonasea".
-- Chỉ đổi khi địa chỉ còn đúng bản cũ do migration 20270225010000 ghi, để không đè địa chỉ ai đã sửa tay.
-- Tên pháp lý và địa chỉ đăng ký trên hoá đơn, hợp đồng lấy từ hồ sơ pháp nhân (company_profile, organizations), không đổi ở đây.
SET lock_timeout = '3s';

UPDATE "properties" SET "address" = 'Căn SV06-V01-V02, Khu phức hợp Bãi Trường, Đặc khu Phú Quốc, Tỉnh An Giang'
WHERE "id" = 'LE_HARMONY' AND "address" = 'Căn SV06-V01-V02, Khu biệt thự Sonasea, Đặc khu Phú Quốc, Tỉnh An Giang';
