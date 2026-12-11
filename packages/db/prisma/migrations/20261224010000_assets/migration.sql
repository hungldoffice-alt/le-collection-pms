-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('FIXED_TANGIBLE', 'FIXED_INTANGIBLE', 'TOOL', 'PREPAID');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('ACTIVE', 'FULLY_DEPRECIATED', 'DISPOSED');

-- CreateEnum
CREATE TYPE "AllocationBasis" AS ENUM ('FIXED', 'ROOMS', 'REVENUE');

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "AssetKind" NOT NULL,
    "property_id" TEXT NOT NULL,
    "usali_dept" TEXT,
    "location" TEXT,
    "asset_account" TEXT NOT NULL,
    "accum_account" TEXT,
    "expense_account" TEXT NOT NULL,
    "cost" BIGINT NOT NULL,
    "opening_accum" BIGINT NOT NULL DEFAULT 0,
    "months" INTEGER NOT NULL,
    "start_month" TEXT NOT NULL,
    "acquired_on" DATE NOT NULL,
    "source" TEXT NOT NULL,
    "supplier_id" UUID,
    "status" "AssetStatus" NOT NULL DEFAULT 'ACTIVE',
    "acquire_entry_id" UUID,
    "disposed_on" DATE,
    "dispose_entry_id" UUID,
    "note" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_depreciations" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "gl_entry_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_depreciations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_templates" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "voucher_type" "VoucherType" NOT NULL DEFAULT 'TH',
    "property_id" TEXT,
    "description" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation_rules" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "basis" "AllocationBasis" NOT NULL,
    "shares" JSONB,
    "targets" TEXT[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "allocation_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "assets_code_key" ON "assets"("code");

-- CreateIndex
CREATE INDEX "assets_property_id_status_idx" ON "assets"("property_id", "status");

-- CreateIndex
CREATE INDEX "asset_depreciations_gl_entry_id_idx" ON "asset_depreciations"("gl_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "asset_depreciations_asset_id_period_key" ON "asset_depreciations"("asset_id", "period");

-- CreateIndex
CREATE UNIQUE INDEX "journal_templates_code_key" ON "journal_templates"("code");

-- CreateIndex
CREATE UNIQUE INDEX "allocation_rules_code_key" ON "allocation_rules"("code");

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_depreciations" ADD CONSTRAINT "asset_depreciations_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Guardrails
ALTER TABLE "assets" ADD CONSTRAINT "assets_cost_positive" CHECK ("cost" > 0);
ALTER TABLE "assets" ADD CONSTRAINT "assets_months_positive" CHECK ("months" > 0);
ALTER TABLE "assets" ADD CONSTRAINT "assets_opening_accum_range" CHECK ("opening_accum" >= 0 AND "opening_accum" <= "cost");
ALTER TABLE "assets" ADD CONSTRAINT "assets_start_month_format" CHECK ("start_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "assets" ADD CONSTRAINT "assets_source_valid" CHECK ("source" IN ('OPENING','CASH','BANK','PAYABLE','STOCK'));
ALTER TABLE "asset_depreciations" ADD CONSTRAINT "asset_depreciations_amount_positive" CHECK ("amount" > 0);
