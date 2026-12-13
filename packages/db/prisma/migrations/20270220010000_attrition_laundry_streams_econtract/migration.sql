-- Phase 153–156: hụt phòng / ăn uống của đoàn, xưởng giặt 3 luồng + khiếu nại, hợp đồng điện tử ký số, (vốn lưu động chỉ đọc sổ cái)
-- AlterEnum


ALTER TYPE "MediaCategory" ADD VALUE 'LAUNDRY';
ALTER TYPE "MediaCategory" ADD VALUE 'CONTRACT';

-- AlterTable
ALTER TABLE "production_batches" ADD COLUMN     "laundry_stream" TEXT;

-- AlterTable
ALTER TABLE "sales_contracts" ADD COLUMN     "econtract_required_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "event_attrition_terms" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "contracted_room_nights" INTEGER NOT NULL,
    "allowable_bp" INTEGER NOT NULL,
    "min_catering" BIGINT NOT NULL DEFAULT 0,
    "catering_allowable_bp" INTEGER NOT NULL DEFAULT 0,
    "penalty_rate" BIGINT NOT NULL,
    "milestone_days" INTEGER[],
    "contract_ref" TEXT,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "event_attrition_terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_attrition_reviews" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "milestone" TEXT NOT NULL,
    "review_date" DATE NOT NULL,
    "contracted_room_nights" INTEGER NOT NULL,
    "guaranteed_room_nights" INTEGER NOT NULL,
    "picked_room_nights" INTEGER NOT NULL,
    "shortfall_room_nights" INTEGER NOT NULL,
    "penalty_rate" BIGINT NOT NULL,
    "room_penalty_total" BIGINT NOT NULL,
    "room_charged" BIGINT NOT NULL,
    "catering_guaranteed" BIGINT NOT NULL,
    "catering_actual" BIGINT NOT NULL,
    "catering_shortfall" BIGINT NOT NULL,
    "catering_charged" BIGINT NOT NULL,
    "room_line_id" UUID,
    "catering_line_id" UUID,
    "outstanding_rooms" INTEGER NOT NULL,
    "releases_block" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "actor" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_attrition_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "laundry_clients" (
    "id" UUID NOT NULL,
    "plant_property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tax_code" TEXT,
    "contact_name" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "claim_days" INTEGER NOT NULL DEFAULT 7,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "laundry_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "laundry_orders" (
    "id" UUID NOT NULL,
    "order_no" TEXT NOT NULL,
    "plant_property_id" TEXT NOT NULL,
    "stream" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_by" TEXT NOT NULL,
    "express" BOOLEAN NOT NULL DEFAULT false,
    "due_at" TIMESTAMP(3),
    "sla_breached_at" TIMESTAMP(3),
    "batch_id" UUID,
    "ready_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "delivered_by" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by" TEXT,
    "cancel_reason" TEXT,
    "note" TEXT,
    "source_property_id" TEXT,
    "reservation_id" UUID,
    "room_number" TEXT,
    "guest_name" TEXT,
    "linen_manifest_id" UUID,
    "client_id" UUID,
    "signoff_name" TEXT,
    "signoff_at" TIMESTAMP(3),
    "signoff_media_id" UUID,
    "signoff_sha256" TEXT,
    "manifest_sha256" TEXT,

    CONSTRAINT "laundry_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "laundry_order_items" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "tag" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "service" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit_price" BIGINT NOT NULL DEFAULT 0,
    "condition_code" TEXT,
    "condition_note" TEXT,
    "photo_media_id" UUID,
    "photo_sha256" TEXT,
    "delivered_qty" INTEGER,
    "damaged_qty" INTEGER,
    "folio_line_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "laundry_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "laundry_claims" (
    "id" UUID NOT NULL,
    "claim_no" TEXT NOT NULL,
    "order_id" UUID NOT NULL,
    "item_id" UUID,
    "kind" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "description" TEXT NOT NULL,
    "amount_claimed" BIGINT NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "opened_by" TEXT NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" TEXT,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "amount_accepted" BIGINT,
    "settled_by" TEXT,
    "settled_at" TIMESTAMP(3),
    "settlement_ref" TEXT,

    CONSTRAINT "laundry_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "e_contracts" (
    "id" UUID NOT NULL,
    "contract_no" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "agent_id" UUID,
    "supplier_id" UUID,
    "sales_contract_id" UUID,
    "title" TEXT NOT NULL,
    "credit_limit" BIGINT,
    "payment_term_days" INTEGER,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'DRAFT',
    "ca_provider" TEXT,
    "counterparty_signer_name" TEXT,
    "internal_signer_name" TEXT,
    "draft_media_id" UUID,
    "draft_sha256" TEXT,
    "sent_at" TIMESTAMP(3),
    "sent_by" TEXT,
    "counterparty_media_id" UUID,
    "counterparty_sha256" TEXT,
    "counterparty_signatures" INTEGER,
    "counterparty_signed_at" TIMESTAMP(3),
    "counterparty_uploaded_at" TIMESTAMP(3),
    "counterparty_uploaded_by" TEXT,
    "internal_media_id" UUID,
    "internal_sha256" TEXT,
    "internal_signatures" INTEGER,
    "internal_signed_at" TIMESTAMP(3),
    "internal_uploaded_at" TIMESTAMP(3),
    "internal_uploaded_by" TEXT,
    "fully_signed_at" TIMESTAMP(3),
    "credit_applied_at" TIMESTAMP(3),
    "expired_at" TIMESTAMP(3),
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "void_reason" TEXT,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "e_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "event_attrition_terms_event_id_key" ON "event_attrition_terms"("event_id");

-- CreateIndex
CREATE INDEX "event_attrition_reviews_property_id_review_date_idx" ON "event_attrition_reviews"("property_id", "review_date");

-- CreateIndex
CREATE UNIQUE INDEX "event_attrition_reviews_event_id_milestone_key" ON "event_attrition_reviews"("event_id", "milestone");

-- CreateIndex
CREATE UNIQUE INDEX "laundry_clients_plant_property_id_code_key" ON "laundry_clients"("plant_property_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "laundry_orders_order_no_key" ON "laundry_orders"("order_no");

-- CreateIndex
CREATE UNIQUE INDEX "laundry_orders_linen_manifest_id_key" ON "laundry_orders"("linen_manifest_id");

-- CreateIndex
CREATE INDEX "laundry_orders_plant_property_id_stream_status_idx" ON "laundry_orders"("plant_property_id", "stream", "status");

-- CreateIndex
CREATE INDEX "laundry_orders_reservation_id_idx" ON "laundry_orders"("reservation_id");

-- CreateIndex
CREATE INDEX "laundry_orders_client_id_idx" ON "laundry_orders"("client_id");

-- CreateIndex
CREATE INDEX "laundry_orders_batch_id_idx" ON "laundry_orders"("batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "laundry_order_items_tag_key" ON "laundry_order_items"("tag");

-- CreateIndex
CREATE UNIQUE INDEX "laundry_order_items_folio_line_id_key" ON "laundry_order_items"("folio_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "laundry_order_items_order_id_seq_key" ON "laundry_order_items"("order_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "laundry_claims_claim_no_key" ON "laundry_claims"("claim_no");

-- CreateIndex
CREATE INDEX "laundry_claims_order_id_idx" ON "laundry_claims"("order_id");

-- CreateIndex
CREATE INDEX "laundry_claims_status_idx" ON "laundry_claims"("status");

-- CreateIndex
CREATE UNIQUE INDEX "e_contracts_contract_no_key" ON "e_contracts"("contract_no");

-- CreateIndex
CREATE INDEX "e_contracts_agent_id_state_idx" ON "e_contracts"("agent_id", "state");

-- CreateIndex
CREATE INDEX "e_contracts_sales_contract_id_idx" ON "e_contracts"("sales_contract_id");

-- CreateIndex
CREATE INDEX "e_contracts_state_effective_to_idx" ON "e_contracts"("state", "effective_to");

-- CreateIndex
CREATE INDEX "e_contracts_property_id_state_idx" ON "e_contracts"("property_id", "state");

-- AddForeignKey
ALTER TABLE "event_attrition_terms" ADD CONSTRAINT "event_attrition_terms_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_attrition_reviews" ADD CONSTRAINT "event_attrition_reviews_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "laundry_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "production_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "laundry_order_items" ADD CONSTRAINT "laundry_order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "laundry_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "laundry_claims" ADD CONSTRAINT "laundry_claims_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "laundry_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "laundry_claims" ADD CONSTRAINT "laundry_claims_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "laundry_order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_sales_contract_id_fkey" FOREIGN KEY ("sales_contract_id") REFERENCES "sales_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================ Phase 153: hụt phòng đoàn
ALTER TABLE "event_attrition_terms" ADD CONSTRAINT "event_attrition_terms_values_chk" CHECK ("contracted_room_nights" >= 0 AND "allowable_bp" BETWEEN 0 AND 10000 AND "catering_allowable_bp" BETWEEN 0 AND 10000 AND "min_catering" >= 0 AND "penalty_rate" >= 0);
ALTER TABLE "event_attrition_reviews" ADD CONSTRAINT "event_attrition_reviews_milestone_chk" CHECK ("milestone" ~ '^(T[0-9]{1,3}|CUTOFF)$');
ALTER TABLE "event_attrition_reviews" ADD CONSTRAINT "event_attrition_reviews_values_chk" CHECK ("contracted_room_nights" >= 0 AND "guaranteed_room_nights" >= 0 AND "picked_room_nights" >= 0 AND "shortfall_room_nights" >= 0 AND "room_penalty_total" >= 0 AND "room_charged" >= 0 AND "catering_guaranteed" >= 0 AND "catering_actual" >= 0 AND "catering_shortfall" >= 0 AND "catering_charged" >= 0 AND "outstanding_rooms" >= 0);
CREATE OR REPLACE FUNCTION event_attrition_terms_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ATTRITION_LOCKED: Không xoá điều khoản hụt phòng';
  END IF;
  IF EXISTS (SELECT 1 FROM "event_attrition_reviews" r WHERE r."event_id" = OLD."event_id") THEN
    RAISE EXCEPTION 'ATTRITION_LOCKED: Đã soát hụt phòng theo điều khoản này, không sửa được';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER event_attrition_terms_guard BEFORE UPDATE OR DELETE ON "event_attrition_terms" FOR EACH ROW EXECUTE FUNCTION event_attrition_terms_guard();
CREATE OR REPLACE FUNCTION event_attrition_reviews_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: Biên bản soát hụt phòng chỉ thêm, không sửa / xoá';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER event_attrition_reviews_append_only BEFORE UPDATE OR DELETE ON "event_attrition_reviews" FOR EACH ROW EXECUTE FUNCTION event_attrition_reviews_append_only();

-- ============================================================ Phase 154: xưởng giặt 3 luồng
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_laundry_stream_chk" CHECK ("laundry_stream" IS NULL OR "laundry_stream" IN ('CHAIN_INTERNAL_LINEN','GUEST_VALET_ITEMIZED','EXTERNAL_B2B_CLIENT'));
ALTER TABLE "laundry_clients" ADD CONSTRAINT "laundry_clients_claim_days_chk" CHECK ("claim_days" BETWEEN 1 AND 90);
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_stream_chk" CHECK ("stream" IN ('CHAIN_INTERNAL_LINEN','GUEST_VALET_ITEMIZED','EXTERNAL_B2B_CLIENT'));
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_status_chk" CHECK ("status" IN ('RECEIVED','PROCESSING','READY','DELIVERED','CANCELLED'));
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_valet_chk" CHECK ("stream" <> 'GUEST_VALET_ITEMIZED' OR ("reservation_id" IS NOT NULL AND "source_property_id" IS NOT NULL AND "due_at" IS NOT NULL));
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_b2b_chk" CHECK ("stream" <> 'EXTERNAL_B2B_CLIENT' OR "client_id" IS NOT NULL);
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_chain_chk" CHECK ("stream" <> 'CHAIN_INTERNAL_LINEN' OR "linen_manifest_id" IS NOT NULL);
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_signoff_chk" CHECK ("stream" <> 'EXTERNAL_B2B_CLIENT' OR "status" <> 'DELIVERED' OR ("signoff_name" IS NOT NULL AND length(trim("signoff_name")) >= 2 AND "signoff_media_id" IS NOT NULL AND "manifest_sha256" IS NOT NULL));
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_cancel_chk" CHECK ("status" <> 'CANCELLED' OR ("cancel_reason" IS NOT NULL AND "cancelled_by" IS NOT NULL));
ALTER TABLE "laundry_order_items" ADD CONSTRAINT "laundry_order_items_values_chk" CHECK ("quantity" > 0 AND "unit_price" >= 0 AND ("delivered_qty" IS NULL OR "delivered_qty" >= 0) AND ("damaged_qty" IS NULL OR "damaged_qty" >= 0));
ALTER TABLE "laundry_order_items" ADD CONSTRAINT "laundry_order_items_service_chk" CHECK ("service" IS NULL OR "service" IN ('WASH','DRY_CLEAN','PRESS'));
ALTER TABLE "laundry_order_items" ADD CONSTRAINT "laundry_order_items_condition_chk" CHECK ("condition_code" IS NULL OR "condition_code" IN ('GOOD','STAIN','DAMAGE','FADED','MISSING_PART'));
ALTER TABLE "laundry_claims" ADD CONSTRAINT "laundry_claims_kind_chk" CHECK ("kind" IN ('DAMAGE','LOSS','STAIN','LATE','OTHER'));
ALTER TABLE "laundry_claims" ADD CONSTRAINT "laundry_claims_status_chk" CHECK ("status" IN ('OPEN','ACCEPTED','REJECTED','SETTLED'));
ALTER TABLE "laundry_claims" ADD CONSTRAINT "laundry_claims_source_chk" CHECK ("source" IN ('MANUAL','AUTO'));
ALTER TABLE "laundry_claims" ADD CONSTRAINT "laundry_claims_values_chk" CHECK ("quantity" > 0 AND "amount_claimed" >= 0 AND ("amount_accepted" IS NULL OR "amount_accepted" >= 0));
ALTER TABLE "laundry_claims" ADD CONSTRAINT "laundry_claims_decided_chk" CHECK ("status" = 'OPEN' OR ("decided_by" IS NOT NULL AND "decided_at" IS NOT NULL AND "decision_note" IS NOT NULL));
ALTER TABLE "laundry_claims" ADD CONSTRAINT "laundry_claims_accepted_chk" CHECK ("status" NOT IN ('ACCEPTED','SETTLED') OR "amount_accepted" IS NOT NULL);
ALTER TABLE "laundry_claims" ADD CONSTRAINT "laundry_claims_settled_chk" CHECK ("status" <> 'SETTLED' OR ("settled_by" IS NOT NULL AND "settlement_ref" IS NOT NULL));
CREATE OR REPLACE FUNCTION laundry_orders_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LAUNDRY_LOCKED: Không xoá phiếu giặt (huỷ phiếu có lý do)';
  END IF;
  IF OLD."status" IN ('DELIVERED','CANCELLED') THEN
    RAISE EXCEPTION 'LAUNDRY_LOCKED: Phiếu giặt đã giao / đã huỷ, không sửa được';
  END IF;
  IF NEW."order_no" <> OLD."order_no" OR NEW."stream" <> OLD."stream" OR NEW."plant_property_id" <> OLD."plant_property_id" OR NEW."received_at" <> OLD."received_at" THEN
    RAISE EXCEPTION 'LAUNDRY_LOCKED: Không sửa số phiếu, luồng, xưởng, giờ nhận';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER laundry_orders_guard BEFORE UPDATE OR DELETE ON "laundry_orders" FOR EACH ROW EXECUTE FUNCTION laundry_orders_guard();
CREATE OR REPLACE FUNCTION laundry_order_items_guard() RETURNS trigger AS $$
DECLARE st text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LAUNDRY_LOCKED: Không xoá món trong phiếu giặt';
  END IF;
  SELECT o."status" INTO st FROM "laundry_orders" o WHERE o."id" = OLD."order_id";
  IF st IN ('DELIVERED','CANCELLED') THEN
    RAISE EXCEPTION 'LAUNDRY_LOCKED: Phiếu giặt đã giao / đã huỷ, không sửa món được';
  END IF;
  IF NEW."tag" <> OLD."tag" OR NEW."seq" <> OLD."seq" OR NEW."order_id" <> OLD."order_id" OR NEW."description" <> OLD."description" OR NEW."condition_code" IS DISTINCT FROM OLD."condition_code" THEN
    RAISE EXCEPTION 'LAUNDRY_LOCKED: Không sửa thẻ, mô tả, tình trạng trước giặt của món';
  END IF;
  IF OLD."photo_sha256" IS NOT NULL AND NEW."photo_sha256" IS DISTINCT FROM OLD."photo_sha256" AND st <> 'RECEIVED' THEN
    RAISE EXCEPTION 'LAUNDRY_LOCKED: Đồ đã vào giặt, không thay ảnh trước giặt được';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER laundry_order_items_guard BEFORE UPDATE OR DELETE ON "laundry_order_items" FOR EACH ROW EXECUTE FUNCTION laundry_order_items_guard();
CREATE OR REPLACE FUNCTION laundry_claims_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LAUNDRY_LOCKED: Không xoá khiếu nại giặt là';
  END IF;
  IF OLD."status" IN ('REJECTED','SETTLED') THEN
    RAISE EXCEPTION 'LAUNDRY_LOCKED: Khiếu nại đã đóng, không sửa được';
  END IF;
  IF OLD."status" = 'ACCEPTED' AND (NEW."status" NOT IN ('ACCEPTED','SETTLED') OR NEW."amount_accepted" IS DISTINCT FROM OLD."amount_accepted") THEN
    RAISE EXCEPTION 'LAUNDRY_LOCKED: Khiếu nại đã chấp nhận chỉ chuyển sang đã bồi thường';
  END IF;
  IF NEW."claim_no" <> OLD."claim_no" OR NEW."order_id" <> OLD."order_id" OR NEW."kind" <> OLD."kind" OR NEW."quantity" <> OLD."quantity" OR NEW."description" <> OLD."description" OR NEW."amount_claimed" <> OLD."amount_claimed" THEN
    RAISE EXCEPTION 'LAUNDRY_LOCKED: Không sửa nội dung khiếu nại đã mở';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER laundry_claims_guard BEFORE UPDATE OR DELETE ON "laundry_claims" FOR EACH ROW EXECUTE FUNCTION laundry_claims_guard();

-- ============================================================ Phase 155: hợp đồng điện tử ký số
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_kind_chk" CHECK ("kind" IN ('AGENCY_RATE','CORPORATE_CREDIT','VENDOR'));
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_state_chk" CHECK ("state" IN ('DRAFT','PENDING_COUNTERPARTY_SIGN','PENDING_INTERNAL_CA_SIGN','FULLY_SIGNED','EXPIRED','VOID'));
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_ca_chk" CHECK ("ca_provider" IS NULL OR "ca_provider" IN ('VNPT_CA','VIETTEL_CA','FPT_CA','BKAV_CA','MISA_ESIGN','EFY_CA','NEWTEL_CA','OTHER'));
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_dates_chk" CHECK ("effective_from" <= "effective_to");
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_party_chk" CHECK (("kind" = 'VENDOR' AND "supplier_id" IS NOT NULL AND "agent_id" IS NULL) OR ("kind" <> 'VENDOR' AND "agent_id" IS NOT NULL AND "supplier_id" IS NULL));
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_credit_chk" CHECK ("kind" <> 'CORPORATE_CREDIT' OR ("credit_limit" IS NOT NULL AND "credit_limit" > 0));
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_rate_link_chk" CHECK ("sales_contract_id" IS NULL OR "kind" = 'AGENCY_RATE');
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_counterparty_chk" CHECK ("state" NOT IN ('PENDING_INTERNAL_CA_SIGN','FULLY_SIGNED','EXPIRED') OR ("counterparty_sha256" ~ '^[0-9a-f]{64}$' AND "counterparty_media_id" IS NOT NULL AND "counterparty_signatures" >= 1));
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_signed_chk" CHECK ("state" NOT IN ('FULLY_SIGNED','EXPIRED') OR ("internal_sha256" ~ '^[0-9a-f]{64}$' AND "internal_media_id" IS NOT NULL AND "internal_signatures" >= 2 AND "internal_signatures" > "counterparty_signatures" AND "fully_signed_at" IS NOT NULL));
ALTER TABLE "e_contracts" ADD CONSTRAINT "e_contracts_void_chk" CHECK ("state" <> 'VOID' OR ("void_reason" IS NOT NULL AND length(trim("void_reason")) >= 10 AND "voided_by" IS NOT NULL));
CREATE OR REPLACE FUNCTION e_contracts_guard() RETURNS trigger AS $$
DECLARE ok boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ECONTRACT_LOCKED: Không xoá hợp đồng điện tử (huỷ khi chưa ký đủ)';
  END IF;
  IF NEW."state" <> OLD."state" THEN
    ok := (OLD."state" = 'DRAFT' AND NEW."state" IN ('PENDING_COUNTERPARTY_SIGN','VOID'))
       OR (OLD."state" = 'PENDING_COUNTERPARTY_SIGN' AND NEW."state" IN ('PENDING_INTERNAL_CA_SIGN','VOID'))
       OR (OLD."state" = 'PENDING_INTERNAL_CA_SIGN' AND NEW."state" IN ('FULLY_SIGNED','VOID'))
       OR (OLD."state" = 'FULLY_SIGNED' AND NEW."state" = 'EXPIRED');
    IF NOT ok THEN
      RAISE EXCEPTION 'ECONTRACT_LOCKED: Không chuyển hợp đồng điện tử từ % sang %', OLD."state", NEW."state";
    END IF;
  END IF;
  IF OLD."state" IN ('EXPIRED','VOID') AND (NEW."state" <> OLD."state" OR NEW."credit_applied_at" IS DISTINCT FROM OLD."credit_applied_at") THEN
    RAISE EXCEPTION 'ECONTRACT_LOCKED: Hợp đồng điện tử đã hết hạn / đã huỷ';
  END IF;
  IF NEW."contract_no" <> OLD."contract_no" OR NEW."kind" <> OLD."kind" OR NEW."property_id" <> OLD."property_id" OR NEW."agent_id" IS DISTINCT FROM OLD."agent_id" OR NEW."supplier_id" IS DISTINCT FROM OLD."supplier_id"
     OR NEW."sales_contract_id" IS DISTINCT FROM OLD."sales_contract_id" OR NEW."credit_limit" IS DISTINCT FROM OLD."credit_limit" OR NEW."payment_term_days" IS DISTINCT FROM OLD."payment_term_days"
     OR NEW."effective_from" <> OLD."effective_from" OR NEW."effective_to" <> OLD."effective_to" OR NEW."created_by" <> OLD."created_by" THEN
    RAISE EXCEPTION 'ECONTRACT_LOCKED: Không sửa đối tác, hạn mức, thời hạn của hợp đồng điện tử đã lập (lập hợp đồng / phụ lục mới)';
  END IF;
  IF (OLD."draft_sha256" IS NOT NULL AND OLD."state" <> 'DRAFT' AND NEW."draft_sha256" IS DISTINCT FROM OLD."draft_sha256")
     OR (OLD."counterparty_sha256" IS NOT NULL AND (NEW."counterparty_sha256" IS DISTINCT FROM OLD."counterparty_sha256" OR NEW."counterparty_media_id" IS DISTINCT FROM OLD."counterparty_media_id" OR NEW."counterparty_signatures" IS DISTINCT FROM OLD."counterparty_signatures"))
     OR (OLD."internal_sha256" IS NOT NULL AND (NEW."internal_sha256" IS DISTINCT FROM OLD."internal_sha256" OR NEW."internal_media_id" IS DISTINCT FROM OLD."internal_media_id" OR NEW."internal_signatures" IS DISTINCT FROM OLD."internal_signatures" OR NEW."fully_signed_at" IS DISTINCT FROM OLD."fully_signed_at")) THEN
    RAISE EXCEPTION 'ECONTRACT_LOCKED: Tệp đã ký số và dấu SHA-256 không sửa được';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER e_contracts_guard BEFORE UPDATE OR DELETE ON "e_contracts" FOR EACH ROW EXECUTE FUNCTION e_contracts_guard();
