-- CreateEnum
CREATE TYPE "EcoOptInKind" AS ENUM ('LINEN_REUSE', 'SKIP_SERVICE');

-- AlterTable
ALTER TABLE "allotments" ADD COLUMN     "released_at" TIMESTAMP(3),
ADD COLUMN     "released_rooms" INTEGER;

-- AlterTable
ALTER TABLE "production_batches" ADD COLUMN     "plastic_avoided_per_unit" INTEGER;

-- AlterTable
ALTER TABLE "stock_items" ADD COLUMN     "transit_lead_days" INTEGER;

-- CreateTable
CREATE TABLE "contract_rate_seasons" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "room_type_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "rate" BIGINT NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_rate_seasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_season_buffers" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "multiplier_bp" INTEGER NOT NULL,
    "reason" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_season_buffers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eco_opt_ins" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "night" DATE NOT NULL,
    "kind" "EcoOptInKind" NOT NULL,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eco_opt_ins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_lockdowns" (
    "id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "started_by" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "snapshot" JSONB NOT NULL DEFAULT '{}',
    "ended_at" TIMESTAMP(3),
    "ended_by" TEXT,
    "end_note" TEXT,

    CONSTRAINT "system_lockdowns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contract_rate_seasons_contract_id_room_type_id_start_date_idx" ON "contract_rate_seasons"("contract_id", "room_type_id", "start_date");

-- CreateIndex
CREATE INDEX "contract_rate_seasons_room_type_id_idx" ON "contract_rate_seasons"("room_type_id");

-- CreateIndex
CREATE INDEX "stock_season_buffers_property_id_start_date_idx" ON "stock_season_buffers"("property_id", "start_date");

-- CreateIndex
CREATE INDEX "eco_opt_ins_property_id_night_idx" ON "eco_opt_ins"("property_id", "night");

-- CreateIndex
CREATE UNIQUE INDEX "eco_opt_ins_reservation_id_night_kind_key" ON "eco_opt_ins"("reservation_id", "night", "kind");

-- CreateIndex
CREATE INDEX "system_lockdowns_ended_at_idx" ON "system_lockdowns"("ended_at");

-- AddForeignKey
ALTER TABLE "contract_rate_seasons" ADD CONSTRAINT "contract_rate_seasons_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sales_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_rate_seasons" ADD CONSTRAINT "contract_rate_seasons_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Phase 73-76: ràng buộc dữ liệu
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_transit_lead_chk" CHECK ("transit_lead_days" IS NULL OR "transit_lead_days" BETWEEN 0 AND 60);
ALTER TABLE "stock_season_buffers" ADD CONSTRAINT "stock_season_buffers_chk" CHECK ("end_date" >= "start_date" AND "multiplier_bp" BETWEEN 5000 AND 30000);
ALTER TABLE "contract_rate_seasons" ADD CONSTRAINT "contract_rate_seasons_chk" CHECK ("end_date" >= "start_date" AND "rate" >= 0);
ALTER TABLE "allotments" ADD CONSTRAINT "allotments_released_chk" CHECK ("released_rooms" IS NULL OR ("released_rooms" >= 0 AND "released_rooms" <= "rooms"));
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_plastic_chk" CHECK ("plastic_avoided_per_unit" IS NULL OR "plastic_avoided_per_unit" BETWEEN 0 AND 1000);
-- chỉ một lần khoá khẩn cấp đang hiệu lực
CREATE UNIQUE INDEX "system_lockdowns_one_active" ON "system_lockdowns" ((true)) WHERE "ended_at" IS NULL;
