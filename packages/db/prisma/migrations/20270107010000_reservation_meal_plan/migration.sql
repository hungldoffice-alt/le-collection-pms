-- Ăn sáng ghi rõ trên từng đặt phòng (trước đây chỉ suy ra từ mã giá)
ALTER TABLE "reservations" ADD COLUMN "meal_plan" "MealPlan" NOT NULL DEFAULT 'RO';
UPDATE "reservations" r SET "meal_plan" = p."meal_plan" FROM "rate_plans" p WHERE r."rate_plan_id" = p."id";
