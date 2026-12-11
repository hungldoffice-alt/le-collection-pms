-- CreateEnum
CREATE TYPE "MealPlan" AS ENUM ('RO', 'BB', 'HB', 'FB');

-- CreateEnum
CREATE TYPE "ReservationServiceStatus" AS ENUM ('PENDING', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LostItemStatus" AS ENUM ('HELD', 'RETURNED', 'DISPOSED');

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "no_post" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rate_plan_id" UUID;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'VND',
ADD COLUMN     "exchange_rate" DECIMAL(19,4),
ADD COLUMN     "foreign_amount" DECIMAL(19,2);

-- CreateTable
CREATE TABLE "rate_plans" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "meal_plan" "MealPlan" NOT NULL DEFAULT 'RO',
    "refundable" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rate_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_plan_prices" (
    "id" UUID NOT NULL,
    "rate_plan_id" UUID NOT NULL,
    "room_type_id" UUID NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "price" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rate_plan_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_plan_packages" (
    "id" UUID NOT NULL,
    "rate_plan_id" UUID NOT NULL,
    "department" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "adult_amount" BIGINT NOT NULL,
    "child_amount" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "rate_plan_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reservation_night_rates" (
    "reservation_room_id" UUID NOT NULL,
    "night" DATE NOT NULL,
    "rate" BIGINT NOT NULL,

    CONSTRAINT "reservation_night_rates_pkey" PRIMARY KEY ("reservation_room_id","night")
);

-- CreateTable
CREATE TABLE "exchange_rates" (
    "currency" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "rate" DECIMAL(19,4) NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("currency","date")
);

-- CreateTable
CREATE TABLE "special_services" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" BIGINT NOT NULL DEFAULT 0,
    "department" TEXT NOT NULL DEFAULT 'MISC',
    "for_housekeeping" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "special_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reservation_services" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "service_date" DATE NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "note" TEXT,
    "status" "ReservationServiceStatus" NOT NULL DEFAULT 'PENDING',
    "done_by" TEXT,
    "done_at" TIMESTAMP(3),
    "folio_line_id" UUID,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservation_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lost_items" (
    "id" UUID NOT NULL,
    "item_no" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "found_at" TIMESTAMP(3) NOT NULL,
    "location" TEXT NOT NULL,
    "room_number" TEXT,
    "description" TEXT NOT NULL,
    "found_by" TEXT NOT NULL,
    "stored_at" TEXT,
    "status" "LostItemStatus" NOT NULL DEFAULT 'HELD',
    "guest_name" TEXT,
    "returned_to" TEXT,
    "closed_at" TIMESTAMP(3),
    "close_note" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lost_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rate_plans_property_id_code_key" ON "rate_plans"("property_id", "code");

-- CreateIndex
CREATE INDEX "rate_plan_prices_rate_plan_id_room_type_id_from_date_idx" ON "rate_plan_prices"("rate_plan_id", "room_type_id", "from_date");

-- CreateIndex
CREATE UNIQUE INDEX "special_services_property_id_code_key" ON "special_services"("property_id", "code");

-- CreateIndex
CREATE INDEX "reservation_services_service_date_status_idx" ON "reservation_services"("service_date", "status");

-- CreateIndex
CREATE UNIQUE INDEX "lost_items_item_no_key" ON "lost_items"("item_no");

-- CreateIndex
CREATE INDEX "lost_items_property_id_status_idx" ON "lost_items"("property_id", "status");

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_rate_plan_id_fkey" FOREIGN KEY ("rate_plan_id") REFERENCES "rate_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rate_plans" ADD CONSTRAINT "rate_plans_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rate_plan_prices" ADD CONSTRAINT "rate_plan_prices_rate_plan_id_fkey" FOREIGN KEY ("rate_plan_id") REFERENCES "rate_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rate_plan_prices" ADD CONSTRAINT "rate_plan_prices_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rate_plan_packages" ADD CONSTRAINT "rate_plan_packages_rate_plan_id_fkey" FOREIGN KEY ("rate_plan_id") REFERENCES "rate_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_night_rates" ADD CONSTRAINT "reservation_night_rates_reservation_room_id_fkey" FOREIGN KEY ("reservation_room_id") REFERENCES "reservation_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "special_services" ADD CONSTRAINT "special_services_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_services" ADD CONSTRAINT "reservation_services_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_services" ADD CONSTRAINT "reservation_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "special_services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lost_items" ADD CONSTRAINT "lost_items_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Giá theo mùa: các khoảng ngày của cùng mã giá + hạng phòng không chồng nhau
ALTER TABLE "rate_plan_prices" ADD CONSTRAINT "rate_plan_prices_no_overlap"
  EXCLUDE USING gist ("rate_plan_id" WITH =, "room_type_id" WITH =, daterange("from_date", "to_date", '[]') WITH &&);
ALTER TABLE "rate_plan_prices" ADD CONSTRAINT "rate_plan_prices_valid" CHECK ("to_date" >= "from_date" AND "price" >= 0);
ALTER TABLE "rate_plan_packages" ADD CONSTRAINT "rate_plan_packages_amount" CHECK ("adult_amount" >= 0 AND "child_amount" >= 0);
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_positive" CHECK ("rate" > 0);
