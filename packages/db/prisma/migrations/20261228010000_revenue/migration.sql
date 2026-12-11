-- Quản lý doanh thu: giới hạn bán theo ngày cho từng hạng phòng
CREATE TABLE "sell_restrictions" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_type_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "min_stay" INTEGER,
    "max_stay" INTEGER,
    "cta" BOOLEAN NOT NULL DEFAULT false,
    "ctd" BOOLEAN NOT NULL DEFAULT false,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sell_restrictions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sell_restrictions_stay_check" CHECK (("min_stay" IS NULL OR "min_stay" >= 1) AND ("max_stay" IS NULL OR "max_stay" >= 1))
);

CREATE UNIQUE INDEX "sell_restrictions_room_type_id_date_key" ON "sell_restrictions"("room_type_id", "date");
CREATE INDEX "sell_restrictions_property_id_date_idx" ON "sell_restrictions"("property_id", "date");

ALTER TABLE "sell_restrictions" ADD CONSTRAINT "sell_restrictions_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;
