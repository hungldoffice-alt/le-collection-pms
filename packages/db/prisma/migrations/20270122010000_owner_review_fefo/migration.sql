-- Phase 41–44: hợp đồng chủ sở hữu, tin nhắn theo mốc, đánh giá trực tuyến, lô hàng FEFO, định mức món
-- CreateEnum
CREATE TYPE "ReviewSource" AS ENUM ('GOOGLE', 'BOOKING', 'AGODA', 'EXPEDIA', 'TRIPADVISOR', 'TRAVELOKA', 'AIRBNB', 'SURVEY', 'OTHER');

-- CreateEnum
CREATE TYPE "ReviewResponseStatus" AS ENUM ('NONE', 'DRAFT', 'PENDING_MANAGER_APPROVAL', 'APPROVED', 'PUBLISHED', 'REJECTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MessageKind" ADD VALUE 'BOOKING_CONFIRMED';
ALTER TYPE "MessageKind" ADD VALUE 'DEPOSIT_REMINDER';

-- DropIndex
DROP INDEX "guest_messages_reservation_id_kind_channel_key";

-- AlterTable
ALTER TABLE "guest_messages" ADD COLUMN     "milestone" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "owner_contract_id" UUID;

-- AlterTable

-- AlterTable
ALTER TABLE "stock_doc_lines" ADD COLUMN     "expiry_date" DATE,
ADD COLUMN     "lot_no" TEXT;

-- AlterTable
ALTER TABLE "stock_items" ADD COLUMN     "perishable" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "owner_contracts" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "owner_name" TEXT NOT NULL,
    "contract_no" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "room_ids" UUID[],
    "mgmt_fee_bp" INTEGER NOT NULL DEFAULT 0,
    "ffe_reserve_bp" INTEGER NOT NULL DEFAULT 0,
    "deduct_commission" BOOLEAN NOT NULL DEFAULT true,
    "deduct_consumables" BOOLEAN NOT NULL DEFAULT true,
    "annual_free_nights" INTEGER NOT NULL DEFAULT 0,
    "blackout_dates" JSONB NOT NULL DEFAULT '[]',
    "turnover_fee" BIGINT NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "owner_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_reviews" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "source" "ReviewSource" NOT NULL,
    "external_id" TEXT,
    "rating10" INTEGER NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'vi',
    "title" TEXT,
    "body" TEXT NOT NULL,
    "reviewer_name" TEXT,
    "reviewed_at" TIMESTAMP(3) NOT NULL,
    "sentiment" TEXT NOT NULL,
    "tags" TEXT[],
    "needs_approval" BOOLEAN NOT NULL DEFAULT false,
    "response_draft" TEXT,
    "response_by" TEXT,
    "response_by_type" TEXT,
    "response_status" "ReviewResponseStatus" NOT NULL DEFAULT 'NONE',
    "approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "published_at" TIMESTAMP(3),
    "published_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "guest_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_lots" (
    "id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "lot_no" TEXT,
    "expiry_date" DATE,
    "received_qty" DECIMAL(19,4) NOT NULL,
    "remaining_qty" DECIMAL(19,4) NOT NULL,
    "doc_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_lot_moves" (
    "id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,

    CONSTRAINT "stock_lot_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_recipe_lines" (
    "id" UUID NOT NULL,
    "menu_item_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_recipe_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "owner_contracts_property_id_idx" ON "owner_contracts"("property_id");

-- CreateIndex
CREATE INDEX "guest_reviews_property_id_reviewed_at_idx" ON "guest_reviews"("property_id", "reviewed_at");

-- CreateIndex
CREATE INDEX "guest_reviews_response_status_idx" ON "guest_reviews"("response_status");

-- CreateIndex
CREATE UNIQUE INDEX "guest_reviews_source_external_id_key" ON "guest_reviews"("source", "external_id");

-- CreateIndex
CREATE INDEX "stock_lots_warehouse_id_item_id_expiry_date_idx" ON "stock_lots"("warehouse_id", "item_id", "expiry_date");

-- CreateIndex
CREATE INDEX "stock_lot_moves_doc_id_idx" ON "stock_lot_moves"("doc_id");

-- CreateIndex
CREATE UNIQUE INDEX "menu_recipe_lines_menu_item_id_item_id_key" ON "menu_recipe_lines"("menu_item_id", "item_id");

-- CreateIndex
CREATE UNIQUE INDEX "guest_messages_reservation_id_kind_channel_milestone_key" ON "guest_messages"("reservation_id", "kind", "channel", "milestone");

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_owner_contract_id_fkey" FOREIGN KEY ("owner_contract_id") REFERENCES "owner_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lot_moves" ADD CONSTRAINT "stock_lot_moves_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "stock_lots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_recipe_lines" ADD CONSTRAINT "menu_recipe_lines_menu_item_id_fkey" FOREIGN KEY ("menu_item_id") REFERENCES "fnb_menu_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_recipe_lines" ADD CONSTRAINT "menu_recipe_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

