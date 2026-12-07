-- CreateEnum
CREATE TYPE "OutletKind" AS ENUM ('RESTAURANT', 'BAR', 'ROOM_SERVICE', 'BEACH_CLUB');

-- CreateEnum
CREATE TYPE "FnbCheckStatus" AS ENUM ('OPEN', 'SETTLED', 'VOID');

-- CreateEnum
CREATE TYPE "FnbSettlement" AS ENUM ('ROOM', 'DIRECT');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'FNB';

-- CreateTable
CREATE TABLE "fnb_outlets" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "OutletKind" NOT NULL DEFAULT 'RESTAURANT',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fnb_outlets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnb_tables" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "seats" INTEGER NOT NULL DEFAULT 4,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "fnb_tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnb_menu_items" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "department" TEXT NOT NULL DEFAULT 'FB_FOOD',
    "price" BIGINT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fnb_menu_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnb_checks" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "outlet_id" UUID NOT NULL,
    "table_id" UUID,
    "status" "FnbCheckStatus" NOT NULL DEFAULT 'OPEN',
    "covers" INTEGER NOT NULL DEFAULT 1,
    "guest_name" TEXT,
    "reservation_id" UUID,
    "discount_bp" INTEGER NOT NULL DEFAULT 0,
    "discount_note" TEXT,
    "settlement" "FnbSettlement",
    "folio_id" UUID,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opened_by" TEXT,
    "settled_at" TIMESTAMP(3),
    "settled_by" TEXT,

    CONSTRAINT "fnb_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnb_check_items" (
    "id" UUID NOT NULL,
    "check_id" UUID NOT NULL,
    "menu_item_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "note" TEXT,
    "sent_at" TIMESTAMP(3),
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "void_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "fnb_check_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fnb_outlets_property_id_code_key" ON "fnb_outlets"("property_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "fnb_tables_outlet_id_name_key" ON "fnb_tables"("outlet_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "fnb_menu_items_outlet_id_code_key" ON "fnb_menu_items"("outlet_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "fnb_checks_number_key" ON "fnb_checks"("number");

-- CreateIndex
CREATE INDEX "fnb_checks_outlet_id_status_idx" ON "fnb_checks"("outlet_id", "status");

-- CreateIndex
CREATE INDEX "fnb_check_items_check_id_idx" ON "fnb_check_items"("check_id");

-- AddForeignKey
ALTER TABLE "fnb_tables" ADD CONSTRAINT "fnb_tables_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "fnb_outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnb_menu_items" ADD CONSTRAINT "fnb_menu_items_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "fnb_outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnb_checks" ADD CONSTRAINT "fnb_checks_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "fnb_outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnb_checks" ADD CONSTRAINT "fnb_checks_table_id_fkey" FOREIGN KEY ("table_id") REFERENCES "fnb_tables"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnb_checks" ADD CONSTRAINT "fnb_checks_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnb_check_items" ADD CONSTRAINT "fnb_check_items_check_id_fkey" FOREIGN KEY ("check_id") REFERENCES "fnb_checks"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Mỗi bàn tối đa một order đang mở
CREATE UNIQUE INDEX "fnb_checks_one_open_per_table" ON "fnb_checks"("table_id") WHERE "status" = 'OPEN' AND "table_id" IS NOT NULL;
ALTER TABLE "fnb_menu_items" ADD CONSTRAINT "fnb_item_price_ok" CHECK ("price" >= 0);
ALTER TABLE "fnb_check_items" ADD CONSTRAINT "fnb_line_ok" CHECK ("quantity" > 0 AND "unit_price" >= 0);
ALTER TABLE "fnb_checks" ADD CONSTRAINT "fnb_check_ok" CHECK ("covers" > 0 AND "discount_bp" BETWEEN 0 AND 10000);
