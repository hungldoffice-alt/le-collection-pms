-- CreateEnum
CREATE TYPE "PromotionKind" AS ENUM ('PERCENT', 'AMOUNT');

-- AlterTable
ALTER TABLE "rate_plan_packages" ADD COLUMN     "per_stay" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "rate_plans" ADD COLUMN     "archived_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "promo_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "source_amount" DECIMAL(19,2),
ADD COLUMN     "source_currency" TEXT,
ADD COLUMN     "source_exchange_rate" DECIMAL(19,4),
ADD COLUMN     "source_vnd_amount" BIGINT;

-- AlterTable
ALTER TABLE "room_types" ADD COLUMN     "archived_at" TIMESTAMP(3),
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "rate_promotions" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PromotionKind" NOT NULL,
    "value_bp" INTEGER NOT NULL DEFAULT 0,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "stackable" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "stay_from" DATE,
    "stay_to" DATE,
    "min_nights" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "rate_promotions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rate_promotions_property_id_code_key" ON "rate_promotions"("property_id", "code");

-- AddForeignKey
ALTER TABLE "rate_promotions" ADD CONSTRAINT "rate_promotions_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Phase 33: khuyến mãi hợp lệ (giá trị dương, đúng loại; ngày áp dụng hợp lệ)
ALTER TABLE "rate_promotions" ADD CONSTRAINT "rate_promotions_value_chk" CHECK (
  ("kind" = 'PERCENT' AND "value_bp" BETWEEN 1 AND 10000 AND "amount" = 0)
  OR ("kind" = 'AMOUNT' AND "amount" > 0 AND "value_bp" = 0)
);
ALTER TABLE "rate_promotions" ADD CONSTRAINT "rate_promotions_dates_chk" CHECK ("stay_from" IS NULL OR "stay_to" IS NULL OR "stay_to" >= "stay_from");
ALTER TABLE "rate_promotions" ADD CONSTRAINT "rate_promotions_min_nights_chk" CHECK ("min_nights" BETWEEN 1 AND 60);
ALTER TABLE "rate_promotions" ADD CONSTRAINT "rate_promotions_code_upper_chk" CHECK ("code" = upper("code"));

-- Phase 34: đặt phòng ngoại tệ khai báo đủ bộ (tiền tệ, số tiền, tỷ giá, VND quy đổi) hoặc không khai gì
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_source_fx_chk" CHECK (
  ("source_currency" IS NULL AND "source_amount" IS NULL AND "source_exchange_rate" IS NULL AND "source_vnd_amount" IS NULL)
  OR ("source_currency" <> 'VND' AND "source_amount" > 0 AND "source_exchange_rate" > 0 AND "source_vnd_amount" > 0)
);

-- Phase 35: lưu trữ khớp với trạng thái hoạt động
ALTER TABLE "room_types" ADD CONSTRAINT "room_types_archived_chk" CHECK ("is_active" OR "archived_at" IS NOT NULL);
UPDATE "rate_plans" SET "archived_at" = CURRENT_TIMESTAMP WHERE NOT "is_active" AND "archived_at" IS NULL;
ALTER TABLE "rate_plans" ADD CONSTRAINT "rate_plans_archived_chk" CHECK ("is_active" OR "archived_at" IS NOT NULL);

-- Phase 35: mã danh mục viết hoa. Dữ liệu cũ viết thường được đổi sang in hoa khi không trùng;
-- ràng buộc thêm NOT VALID (chặn dòng mới) và chỉ VALIDATE khi mọi dòng cũ đã đạt.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['room_types', 'rate_plans', 'special_services'] LOOP
    EXECUTE format('UPDATE %I x SET code = upper(code) WHERE code <> upper(code) AND NOT EXISTS (SELECT 1 FROM %I y WHERE y.property_id = x.property_id AND y.code = upper(x.code))', t, t);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (code = upper(code)) NOT VALID', t, t || '_code_upper_chk');
    BEGIN
      EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', t, t || '_code_upper_chk');
    EXCEPTION WHEN check_violation THEN
      RAISE NOTICE '% còn mã viết thường trùng với mã in hoa: giữ ràng buộc NOT VALID', t;
    END;
  END LOOP;
END $$;

-- Phase 35: dữ liệu lịch sử (đặt phòng, thanh toán, sự kiện, phiếu kho, người ở) không còn bị xoá trắng tham chiếu khi xoá danh mục: SET NULL → RESTRICT
-- DropForeignKey
ALTER TABLE "events" DROP CONSTRAINT "events_agent_id_fkey";

-- DropForeignKey
ALTER TABLE "payments" DROP CONSTRAINT "payments_agent_id_fkey";

-- DropForeignKey
ALTER TABLE "reservations" DROP CONSTRAINT "reservations_agent_id_fkey";

-- DropForeignKey
ALTER TABLE "reservations" DROP CONSTRAINT "reservations_contract_id_fkey";

-- DropForeignKey
ALTER TABLE "reservations" DROP CONSTRAINT "reservations_rate_plan_id_fkey";

-- DropForeignKey
ALTER TABLE "stay_occupants" DROP CONSTRAINT "stay_occupants_room_id_fkey";

-- DropForeignKey
ALTER TABLE "stock_docs" DROP CONSTRAINT "stock_docs_supplier_id_fkey";

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sales_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_rate_plan_id_fkey" FOREIGN KEY ("rate_plan_id") REFERENCES "rate_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_occupants" ADD CONSTRAINT "stay_occupants_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_docs" ADD CONSTRAINT "stock_docs_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

