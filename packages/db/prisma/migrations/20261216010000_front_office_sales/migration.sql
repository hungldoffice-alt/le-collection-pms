-- Lễ tân và Kinh doanh: danh mục nguồn đặt, phân khúc thị trường, thêm trường cho đặt phòng
CREATE TYPE "BookingSourceKind" AS ENUM ('DIRECT', 'WALK_IN', 'OTA', 'AGENT', 'OTHER');

CREATE TABLE "booking_sources" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "property_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "BookingSourceKind" NOT NULL DEFAULT 'OTHER',
    "default_segment" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 100,
    CONSTRAINT "booking_sources_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "booking_sources_property_id_name_key" ON "booking_sources"("property_id", "name");
ALTER TABLE "booking_sources" ADD CONSTRAINT "booking_sources_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "market_segments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "property_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 100,
    CONSTRAINT "market_segments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "market_segments_property_id_name_key" ON "market_segments"("property_id", "name");
ALTER TABLE "market_segments" ADD CONSTRAINT "market_segments_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "reservations" ADD COLUMN "segment" TEXT;
ALTER TABLE "reservations" ADD COLUMN "special_request" TEXT;
ALTER TABLE "reservations" ADD COLUMN "cancel_reason" TEXT;

-- Danh mục mặc định cho mọi cơ sở bán phòng (giống danh sách của ASTA)
INSERT INTO "booking_sources" ("property_id", "name", "kind", "default_segment", "sort_order")
SELECT p.id, s.name, s.kind::"BookingSourceKind", s.seg, s.ord
FROM "properties" p
CROSS JOIN (VALUES
  ('DIRECT', 'DIRECT', 'Retail', 1),
  ('Walk-in', 'WALK_IN', 'Retail', 2),
  ('Website', 'DIRECT', 'Retail', 3),
  ('Booking.com', 'OTA', 'Retail', 10),
  ('Agoda', 'OTA', 'Retail', 11),
  ('Expedia', 'OTA', 'Retail', 12),
  ('Traveloka', 'OTA', 'Retail', 13),
  ('Trip.com', 'OTA', 'Retail', 14),
  ('Airbnb', 'OTA', 'Retail', 15),
  ('WEB', 'DIRECT', 'Retail', 4),
  ('GROUP', 'OTHER', 'Tour group', 20),
  ('TA', 'AGENT', 'Wholesale', 30),
  ('TO', 'AGENT', 'Tour group', 31),
  ('CORPORATE', 'AGENT', 'Corporate', 32),
  ('OTA', 'OTA', 'Retail', 33)
) AS s(name, kind, seg, ord)
WHERE p.kind <> 'SPA';

INSERT INTO "market_segments" ("property_id", "name", "sort_order")
SELECT p.id, s.name, s.ord
FROM "properties" p
CROSS JOIN (VALUES ('Retail', 1), ('Corporate', 2), ('Corporate group', 3), ('Contract', 4), ('Tour group', 5), ('Wholesale', 6), ('MICE', 7), ('Complimentary', 8), ('House use', 9)) AS s(name, ord)
WHERE p.kind <> 'SPA';

-- Nguồn đã có trong đặt phòng cũ (ví dụ nhập từ ASTA) cũng vào danh mục
INSERT INTO "booking_sources" ("property_id", "name", "kind", "sort_order")
SELECT DISTINCT r.property_id, r.channel, 'OTHER'::"BookingSourceKind", 50
FROM "reservations" r
ON CONFLICT ("property_id", "name") DO NOTHING;
