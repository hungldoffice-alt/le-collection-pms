-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- CreateEnum
CREATE TYPE "IdDocType" AS ENUM ('CCCD', 'PASSPORT', 'OTHER');

-- AlterTable
ALTER TABLE "guests" ADD COLUMN     "address" TEXT,
ADD COLUMN     "gender" "Gender";

-- CreateTable
CREATE TABLE "stay_occupants" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "room_id" UUID,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "full_name" TEXT NOT NULL,
    "gender" "Gender",
    "date_of_birth" DATE,
    "nationality" TEXT NOT NULL DEFAULT 'VN',
    "id_type" "IdDocType",
    "id_number" TEXT,
    "address" TEXT,
    "visa_type" TEXT,
    "entry_date" DATE,
    "entry_port" TEXT,
    "declared_at" TIMESTAMP(3),
    "declared_by" TEXT,
    "anonymized_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stay_occupants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stay_occupants_reservation_id_idx" ON "stay_occupants"("reservation_id");

-- CreateIndex
CREATE INDEX "stay_occupants_id_number_idx" ON "stay_occupants"("id_number");

-- AddForeignKey
ALTER TABLE "stay_occupants" ADD CONSTRAINT "stay_occupants_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_occupants" ADD CONSTRAINT "stay_occupants_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Quốc tịch dạng mã ISO 2 chữ cái; khách chính tối đa một người mỗi đặt phòng
ALTER TABLE "stay_occupants" ADD CONSTRAINT "stay_occupants_nationality_chk" CHECK ("nationality" ~ '^[A-Z]{2}$');
CREATE UNIQUE INDEX "stay_occupants_one_primary" ON "stay_occupants"("reservation_id") WHERE "is_primary";
