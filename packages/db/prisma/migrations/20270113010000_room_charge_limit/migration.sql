ALTER TABLE "reservations" ADD COLUMN "room_charge_limit" BIGINT;
ALTER TABLE "reservations" ADD COLUMN "ota_collect" BOOLEAN NOT NULL DEFAULT false;
