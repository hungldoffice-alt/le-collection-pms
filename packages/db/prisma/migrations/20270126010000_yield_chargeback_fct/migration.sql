-- Phase 57–59: giá theo công suất, phí cà thẻ, thuế nhà thầu nước ngoài
-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "card_scheme" TEXT,
ADD COLUMN     "mdr_fee_estimate" BIGINT;

-- AlterTable
ALTER TABLE "sales_agents" ADD COLUMN     "fct_cit_bp" INTEGER NOT NULL DEFAULT 500,
ADD COLUMN     "fct_gross_up" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "fct_vat_bp" INTEGER NOT NULL DEFAULT 500,
ADD COLUMN     "is_foreign" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "yield_rules" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_type_id" UUID,
    "name" TEXT NOT NULL,
    "min_occ_pct" INTEGER NOT NULL,
    "max_occ_pct" INTEGER NOT NULL DEFAULT 101,
    "adjust_bp" INTEGER NOT NULL,
    "within_days" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "yield_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_locks" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_type_id" UUID,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rate_locks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "card_settlements" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "gross" BIGINT NOT NULL,
    "mdr_fee" BIGINT NOT NULL,
    "net_settled" BIGINT NOT NULL,
    "settled_on" DATE NOT NULL,
    "bank_ref" TEXT,
    "gl_entry_id" UUID,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "card_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fct_entries" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "agent_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "posting_date" DATE NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_ref" TEXT NOT NULL,
    "invoice_no" TEXT,
    "commission" BIGINT NOT NULL,
    "gross_up" BOOLEAN NOT NULL,
    "vat_bp" INTEGER NOT NULL,
    "cit_bp" INTEGER NOT NULL,
    "cit_base" BIGINT NOT NULL,
    "cit" BIGINT NOT NULL,
    "vat_base" BIGINT NOT NULL,
    "vat" BIGINT NOT NULL,
    "gl_entry_id" UUID,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fct_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "yield_rules_property_id_is_active_idx" ON "yield_rules"("property_id", "is_active");

-- CreateIndex
CREATE INDEX "rate_locks_property_id_from_date_idx" ON "rate_locks"("property_id", "from_date");

-- CreateIndex
CREATE UNIQUE INDEX "card_settlements_payment_id_key" ON "card_settlements"("payment_id");

-- CreateIndex
CREATE INDEX "card_settlements_property_id_settled_on_idx" ON "card_settlements"("property_id", "settled_on");

-- CreateIndex
CREATE UNIQUE INDEX "fct_entries_source_ref_key" ON "fct_entries"("source_ref");

-- CreateIndex
CREATE INDEX "fct_entries_period_property_id_idx" ON "fct_entries"("period", "property_id");

-- AddForeignKey
ALTER TABLE "yield_rules" ADD CONSTRAINT "yield_rules_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rate_locks" ADD CONSTRAINT "rate_locks_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "card_settlements" ADD CONSTRAINT "card_settlements_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fct_entries" ADD CONSTRAINT "fct_entries_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Phase 57: quy tắc giá hợp lệ
ALTER TABLE "yield_rules" ADD CONSTRAINT "yield_rules_chk" CHECK (min_occ_pct BETWEEN 0 AND 100 AND max_occ_pct BETWEEN 1 AND 101 AND min_occ_pct < max_occ_pct AND adjust_bp BETWEEN -5000 AND 10000 AND adjust_bp <> 0 AND (within_days IS NULL OR within_days BETWEEN 0 AND 60));
ALTER TABLE "rate_locks" ADD CONSTRAINT "rate_locks_dates_chk" CHECK (to_date >= from_date AND to_date - from_date <= 366);

-- Phase 58: phí cà thẻ, số thực nhận
ALTER TABLE "payments" ADD CONSTRAINT "payments_mdr_estimate_chk" CHECK (mdr_fee_estimate IS NULL OR (method = 'CARD' AND mdr_fee_estimate >= 0));
ALTER TABLE "card_settlements" ADD CONSTRAINT "card_settlements_amount_chk" CHECK (gross > 0 AND mdr_fee >= 0 AND net_settled >= 0 AND mdr_fee + net_settled = gross);

-- Phase 59: thuế nhà thầu
ALTER TABLE "sales_agents" ADD CONSTRAINT "sales_agents_fct_chk" CHECK (fct_vat_bp BETWEEN 0 AND 1000 AND fct_cit_bp BETWEEN 0 AND 1000);
ALTER TABLE "fct_entries" ADD CONSTRAINT "fct_entries_amount_chk" CHECK (commission > 0 AND cit >= 0 AND vat >= 0 AND cit_base >= commission AND vat_base >= cit_base AND source_type IN ('COMMISSION', 'INVOICE') AND period ~ '^[0-9]{4}-[0-9]{2}$');
