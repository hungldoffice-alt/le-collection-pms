-- Phase 79: không chờ khoá bảng quá 3 giây khi cập nhật (bảng mới nên không ảnh hưởng)
SET lock_timeout = '3s';

-- CreateTable
CREATE TABLE "brand_fee_rules" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "royalty_bp" INTEGER NOT NULL DEFAULT 0,
    "marketing_bp" INTEGER NOT NULL DEFAULT 0,
    "marketing_per_key" BIGINT NOT NULL DEFAULT 0,
    "tech_per_key" BIGINT NOT NULL DEFAULT 0,
    "mgmt_bp" INTEGER NOT NULL DEFAULT 0,
    "effective_from" DATE NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "brand_fee_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_fee_statements" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "keys" INTEGER NOT NULL,
    "room_revenue" BIGINT NOT NULL,
    "net_revenue" BIGINT NOT NULL,
    "royalty" BIGINT NOT NULL,
    "marketing" BIGINT NOT NULL,
    "tech" BIGINT NOT NULL,
    "mgmt" BIGINT NOT NULL,
    "total" BIGINT NOT NULL,
    "rule" JSONB NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_fee_statements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "brand_fee_rules_property_id_key" ON "brand_fee_rules"("property_id");

-- CreateIndex
CREATE INDEX "brand_fee_statements_month_idx" ON "brand_fee_statements"("month");

-- CreateIndex
CREATE UNIQUE INDEX "brand_fee_statements_property_id_month_key" ON "brand_fee_statements"("property_id", "month");


-- Phase 78: ràng buộc
ALTER TABLE "brand_fee_rules" ADD CONSTRAINT "brand_fee_rules_chk" CHECK ("royalty_bp" BETWEEN 0 AND 2000 AND "marketing_bp" BETWEEN 0 AND 2000 AND "mgmt_bp" BETWEEN 0 AND 2000 AND "marketing_per_key" >= 0 AND "tech_per_key" >= 0);
ALTER TABLE "brand_fee_statements" ADD CONSTRAINT "brand_fee_statements_chk" CHECK ("month" ~ '^\d{4}-(0[1-9]|1[0-2])$' AND "keys" >= 0 AND "royalty" >= 0 AND "marketing" >= 0 AND "tech" >= 0 AND "mgmt" >= 0 AND "total" = "royalty" + "marketing" + "tech" + "mgmt");
-- bảng kê đã lập không sửa, không xoá
CREATE OR REPLACE FUNCTION brand_fee_statements_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'BRAND_FEE_STATEMENT_IMMUTABLE: bảng kê phí đã lập theo kỳ khoá sổ, không sửa / xoá';
END $$;
CREATE TRIGGER brand_fee_statements_immutable BEFORE UPDATE OR DELETE ON "brand_fee_statements" FOR EACH ROW EXECUTE FUNCTION brand_fee_statements_guard();
