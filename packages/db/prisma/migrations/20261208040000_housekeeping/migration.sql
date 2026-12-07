-- AlterTable
ALTER TABLE "room_nights" ADD COLUMN     "out_of_order_id" UUID;

-- CreateTable
CREATE TABLE "hk_assignments" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "business_date" DATE NOT NULL,
    "room_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "assigned_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hk_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_out_of_orders" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_id" UUID NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "released_at" TIMESTAMP(3),
    "released_by" TEXT,

    CONSTRAINT "room_out_of_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hk_assignments_property_id_business_date_user_id_idx" ON "hk_assignments"("property_id", "business_date", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "hk_assignments_room_id_business_date_key" ON "hk_assignments"("room_id", "business_date");

-- CreateIndex
CREATE INDEX "room_out_of_orders_room_id_idx" ON "room_out_of_orders"("room_id");

