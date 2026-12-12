-- Phase 105-108: trạng thái khai báo lưu trú (đã xuất file), phòng miễn phí cho đoàn (FOC) và thưởng sản lượng đại lý,
-- phụ tùng thiết yếu theo thiết bị, nhà cung cấp bảo hành và hạn phản hồi trên phiếu hỏng.
SET lock_timeout = '3s';

-- AlterTable
ALTER TABLE "assets" ADD COLUMN     "warranty_contact" TEXT,
ADD COLUMN     "warranty_sla_hours" INTEGER,
ADD COLUMN     "warranty_supplier_id" UUID;

-- AlterTable
ALTER TABLE "sales_contracts" ADD COLUMN     "foc_max_per_group" INTEGER,
ADD COLUMN     "foc_per_paid" INTEGER;

-- AlterTable
ALTER TABLE "stay_occupants" ADD COLUMN     "exported_at" TIMESTAMP(3),
ADD COLUMN     "exported_by" TEXT;

-- AlterTable
ALTER TABLE "work_orders" ADD COLUMN     "warranty_respond_by" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "group_foc_grants" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "reservation_room_id" UUID NOT NULL,
    "night" DATE NOT NULL,
    "original_rate" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "granted_by" TEXT NOT NULL,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_foc_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_rebate_tiers" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "min_room_nights" INTEGER NOT NULL,
    "rebate_bp" INTEGER NOT NULL,

    CONSTRAINT "contract_rebate_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_rebate_accruals" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "room_nights" INTEGER NOT NULL,
    "base" BIGINT NOT NULL,
    "rebate_bp" INTEGER NOT NULL,
    "cumulative" BIGINT NOT NULL,
    "delta" BIGINT NOT NULL,
    "entry_id" UUID,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_rebate_accruals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_spare_parts" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "min_spare_qty" INTEGER NOT NULL DEFAULT 1,
    "note" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_spare_parts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "group_foc_grants_event_id_idx" ON "group_foc_grants"("event_id");

-- CreateIndex
CREATE UNIQUE INDEX "group_foc_grants_reservation_room_id_night_key" ON "group_foc_grants"("reservation_room_id", "night");

-- CreateIndex
CREATE UNIQUE INDEX "contract_rebate_tiers_contract_id_min_room_nights_key" ON "contract_rebate_tiers"("contract_id", "min_room_nights");

-- CreateIndex
CREATE UNIQUE INDEX "contract_rebate_accruals_contract_id_period_key" ON "contract_rebate_accruals"("contract_id", "period");

-- CreateIndex
CREATE INDEX "asset_spare_parts_item_id_idx" ON "asset_spare_parts"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "asset_spare_parts_asset_id_item_id_key" ON "asset_spare_parts"("asset_id", "item_id");

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_warranty_supplier_id_fkey" FOREIGN KEY ("warranty_supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_foc_grants" ADD CONSTRAINT "group_foc_grants_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_foc_grants" ADD CONSTRAINT "group_foc_grants_reservation_room_id_fkey" FOREIGN KEY ("reservation_room_id") REFERENCES "reservation_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_rebate_tiers" ADD CONSTRAINT "contract_rebate_tiers_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sales_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_rebate_accruals" ADD CONSTRAINT "contract_rebate_accruals_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sales_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_spare_parts" ADD CONSTRAINT "asset_spare_parts_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_spare_parts" ADD CONSTRAINT "asset_spare_parts_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ràng buộc nghiệp vụ
ALTER TABLE "sales_contracts" ADD CONSTRAINT "sales_contracts_foc_chk" CHECK ((foc_per_paid IS NULL OR foc_per_paid BETWEEN 2 AND 100) AND (foc_max_per_group IS NULL OR foc_max_per_group >= 0));
ALTER TABLE "contract_rebate_tiers" ADD CONSTRAINT "contract_rebate_tiers_chk" CHECK (min_room_nights > 0 AND rebate_bp BETWEEN 0 AND 3000);
ALTER TABLE "contract_rebate_accruals" ADD CONSTRAINT "contract_rebate_accruals_period_chk" CHECK (period ~ '^\d{4}-(0[1-9]|1[0-2])$' AND room_nights >= 0 AND base >= 0 AND cumulative >= 0);
ALTER TABLE "group_foc_grants" ADD CONSTRAINT "group_foc_grants_rate_chk" CHECK (original_rate > 0);
ALTER TABLE "asset_spare_parts" ADD CONSTRAINT "asset_spare_parts_min_chk" CHECK (min_spare_qty >= 1);
ALTER TABLE "assets" ADD CONSTRAINT "assets_warranty_sla_chk" CHECK (warranty_sla_hours IS NULL OR warranty_sla_hours BETWEEN 1 AND 720);

-- Trích trước thưởng sản lượng là chứng từ: không sửa, không xoá
CREATE OR REPLACE FUNCTION contract_rebate_accruals_guard() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'REBATE_ACCRUAL_IMMUTABLE: trích trước thưởng sản lượng không sửa / xoá được, hãy ghi kỳ sau';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER contract_rebate_accruals_guard BEFORE UPDATE OR DELETE ON "contract_rebate_accruals" FOR EACH ROW EXECUTE FUNCTION contract_rebate_accruals_guard();
