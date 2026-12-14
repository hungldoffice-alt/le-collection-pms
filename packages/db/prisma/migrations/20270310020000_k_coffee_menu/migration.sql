SET lock_timeout = '3s';
-- K Coffee tại Le Harmony Spa: điểm bán quán cà phê + thực đơn 23 món (giá đã gồm phí, thuế). Cùng dữ liệu với prisma/k-coffee.ts.
-- Chỉ thêm khi cơ sở LE_HARMONY có (máy mới chưa seed thì bỏ qua, seed tự thêm); chạy lại không ghi đè món đã sửa.
INSERT INTO "fnb_outlets" ("id", "property_id", "code", "name", "kind", "is_active", "created_at")
SELECT gen_random_uuid(), 'LE_HARMONY', 'KCOFFEE', 'K Coffee', 'CAFE', true, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "properties" WHERE "id" = 'LE_HARMONY')
ON CONFLICT ("property_id", "code") DO NOTHING;

INSERT INTO "fnb_menu_items" ("id", "outlet_id", "code", "name", "category", "department", "price", "is_active", "sort", "created_at")
SELECT gen_random_uuid(), o."id", m.code, m.name, m.category, 'FB_BEVERAGE', m.price, true, m.sort, CURRENT_TIMESTAMP
FROM "fnb_outlets" o
CROSS JOIN (VALUES
  ('KC01', 'Coffee', 'Americano đá (Korea style)', 25000, 0),
  ('KC02', 'Coffee', 'Coffee pha máy (Espresso)', 25000, 1),
  ('KC03', 'Coffee', 'Coffee pha phin', 25000, 2),
  ('KC04', 'Coffee', 'Coffee kem muối', 34000, 3),
  ('KC05', 'Coffee', 'Bạc xỉu đá', 32000, 4),
  ('KC06', 'Coffee', 'Cafe sữa', 29000, 5),
  ('KC07', 'Coffee', 'Phindi hạnh nhân', 32000, 6),
  ('KM01', 'Matcha', 'Matcha latte', 35000, 7),
  ('KM02', 'Matcha', 'Matcha latte kem muối', 40000, 8),
  ('KM03', 'Matcha', 'Matcha dừa', 35000, 9),
  ('KM04', 'Matcha', 'Matcha coldwhisk', 40000, 10),
  ('KA01', 'Cacao', 'Cacao kem muối biển', 35000, 11),
  ('KB01', 'Coldbrew', 'Coldbrew', 32000, 12),
  ('KB02', 'Coldbrew', 'Sunrise Coldbrew (coldbrew thơm)', 32000, 13),
  ('KB03', 'Coldbrew', 'Sunset Coldbrew (coldbrew cam mật ong)', 32000, 14),
  ('KB04', 'Coldbrew', 'Coco Coldbrew', 32000, 15),
  ('KB05', 'Coldbrew', 'Pink grapefruit Coldbrew', 32000, 16),
  ('KB06', 'Coldbrew', 'Pink guava Coldbrew', 32000, 17),
  ('KJ01', 'Nước ép', 'Nước ép cam', 25000, 18),
  ('KT01', 'Trà', 'Trà đào cam sả', 35000, 19),
  ('KT02', 'Trà', 'Trà ổi hồng kem muối', 35000, 20),
  ('KT03', 'Trà', 'Trà ô long mật sim hạt đát', 40000, 21),
  ('KO01', 'Món khác', 'Sữa tươi thốt nốt rim', 30000, 22)
) AS m(code, category, name, price, sort)
WHERE o."property_id" = 'LE_HARMONY' AND o."code" = 'KCOFFEE'
ON CONFLICT ("outlet_id", "code") DO NOTHING;
