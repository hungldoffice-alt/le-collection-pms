-- Quy chuẩn thương hiệu Le Collection 1.0 (12/2026, đã chốt): tên thương hiệu đầy đủ, tên ngắn và địa chỉ chuẩn của 5 đơn vị,
-- một số điện thoại chung +84 792 932 666 (số 0972 932 666 là sai). Chỉ sửa dữ liệu hiển thị, không đổi cấu trúc.
-- Tên pháp lý trên hoá đơn, hợp đồng vẫn lấy từ hồ sơ pháp nhân (company_profile, organizations), không đổi ở đây.
SET lock_timeout = '3s';

UPDATE "properties" SET "name" = 'Le Garden Resort & Spa Phú Quốc', "short_name" = 'Le Garden', "address" = 'Tổ 3, Khu phố Cửa Lấp, Đặc khu Phú Quốc, Tỉnh An Giang' WHERE "id" = 'LE_GARDEN';
UPDATE "properties" SET "name" = 'Le Lodge & Glamping Cây Sao', "short_name" = 'Le Lodge', "address" = 'Tổ 5, Ấp Cây Sao, Đặc khu Phú Quốc, Tỉnh An Giang' WHERE "id" = 'LE_LODGE';
UPDATE "properties" SET "name" = 'Le Boutique Hotel Phú Quốc', "short_name" = 'Le Boutique', "address" = 'Khu phức hợp Bãi Trường, Khu phố Đường Bào, Đặc khu Phú Quốc, Tỉnh An Giang' WHERE "id" = 'LE_BOUTIQUE';
UPDATE "properties" SET "name" = 'Le Boutique Villa Jardin', "short_name" = 'Villa Jardin', "address" = 'PG15 Palm Garden, Bãi Trường, Đặc khu Phú Quốc, Tỉnh An Giang' WHERE "id" = 'LE_JARDIN';
UPDATE "properties" SET "name" = 'Le Harmony Spa & Wellness', "short_name" = 'Le Harmony', "address" = 'Căn SV06-V01-V02, Khu biệt thự Sonasea, Đặc khu Phú Quốc, Tỉnh An Giang' WHERE "id" = 'LE_HARMONY';

UPDATE "company_profile" SET "phone" = '+84 792 932 666'
WHERE "id" = 'company' AND ("phone" IS NULL OR btrim("phone") = '' OR regexp_replace("phone", '[^0-9]', '', 'g') IN ('0972932666', '84972932666'));
