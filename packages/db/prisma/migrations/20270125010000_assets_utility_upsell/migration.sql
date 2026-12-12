-- CreateEnum
CREATE TYPE "UpgradeOfferStatus" AS ENUM ('OFFERED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED');

-- AlterTable
ALTER TABLE "assets" ADD COLUMN     "category" TEXT,
ADD COLUMN     "room_id" UUID,
ADD COLUMN     "serial_no" TEXT,
ADD COLUMN     "warranty_expires_at" DATE;

-- CreateTable
CREATE TABLE "asset_transfers" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "from_property_id" TEXT NOT NULL,
    "to_property_id" TEXT NOT NULL,
    "transfer_date" DATE NOT NULL,
    "cost" BIGINT NOT NULL,
    "accumulated" BIGINT NOT NULL,
    "gl_entry_id" UUID,
    "reason" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "utility_alerts" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reading_id" UUID NOT NULL,
    "meter" TEXT NOT NULL,
    "meter_code" TEXT NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "usage" DECIMAL(19,3) NOT NULL,
    "room_nights" INTEGER NOT NULL,
    "per_unit" DECIMAL(19,4) NOT NULL,
    "baseline" DECIMAL(19,4) NOT NULL,
    "increase_pct" DECIMAL(9,2) NOT NULL,
    "basis" TEXT NOT NULL,
    "ack_by" TEXT,
    "ack_at" TIMESTAMP(3),
    "ack_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "utility_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "upgrade_offers" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "reservation_room_id" UUID NOT NULL,
    "from_room_type_id" UUID NOT NULL,
    "to_room_type_id" UUID NOT NULL,
    "nights" INTEGER NOT NULL,
    "price_per_night" BIGINT NOT NULL,
    "total" BIGINT NOT NULL,
    "token" TEXT NOT NULL,
    "status" "UpgradeOfferStatus" NOT NULL DEFAULT 'OFFERED',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "accepted_by" TEXT,
    "room_id" UUID,
    "folio_line_id" UUID,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "upgrade_offers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "asset_transfers_asset_id_idx" ON "asset_transfers"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "utility_alerts_reading_id_key" ON "utility_alerts"("reading_id");

-- CreateIndex
CREATE INDEX "utility_alerts_property_id_created_at_idx" ON "utility_alerts"("property_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "upgrade_offers_token_key" ON "upgrade_offers"("token");

-- CreateIndex
CREATE INDEX "upgrade_offers_property_id_status_idx" ON "upgrade_offers"("property_id", "status");

-- CreateIndex
CREATE INDEX "upgrade_offers_reservation_id_idx" ON "upgrade_offers"("reservation_id");

-- AddForeignKey
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upgrade_offers" ADD CONSTRAINT "upgrade_offers_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upgrade_offers" ADD CONSTRAINT "upgrade_offers_from_room_type_id_fkey" FOREIGN KEY ("from_room_type_id") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upgrade_offers" ADD CONSTRAINT "upgrade_offers_to_room_type_id_fkey" FOREIGN KEY ("to_room_type_id") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upgrade_offers" ADD CONSTRAINT "upgrade_offers_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------- Phase 53
ALTER TABLE "assets" ADD CONSTRAINT "assets_category_chk" CHECK ("category" IS NULL OR "category" IN ('FFE', 'OSE', 'IT', 'VEHICLE', 'BUILDING', 'OTHER'));
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_chk" CHECK ("from_property_id" <> "to_property_id" AND "cost" >= 0 AND "accumulated" >= 0 AND "accumulated" <= "cost" AND length(trim("reason")) >= 5);

-- ---------------------------------------------------------------- Phase 54
ALTER TABLE "utility_alerts" ADD CONSTRAINT "utility_alerts_basis_chk" CHECK ("basis" IN ('ORN', 'DAY') AND "period_to" > "period_from");

-- ---------------------------------------------------------------- Phase 55
ALTER TABLE "upgrade_offers" ADD CONSTRAINT "upgrade_offers_amount_chk" CHECK ("nights" > 0 AND "price_per_night" >= 0 AND "total" = "price_per_night" * "nights" AND "from_room_type_id" <> "to_room_type_id");
ALTER TABLE "upgrade_offers" ADD CONSTRAINT "upgrade_offers_accepted_chk" CHECK ("status" <> 'ACCEPTED' OR ("accepted_at" IS NOT NULL AND "accepted_by" IS NOT NULL AND "room_id" IS NOT NULL));
-- Mỗi phòng của đặt phòng chỉ có một lời mời đang mở
CREATE UNIQUE INDEX "upgrade_offers_open_key" ON "upgrade_offers"("reservation_room_id") WHERE "status" = 'OFFERED';

-- ---------------------------------------------------------------- Phase 56: pháp nhân riêng theo cơ sở (mặc định trống = công ty chính)
-- CreateEnum
CREATE TYPE "OrganizationKind" AS ENUM ('OWNED', 'MANAGED', 'FRANCHISE');

-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "organization_id" UUID;

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tax_code" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "kind" "OrganizationKind" NOT NULL DEFAULT 'OWNED',
    "legal_rep" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "bank_bin" TEXT,
    "bank_account_no" TEXT,
    "bank_account_name" TEXT,
    "logo_path" TEXT,
    "einvoice_ready" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" TEXT,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organizations_code_key" ON "organizations"("code");

-- CreateIndex
CREATE UNIQUE INDEX "organizations_tax_code_key" ON "organizations"("tax_code");

-- AddForeignKey
ALTER TABLE "properties" ADD CONSTRAINT "properties_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "organizations" ADD CONSTRAINT "organizations_code_chk" CHECK (code ~ '^[A-Z0-9_]{2,20}$');
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_tax_code_chk" CHECK (tax_code ~ '^[0-9]{10}(-[0-9]{3})?$');
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_bank_chk" CHECK ((bank_account_no IS NULL) = (bank_bin IS NULL));
