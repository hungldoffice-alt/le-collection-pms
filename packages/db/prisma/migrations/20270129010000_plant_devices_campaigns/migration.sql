-- CreateEnum
CREATE TYPE "ProductionPlant" AS ENUM ('LAUNDRY', 'WATER');

-- CreateEnum
CREATE TYPE "ContainerMoveKind" AS ENUM ('DELIVER', 'RETURN', 'LOSS');

-- AlterTable
ALTER TABLE "clock_policies" ADD COLUMN     "allowed_bssids" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "max_accuracy_m" INTEGER,
ADD COLUMN     "require_checkpoint" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "referral_code" TEXT,
ADD COLUMN     "utm_campaign" TEXT,
ADD COLUMN     "utm_medium" TEXT,
ADD COLUMN     "utm_source" TEXT;

-- CreateTable
CREATE TABLE "production_batches" (
    "id" UUID NOT NULL,
    "batch_no" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "plant" "ProductionPlant" NOT NULL,
    "product" TEXT NOT NULL,
    "run_date" DATE NOT NULL,
    "unit" TEXT NOT NULL,
    "inputs" JSONB NOT NULL DEFAULT '[]',
    "output_qty" DECIMAL(14,3) NOT NULL,
    "scrap_qty" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "yield_bp" INTEGER NOT NULL,
    "target_yield_bp" INTEGER NOT NULL,
    "below_target" BOOLEAN NOT NULL,
    "stock_doc_id" UUID,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "production_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "container_accounts" (
    "id" UUID NOT NULL,
    "plant_property_id" TEXT NOT NULL,
    "container_type" TEXT NOT NULL DEFAULT '20L',
    "counterparty_key" TEXT NOT NULL,
    "counterparty_property_id" TEXT,
    "customer_name" TEXT,
    "deposit_per_unit" BIGINT NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "container_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "container_moves" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "move_date" DATE NOT NULL,
    "kind" "ContainerMoveKind" NOT NULL,
    "qty" INTEGER NOT NULL,
    "deposit_amount" BIGINT NOT NULL DEFAULT 0,
    "ref" TEXT,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "container_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" TEXT,
    "user_agent" TEXT,
    "last_ip" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_active_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,
    "revoke_reason" TEXT,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_campaigns" (
    "id" UUID NOT NULL,
    "property_id" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channel" TEXT,
    "start_date" DATE,
    "end_date" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_spends" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "spend_date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_spends_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "production_batches_batch_no_key" ON "production_batches"("batch_no");

-- CreateIndex
CREATE INDEX "production_batches_property_id_plant_run_date_idx" ON "production_batches"("property_id", "plant", "run_date");

-- CreateIndex
CREATE UNIQUE INDEX "container_accounts_plant_property_id_container_type_counter_key" ON "container_accounts"("plant_property_id", "container_type", "counterparty_key");

-- CreateIndex
CREATE INDEX "container_moves_account_id_move_date_idx" ON "container_moves"("account_id", "move_date");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_revoked_at_idx" ON "user_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_campaigns_code_key" ON "marketing_campaigns"("code");

-- CreateIndex
CREATE INDEX "campaign_spends_campaign_id_spend_date_idx" ON "campaign_spends"("campaign_id", "spend_date");

-- CreateIndex
CREATE INDEX "audit_exceptions_night_audit_id_idx" ON "audit_exceptions"("night_audit_id");

-- CreateIndex
CREATE INDEX "commissions_agent_id_idx" ON "commissions"("agent_id");

-- CreateIndex
CREATE INDEX "event_tasks_session_id_idx" ON "event_tasks"("session_id");

-- CreateIndex
CREATE INDEX "fnb_checks_reservation_id_idx" ON "fnb_checks"("reservation_id");

-- CreateIndex
CREATE INDEX "force_majeure_actions_event_id_idx" ON "force_majeure_actions"("event_id");

-- CreateIndex
CREATE INDEX "guest_requests_room_id_idx" ON "guest_requests"("room_id");

-- CreateIndex
CREATE INDEX "payments_folio_id_idx" ON "payments"("folio_id");

-- CreateIndex
CREATE INDEX "payments_agent_id_idx" ON "payments"("agent_id");

-- CreateIndex
CREATE INDEX "purchase_invoices_purchase_order_id_idx" ON "purchase_invoices"("purchase_order_id");

-- CreateIndex
CREATE INDEX "purchase_order_lines_order_id_idx" ON "purchase_order_lines"("order_id");

-- CreateIndex
CREATE INDEX "purchase_request_lines_request_id_idx" ON "purchase_request_lines"("request_id");

-- CreateIndex
CREATE INDEX "reservation_rooms_room_id_idx" ON "reservation_rooms"("room_id");

-- CreateIndex
CREATE INDEX "reservation_services_reservation_id_idx" ON "reservation_services"("reservation_id");

-- CreateIndex
CREATE INDEX "reservations_guest_id_idx" ON "reservations"("guest_id");

-- CreateIndex
CREATE INDEX "reservations_agent_id_idx" ON "reservations"("agent_id");

-- CreateIndex
CREATE INDEX "reservations_rate_plan_id_idx" ON "reservations"("rate_plan_id");

-- CreateIndex
CREATE INDEX "rooms_room_type_id_idx" ON "rooms"("room_type_id");

-- CreateIndex
CREATE INDEX "roster_entries_shift_id_idx" ON "roster_entries"("shift_id");

-- CreateIndex
CREATE INDEX "sc_entries_employee_id_idx" ON "sc_entries"("employee_id");

-- CreateIndex
CREATE INDEX "stay_occupants_room_id_idx" ON "stay_occupants"("room_id");

-- CreateIndex
CREATE INDEX "stock_balances_item_id_idx" ON "stock_balances"("item_id");

-- CreateIndex
CREATE INDEX "stock_doc_lines_doc_id_idx" ON "stock_doc_lines"("doc_id");

-- CreateIndex
CREATE INDEX "stock_doc_lines_item_id_idx" ON "stock_doc_lines"("item_id");

-- CreateIndex
CREATE INDEX "stock_lot_moves_lot_id_idx" ON "stock_lot_moves"("lot_id");

-- CreateIndex
CREATE INDEX "stock_lots_item_id_idx" ON "stock_lots"("item_id");

-- CreateIndex
CREATE INDEX "stock_moves_doc_id_idx" ON "stock_moves"("doc_id");

-- CreateIndex
CREATE INDEX "stock_moves_item_id_idx" ON "stock_moves"("item_id");

-- AddForeignKey
ALTER TABLE "container_moves" ADD CONSTRAINT "container_moves_account_fk" FOREIGN KEY ("account_id") REFERENCES "container_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_spends" ADD CONSTRAINT "campaign_spends_campaign_fk" FOREIGN KEY ("campaign_id") REFERENCES "marketing_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Phase 69-71: ràng buộc dữ liệu
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_chk" CHECK (
  "output_qty" >= 0 AND "scrap_qty" >= 0 AND ("output_qty" + "scrap_qty") > 0
  AND "yield_bp" BETWEEN 0 AND 10000 AND "target_yield_bp" BETWEEN 0 AND 10000 AND length(btrim("product")) > 0);
ALTER TABLE "container_accounts" ADD CONSTRAINT "container_accounts_chk" CHECK (
  "deposit_per_unit" >= 0 AND (("counterparty_property_id" IS NOT NULL) <> ("customer_name" IS NOT NULL)));
ALTER TABLE "container_moves" ADD CONSTRAINT "container_moves_chk" CHECK ("qty" > 0 AND "deposit_amount" >= 0);
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_chk" CHECK ("revoked_at" IS NULL OR "revoked_by" IS NOT NULL);
ALTER TABLE "marketing_campaigns" ADD CONSTRAINT "marketing_campaigns_chk" CHECK ("code" = lower("code") AND "code" ~ '^[a-z0-9_.-]{2,60}$' AND ("end_date" IS NULL OR "start_date" IS NULL OR "end_date" >= "start_date"));
ALTER TABLE "campaign_spends" ADD CONSTRAINT "campaign_spends_chk" CHECK ("amount" > 0);
ALTER TABLE "clock_policies" ADD CONSTRAINT "clock_policies_accuracy_chk" CHECK ("max_accuracy_m" IS NULL OR "max_accuracy_m" BETWEEN 5 AND 5000);
CREATE INDEX "reservations_utm_campaign_idx" ON "reservations" ("property_id", "utm_campaign") WHERE "utm_campaign" IS NOT NULL;
