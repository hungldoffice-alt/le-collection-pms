-- Đặt phòng mở rộng (theo nghiệp vụ lễ tân Smile): danh sách chờ, giường phụ, giờ đến/đi, chuyến bay,
-- số huỷ và khôi phục, nhân bản, khách ở chung có folio riêng.
ALTER TYPE "ReservationStatus" ADD VALUE IF NOT EXISTS 'WAITLIST' BEFORE 'TENTATIVE';

ALTER TABLE "room_types" ADD COLUMN "extra_bed_rate" BIGINT NOT NULL DEFAULT 0;

ALTER TABLE "reservations"
  ADD COLUMN "cancel_no" TEXT,
  ADD COLUMN "cancelled_at" TIMESTAMP(3),
  ADD COLUMN "cancelled_by" TEXT,
  ADD COLUMN "eta" TEXT,
  ADD COLUMN "etd" TEXT,
  ADD COLUMN "arrival_flight" TEXT,
  ADD COLUMN "departure_flight" TEXT,
  ADD COLUMN "pickup" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "dropoff" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "waitlist_room_type_id" UUID,
  ADD COLUMN "waitlist_rooms" INTEGER,
  ADD COLUMN "copied_from_id" UUID;
CREATE UNIQUE INDEX "reservations_cancel_no_key" ON "reservations"("cancel_no");

ALTER TABLE "reservation_rooms"
  ADD COLUMN "extra_beds" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "extra_bed_rate" BIGINT NOT NULL DEFAULT 0;

ALTER TABLE "stay_occupants"
  ADD COLUMN "folio_id" UUID,
  ADD COLUMN "left_at" TIMESTAMP(3);
CREATE UNIQUE INDEX "stay_occupants_folio_id_key" ON "stay_occupants"("folio_id");
ALTER TABLE "stay_occupants" ADD CONSTRAINT "stay_occupants_folio_id_fkey" FOREIGN KEY ("folio_id") REFERENCES "folios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
