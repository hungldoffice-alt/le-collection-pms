-- Bán vượt có kiểm soát: đặt phòng theo hạng chưa xếp số phòng, giới hạn theo hạng × đêm, ghi nhận chuyển khách (walk)
ALTER TABLE "reservations" ADD COLUMN "overbooked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "reservations" ADD COLUMN "overbook_rate" BIGINT;
ALTER TABLE "reservations" ADD COLUMN "walked_at" TIMESTAMP(3);
ALTER TABLE "reservations" ADD COLUMN "walked_to" TEXT;
ALTER TABLE "reservations" ADD COLUMN "walk_compensation" BIGINT;

CREATE TABLE "overbook_limits" (
    "property_id" TEXT NOT NULL,
    "room_type_id" UUID NOT NULL,
    "night" DATE NOT NULL,
    "limit" INTEGER NOT NULL,
    "reason" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" TEXT,
    CONSTRAINT "overbook_limits_pkey" PRIMARY KEY ("property_id","room_type_id","night"),
    CONSTRAINT "overbook_limits_limit_chk" CHECK ("limit" >= 0 AND "limit" <= 50)
);

-- Đặt phòng bán vượt đang chờ xếp phòng: tra nhanh theo cơ sở, hạng
CREATE INDEX "reservations_overbooked_idx" ON "reservations" ("property_id", "waitlist_room_type_id", "check_in") WHERE "overbooked";
