-- CreateEnum
CREATE TYPE "AgentKind" AS ENUM ('TA', 'TO', 'OTA', 'CORPORATE');

-- CreateEnum
CREATE TYPE "ContractRateType" AS ENUM ('NET', 'COMMISSION');

-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('ACCRUED', 'PAID', 'VOID');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'SALES';

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "agent_id" UUID,
ADD COLUMN     "agent_ref" TEXT,
ADD COLUMN     "contract_id" UUID;

-- CreateTable
CREATE TABLE "sales_agents" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "AgentKind" NOT NULL,
    "tax_code" TEXT,
    "contact_name" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "payment_term_days" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_agents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_contracts" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "agent_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "rate_type" "ContractRateType" NOT NULL,
    "commission_bp" INTEGER NOT NULL DEFAULT 0,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE NOT NULL,
    "cutoff_days" INTEGER NOT NULL DEFAULT 7,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "sales_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_rates" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "room_type_id" UUID NOT NULL,
    "rate" BIGINT NOT NULL,

    CONSTRAINT "contract_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allotments" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "room_type_id" UUID NOT NULL,
    "night" DATE NOT NULL,
    "rooms" INTEGER NOT NULL,

    CONSTRAINT "allotments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commissions" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "base" BIGINT NOT NULL,
    "bp" INTEGER NOT NULL,
    "amount" BIGINT NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'ACCRUED',
    "accrued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMP(3),
    "paid_ref" TEXT,
    "paid_by" TEXT,

    CONSTRAINT "commissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_agents_code_key" ON "sales_agents"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sales_contracts_code_key" ON "sales_contracts"("code");

-- CreateIndex
CREATE INDEX "sales_contracts_property_id_idx" ON "sales_contracts"("property_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_rates_contract_id_room_type_id_key" ON "contract_rates"("contract_id", "room_type_id");

-- CreateIndex
CREATE INDEX "allotments_room_type_id_night_idx" ON "allotments"("room_type_id", "night");

-- CreateIndex
CREATE UNIQUE INDEX "allotments_contract_id_room_type_id_night_key" ON "allotments"("contract_id", "room_type_id", "night");

-- CreateIndex
CREATE UNIQUE INDEX "commissions_reservation_id_key" ON "commissions"("reservation_id");

-- CreateIndex
CREATE INDEX "commissions_property_id_status_idx" ON "commissions"("property_id", "status");

-- CreateIndex
CREATE INDEX "reservations_contract_id_idx" ON "reservations"("contract_id");

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sales_contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_contracts" ADD CONSTRAINT "sales_contracts_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_rates" ADD CONSTRAINT "contract_rates_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sales_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_rates" ADD CONSTRAINT "contract_rates_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allotments" ADD CONSTRAINT "allotments_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "sales_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allotments" ADD CONSTRAINT "allotments_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "sales_contracts" ADD CONSTRAINT "sales_contracts_dates_chk" CHECK ("valid_from" <= "valid_to");
ALTER TABLE "sales_contracts" ADD CONSTRAINT "sales_contracts_commission_chk" CHECK ("commission_bp" BETWEEN 0 AND 5000 AND ("rate_type" = 'COMMISSION' OR "commission_bp" = 0));
ALTER TABLE "sales_contracts" ADD CONSTRAINT "sales_contracts_cutoff_chk" CHECK ("cutoff_days" BETWEEN 0 AND 90);
ALTER TABLE "sales_agents" ADD CONSTRAINT "sales_agents_term_chk" CHECK ("payment_term_days" BETWEEN 0 AND 365);
ALTER TABLE "contract_rates" ADD CONSTRAINT "contract_rates_rate_chk" CHECK ("rate" > 0);
ALTER TABLE "allotments" ADD CONSTRAINT "allotments_rooms_chk" CHECK ("rooms" BETWEEN 0 AND 500);
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_amount_chk" CHECK ("amount" >= 0 AND "bp" BETWEEN 0 AND 5000);
