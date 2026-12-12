-- Phase 125-128: spa xếp lịch 3 nguồn lực (kỹ năng kỹ thuật viên, phòng đôi / VIP, liệu trình đôi), xoay tua và tip;
-- dự báo suất ăn sáng 18:00 và rà giá vốn món theo tuần; điều khoản thuê mặt bằng (miễn tiền thuê, bậc tăng giá, % doanh thu) và trích trước theo tháng.
-- allow-blocking: spa_appointments, spa_services, spa_resources, property_leases trên máy chủ dưới 2.000 dòng (12/2026): thêm cột có mặc định hằng hoặc rỗng, thay ràng buộc chống trùng phòng trị liệu
SET lock_timeout = '3s';

-- AlterTable
ALTER TABLE "property_leases" ADD COLUMN     "deposit_refund_amount" BIGINT,
ADD COLUMN     "deposit_refunded_on" DATE,
ADD COLUMN     "rent_free_until" DATE,
ADD COLUMN     "revenue_share_bp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "revenue_share_threshold" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "step_schedule" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "spa_appointments" ADD COLUMN     "pair_id" UUID,
ADD COLUMN     "requested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tip_amount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "tip_method" TEXT,
ADD COLUMN     "tip_recorded_at" TIMESTAMP(3),
ADD COLUMN     "tip_recorded_by" TEXT;

-- AlterTable
ALTER TABLE "spa_resources" ADD COLUMN     "capacity" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "is_vip" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "spa_services" ADD COLUMN     "pax" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "vip_only" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "spa_therapist_skills" (
    "therapist_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_therapist_skills_pkey" PRIMARY KEY ("therapist_id","service_id")
);

-- CreateTable
CREATE TABLE "breakfast_forecasts" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "service_date" DATE NOT NULL,
    "rooms" INTEGER NOT NULL,
    "adults" INTEGER NOT NULL,
    "children" INTEGER NOT NULL,
    "in_house" JSONB NOT NULL,
    "arrivals" JSONB NOT NULL,
    "by_meal_plan" JSONB NOT NULL,
    "by_nationality" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "generated_by" TEXT NOT NULL,
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "breakfast_forecasts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "food_cost_reviews" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "week_from" DATE NOT NULL,
    "week_to" DATE NOT NULL,
    "theo_amount" BIGINT NOT NULL,
    "act_amount" BIGINT NOT NULL,
    "variance_amount" BIGINT NOT NULL,
    "variance_pct" DECIMAL(9,2),
    "threshold_pct" DECIMAL(5,2) NOT NULL,
    "flagged" BOOLEAN NOT NULL,
    "top_items" JSONB NOT NULL,
    "no_recipe_items" INTEGER NOT NULL DEFAULT 0,
    "explanation" TEXT,
    "explained_by" TEXT,
    "explained_at" TIMESTAMP(3),
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "food_cost_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lease_accruals" (
    "id" UUID NOT NULL,
    "lease_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "base_rent" BIGINT NOT NULL,
    "rent_free_days" INTEGER NOT NULL,
    "revenue_basis" BIGINT NOT NULL,
    "revenue_share" BIGINT NOT NULL,
    "total" BIGINT NOT NULL,
    "detail" JSONB NOT NULL,
    "gl_entry_id" UUID,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lease_accruals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "spa_therapist_skills_service_id_idx" ON "spa_therapist_skills"("service_id");

-- CreateIndex
CREATE UNIQUE INDEX "breakfast_forecasts_property_id_service_date_key" ON "breakfast_forecasts"("property_id", "service_date");

-- CreateIndex
CREATE INDEX "food_cost_reviews_flagged_explained_at_idx" ON "food_cost_reviews"("flagged", "explained_at");

-- CreateIndex
CREATE UNIQUE INDEX "food_cost_reviews_property_id_week_from_key" ON "food_cost_reviews"("property_id", "week_from");

-- CreateIndex
CREATE UNIQUE INDEX "lease_accruals_gl_entry_id_key" ON "lease_accruals"("gl_entry_id");

-- CreateIndex
CREATE INDEX "lease_accruals_property_id_month_idx" ON "lease_accruals"("property_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "lease_accruals_lease_id_month_key" ON "lease_accruals"("lease_id", "month");

-- CreateIndex
CREATE INDEX "spa_appointments_pair_id_idx" ON "spa_appointments"("pair_id");

-- AddForeignKey
ALTER TABLE "spa_therapist_skills" ADD CONSTRAINT "spa_therapist_skills_therapist_id_fkey" FOREIGN KEY ("therapist_id") REFERENCES "spa_therapists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spa_therapist_skills" ADD CONSTRAINT "spa_therapist_skills_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "spa_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_accruals" ADD CONSTRAINT "lease_accruals_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "property_leases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ràng buộc dữ liệu
ALTER TABLE "spa_services" ADD CONSTRAINT "spa_service_pax_ok" CHECK ("pax" IN (1, 2));
ALTER TABLE "spa_resources" ADD CONSTRAINT "spa_resource_capacity_ok" CHECK ("capacity" BETWEEN 1 AND 4);
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appt_tip_ok" CHECK ("tip_amount" >= 0 AND ("tip_amount" = 0 OR "tip_method" IN ('CASH', 'CARD', 'TRANSFER')));
ALTER TABLE "property_leases" ADD CONSTRAINT "property_lease_share_ok" CHECK ("revenue_share_bp" BETWEEN 0 AND 5000 AND "revenue_share_threshold" >= 0 AND jsonb_typeof("step_schedule") = 'array');
ALTER TABLE "lease_accruals" ADD CONSTRAINT "lease_accrual_month_ok" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND "total" = "base_rent" + "revenue_share" AND "base_rent" >= 0 AND "revenue_share" >= 0);
ALTER TABLE "breakfast_forecasts" ADD CONSTRAINT "breakfast_forecast_ok" CHECK ("rooms" >= 0 AND "adults" >= 0 AND "children" >= 0);

-- Phòng trị liệu tên "Phòng đôi …" (dữ liệu mẫu Le Harmony) có 2 giường
UPDATE "spa_resources" SET "capacity" = 2 WHERE "name" ILIKE 'Phòng đôi%';

-- Phòng đôi: hai lịch của cùng một liệu trình đôi (cùng pair_id) được dùng chung một phòng trị liệu cùng giờ;
-- mọi lịch khác vẫn không được chồng giờ trên cùng phòng (kể cả thời gian dọn).
ALTER TABLE "spa_appointments" DROP CONSTRAINT "spa_appt_no_overlap_resource";
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appt_no_overlap_resource"
  EXCLUDE USING gist ("resource_id" WITH =, tstzrange("starts_at", "blocked_until", '[)') WITH &&, (coalesce("pair_id", "id")) WITH <>)
  WHERE ("status" NOT IN ('CANCELLED', 'NO_SHOW'));

-- Kỹ thuật viên đã khai báo kỹ năng chỉ nhận dịch vụ trong danh sách (chốt chặn cuối, ngoài kiểm tra ở ứng dụng)
CREATE FUNCTION spa_appt_skill_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM spa_therapist_skills WHERE therapist_id = NEW.therapist_id)
     AND NOT EXISTS (SELECT 1 FROM spa_therapist_skills WHERE therapist_id = NEW.therapist_id AND service_id = NEW.service_id) THEN
    RAISE EXCEPTION 'SPA_THERAPIST_UNQUALIFIED: kỹ thuật viên chưa được giao dịch vụ này' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER spa_appt_skill_guard BEFORE INSERT OR UPDATE OF therapist_id, service_id ON "spa_appointments" FOR EACH ROW EXECUTE FUNCTION spa_appt_skill_guard();

-- Tiền thuê đã trích: không sửa, không xoá (sai thì đảo bút toán và trích lại tháng sau theo quy trình kế toán)
CREATE FUNCTION lease_accruals_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'LEASE_ACCRUAL_IMMUTABLE: tiền thuê đã trích không sửa, không xoá' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER lease_accruals_guard BEFORE UPDATE OR DELETE ON "lease_accruals" FOR EACH ROW EXECUTE FUNCTION lease_accruals_guard();

-- Rà giá vốn tuần: không xoá; chỉ được ghi giải trình một lần, các số không đổi
CREATE FUNCTION food_cost_reviews_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'FOOD_COST_REVIEW_IMMUTABLE: kết quả rà giá vốn không xoá' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.explanation IS NOT NULL OR NEW.explanation IS NULL
     OR (NEW.property_id, NEW.week_from, NEW.week_to, NEW.theo_amount, NEW.act_amount, NEW.variance_amount, NEW.variance_pct, NEW.threshold_pct, NEW.flagged, NEW.top_items, NEW.no_recipe_items, NEW.created_by, NEW.created_at)
        IS DISTINCT FROM (OLD.property_id, OLD.week_from, OLD.week_to, OLD.theo_amount, OLD.act_amount, OLD.variance_amount, OLD.variance_pct, OLD.threshold_pct, OLD.flagged, OLD.top_items, OLD.no_recipe_items, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'FOOD_COST_REVIEW_IMMUTABLE: chỉ ghi giải trình một lần, không sửa số' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER food_cost_reviews_guard BEFORE UPDATE OR DELETE ON "food_cost_reviews" FOR EACH ROW EXECUTE FUNCTION food_cost_reviews_guard();
