-- Phase 173-176: lô hàng ghép ra đảo, hàng đi đường (TK 151), phiếu đòi tiền hàng thiếu / hỏng, vỏ bao bì ký quỹ.
-- Chỉ thêm bảng, CHECK và trigger khoá; không sửa dữ liệu cũ.
SET lock_timeout = '3s';

-- AlterTable: cước phân bổ vào giá nhập trên dòng phiếu nhập
ALTER TABLE "stock_doc_lines" ADD COLUMN "freight_value" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "stock_doc_lines" ADD CONSTRAINT "stock_doc_lines_freight_chk" CHECK ("freight_value" >= 0);

-- CreateEnum
CREATE TYPE "FreightShipmentStatus" AS ENUM ('DRAFT', 'DEPARTED', 'ARRIVED', 'CLOSED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "MediaCategory" ADD VALUE 'FREIGHT';

-- CreateTable
CREATE TABLE "freight_shipments" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "origin_hub" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "carrier_id" UUID,
    "vessel_ref" TEXT,
    "allocation_method" TEXT NOT NULL DEFAULT 'WEIGHT',
    "freight_fee" BIGINT NOT NULL DEFAULT 0,
    "port_fee" BIGINT NOT NULL DEFAULT 0,
    "other_fee" BIGINT NOT NULL DEFAULT 0,
    "fee_vat" BIGINT NOT NULL DEFAULT 0,
    "fee_invoice_serial" TEXT,
    "fee_invoice_no" TEXT,
    "fee_invoice_date" DATE,
    "planned_departure" DATE,
    "eta_at" TIMESTAMP(3),
    "eta_revisions" INTEGER NOT NULL DEFAULT 0,
    "eta_note" TEXT,
    "status" "FreightShipmentStatus" NOT NULL DEFAULT 'DRAFT',
    "departed_on" DATE,
    "departed_at" TIMESTAMP(3),
    "departed_by" TEXT,
    "depart_gl_entry_id" UUID,
    "arrived_at" TIMESTAMP(3),
    "delay_alerted_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "freight_shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "freight_shipment_lines" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "po_line_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "item_id" UUID NOT NULL,
    "loaded_qty" DECIMAL(19,4) NOT NULL,
    "weight_kg" DECIMAL(12,3),
    "packages" INTEGER,
    "unit_price" BIGINT NOT NULL DEFAULT 0,
    "goods_value" BIGINT NOT NULL DEFAULT 0,
    "freight_alloc" BIGINT NOT NULL DEFAULT 0,
    "unloaded_at" TIMESTAMP(3),
    "unloaded_by" TEXT,
    "good_qty" DECIMAL(19,4),
    "short_qty" DECIMAL(19,4),
    "damaged_qty" DECIMAL(19,4),
    "received_value" BIGINT NOT NULL DEFAULT 0,
    "claimed_value" BIGINT NOT NULL DEFAULT 0,
    "stock_doc_id" UUID,

    CONSTRAINT "freight_shipment_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "freight_claims" (
    "id" UUID NOT NULL,
    "claim_no" TEXT NOT NULL,
    "shipment_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "party_type" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "settled" BIGINT NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "gl_entry_id" UUID,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMP(3),

    CONSTRAINT "freight_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "freight_claim_lines" (
    "id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "shipment_line_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "value" BIGINT NOT NULL,
    "note" TEXT NOT NULL,
    "photo_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "freight_claim_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "freight_claim_settlements" (
    "id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "reason" TEXT,
    "gl_entry_id" UUID NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "freight_claim_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "packaging_types" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "deposit_per_unit" BIGINT NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "packaging_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "packaging_moves" (
    "id" UUID NOT NULL,
    "type_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "move_date" DATE NOT NULL,
    "return_id" UUID,
    "shipment_id" UUID,
    "ref" TEXT,
    "note" TEXT,
    "gl_entry_id" UUID,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "packaging_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "packaging_returns" (
    "id" UUID NOT NULL,
    "return_no" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "type_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "qty" INTEGER NOT NULL,
    "carrier_name" TEXT,
    "waybill" TEXT,
    "dispatched_on" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DISPATCHED',
    "credited_qty" INTEGER,
    "rejected_qty" INTEGER,
    "settle_kind" TEXT,
    "settled_at" TIMESTAMP(3),
    "settled_by" TEXT,
    "overdue_alerted_at" TIMESTAMP(3),
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "packaging_returns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "freight_shipments_code_key" ON "freight_shipments"("code");

-- CreateIndex
CREATE INDEX "freight_shipments_status_idx" ON "freight_shipments"("status");

-- CreateIndex
CREATE INDEX "freight_shipments_carrier_id_idx" ON "freight_shipments"("carrier_id");

-- CreateIndex
CREATE INDEX "freight_shipment_lines_po_line_id_idx" ON "freight_shipment_lines"("po_line_id");

-- CreateIndex
CREATE INDEX "freight_shipment_lines_order_id_idx" ON "freight_shipment_lines"("order_id");

-- CreateIndex
CREATE INDEX "freight_shipment_lines_item_id_idx" ON "freight_shipment_lines"("item_id");

-- CreateIndex
CREATE INDEX "freight_shipment_lines_stock_doc_id_idx" ON "freight_shipment_lines"("stock_doc_id");

-- CreateIndex
CREATE UNIQUE INDEX "freight_shipment_lines_shipment_id_po_line_id_key" ON "freight_shipment_lines"("shipment_id", "po_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "freight_claims_claim_no_key" ON "freight_claims"("claim_no");

-- CreateIndex
CREATE INDEX "freight_claims_shipment_id_idx" ON "freight_claims"("shipment_id");

-- CreateIndex
CREATE INDEX "freight_claims_supplier_id_idx" ON "freight_claims"("supplier_id");

-- CreateIndex
CREATE INDEX "freight_claims_property_id_status_idx" ON "freight_claims"("property_id", "status");

-- CreateIndex
CREATE INDEX "freight_claim_lines_claim_id_idx" ON "freight_claim_lines"("claim_id");

-- CreateIndex
CREATE INDEX "freight_claim_lines_shipment_line_id_idx" ON "freight_claim_lines"("shipment_line_id");

-- CreateIndex
CREATE INDEX "freight_claim_settlements_claim_id_idx" ON "freight_claim_settlements"("claim_id");

-- CreateIndex
CREATE UNIQUE INDEX "packaging_types_code_key" ON "packaging_types"("code");

-- CreateIndex
CREATE INDEX "packaging_types_supplier_id_idx" ON "packaging_types"("supplier_id");

-- CreateIndex
CREATE INDEX "packaging_moves_type_id_property_id_idx" ON "packaging_moves"("type_id", "property_id");

-- CreateIndex
CREATE INDEX "packaging_moves_return_id_idx" ON "packaging_moves"("return_id");

-- CreateIndex
CREATE UNIQUE INDEX "packaging_returns_return_no_key" ON "packaging_returns"("return_no");

-- CreateIndex
CREATE INDEX "packaging_returns_type_id_idx" ON "packaging_returns"("type_id");

-- CreateIndex
CREATE INDEX "packaging_returns_supplier_id_idx" ON "packaging_returns"("supplier_id");

-- CreateIndex
CREATE INDEX "packaging_returns_property_id_status_idx" ON "packaging_returns"("property_id", "status");

-- AddForeignKey
ALTER TABLE "freight_shipments" ADD CONSTRAINT "freight_shipments_carrier_fk" FOREIGN KEY ("carrier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_shipment_lines" ADD CONSTRAINT "freight_lines_shipment_fk" FOREIGN KEY ("shipment_id") REFERENCES "freight_shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_shipment_lines" ADD CONSTRAINT "freight_lines_order_fk" FOREIGN KEY ("order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_shipment_lines" ADD CONSTRAINT "freight_lines_po_line_fk" FOREIGN KEY ("po_line_id") REFERENCES "purchase_order_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_shipment_lines" ADD CONSTRAINT "freight_lines_item_fk" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_claims" ADD CONSTRAINT "freight_claims_shipment_fk" FOREIGN KEY ("shipment_id") REFERENCES "freight_shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_claims" ADD CONSTRAINT "freight_claims_supplier_fk" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_claim_lines" ADD CONSTRAINT "freight_claim_lines_claim_fk" FOREIGN KEY ("claim_id") REFERENCES "freight_claims"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_claim_lines" ADD CONSTRAINT "freight_claim_lines_line_fk" FOREIGN KEY ("shipment_line_id") REFERENCES "freight_shipment_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_claim_settlements" ADD CONSTRAINT "freight_claim_settlements_claim_fk" FOREIGN KEY ("claim_id") REFERENCES "freight_claims"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "packaging_types" ADD CONSTRAINT "packaging_types_supplier_fk" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "packaging_moves" ADD CONSTRAINT "packaging_moves_type_fk" FOREIGN KEY ("type_id") REFERENCES "packaging_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "packaging_moves" ADD CONSTRAINT "packaging_moves_return_fk" FOREIGN KEY ("return_id") REFERENCES "packaging_returns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "packaging_returns" ADD CONSTRAINT "packaging_returns_type_fk" FOREIGN KEY ("type_id") REFERENCES "packaging_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "packaging_returns" ADD CONSTRAINT "packaging_returns_supplier_fk" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------- Ràng buộc
ALTER TABLE "freight_shipments"
  ADD CONSTRAINT "freight_shipments_hub_chk" CHECK ("origin_hub" IN ('HCM', 'HN', 'RACH_GIA', 'OTHER')),
  ADD CONSTRAINT "freight_shipments_mode_chk" CHECK ("mode" IN ('FERRY', 'CARGO_SHIP', 'CONTAINER', 'AIR')),
  ADD CONSTRAINT "freight_shipments_alloc_chk" CHECK ("allocation_method" IN ('WEIGHT', 'VALUE')),
  ADD CONSTRAINT "freight_shipments_fees_chk" CHECK ("freight_fee" >= 0 AND "port_fee" >= 0 AND "other_fee" >= 0 AND "fee_vat" >= 0),
  ADD CONSTRAINT "freight_shipments_vat_invoice_chk" CHECK ("fee_vat" = 0 OR "fee_invoice_no" IS NOT NULL),
  ADD CONSTRAINT "freight_shipments_departed_chk" CHECK ("status" IN ('DRAFT', 'CANCELLED') OR ("departed_on" IS NOT NULL AND "carrier_id" IS NOT NULL AND "depart_gl_entry_id" IS NOT NULL));
ALTER TABLE "freight_shipment_lines"
  ADD CONSTRAINT "freight_lines_qty_chk" CHECK ("loaded_qty" > 0 AND ("weight_kg" IS NULL OR "weight_kg" >= 0) AND ("packages" IS NULL OR "packages" >= 0)),
  ADD CONSTRAINT "freight_lines_values_chk" CHECK ("unit_price" >= 0 AND "goods_value" >= 0 AND "freight_alloc" >= 0 AND "received_value" >= 0 AND "claimed_value" >= 0),
  ADD CONSTRAINT "freight_lines_unload_chk" CHECK ("unloaded_at" IS NULL OR ("good_qty" >= 0 AND "short_qty" >= 0 AND "damaged_qty" >= 0 AND "good_qty" + "short_qty" + "damaged_qty" = "loaded_qty" AND "received_value" + "claimed_value" = "goods_value" + "freight_alloc"));
ALTER TABLE "freight_claims"
  ADD CONSTRAINT "freight_claims_party_chk" CHECK ("party_type" IN ('CARRIER', 'SUPPLIER')),
  ADD CONSTRAINT "freight_claims_amount_chk" CHECK ("amount" > 0 AND "settled" >= 0 AND "settled" <= "amount"),
  ADD CONSTRAINT "freight_claims_status_chk" CHECK ("status" IN ('OPEN', 'CLOSED') AND ("status" = 'OPEN') = ("settled" < "amount"));
ALTER TABLE "freight_claim_lines"
  ADD CONSTRAINT "freight_claim_lines_kind_chk" CHECK ("kind" IN ('SHORT_SHIPPED', 'TRANSIT_DAMAGED')),
  ADD CONSTRAINT "freight_claim_lines_qty_chk" CHECK ("qty" > 0 AND "value" >= 0 AND length("note") >= 5),
  ADD CONSTRAINT "freight_claim_lines_photo_chk" CHECK ("kind" <> 'TRANSIT_DAMAGED' OR cardinality("photo_ids") >= 1);
ALTER TABLE "freight_claim_settlements"
  ADD CONSTRAINT "freight_claim_settlements_kind_chk" CHECK ("kind" IN ('OFFSET', 'CASH', 'BANK', 'WRITE_OFF')),
  ADD CONSTRAINT "freight_claim_settlements_amount_chk" CHECK ("amount" > 0 AND ("kind" <> 'WRITE_OFF' OR length(coalesce("reason", '')) >= 10));
ALTER TABLE "packaging_types"
  ADD CONSTRAINT "packaging_types_kind_chk" CHECK ("kind" IN ('PALLET', 'DRUM', 'CRATE', 'CYLINDER', 'KEG', 'IBC', 'OTHER')),
  ADD CONSTRAINT "packaging_types_deposit_chk" CHECK ("deposit_per_unit" >= 0);
ALTER TABLE "packaging_moves"
  ADD CONSTRAINT "packaging_moves_kind_chk" CHECK ("kind" IN ('RECEIVED', 'RETURN_SENT', 'CREDITED', 'REJECTED', 'LOST')),
  ADD CONSTRAINT "packaging_moves_qty_chk" CHECK ("qty" > 0 AND "amount" >= 0);
ALTER TABLE "packaging_returns"
  ADD CONSTRAINT "packaging_returns_status_chk" CHECK ("status" IN ('DISPATCHED', 'SETTLED')),
  ADD CONSTRAINT "packaging_returns_qty_chk" CHECK ("qty" > 0 AND ("status" = 'DISPATCHED' OR ("credited_qty" >= 0 AND "rejected_qty" >= 0 AND "credited_qty" + "rejected_qty" = "qty" AND "settle_kind" IN ('OFFSET', 'BANK'))));

-- ---------------------------------------------------------------- Khoá sau khi ghi sổ
CREATE OR REPLACE FUNCTION freight_shipments_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'FREIGHT_LOCKED: lô hàng không xoá, huỷ khi còn đang gom'; END IF;
  IF OLD.status IN ('CLOSED', 'CANCELLED') AND NEW.status IS DISTINCT FROM OLD.status THEN RAISE EXCEPTION 'FREIGHT_LOCKED: lô hàng đã dỡ xong hoặc đã huỷ'; END IF;
  IF OLD.status <> 'DRAFT' AND (NEW.freight_fee, NEW.port_fee, NEW.other_fee, NEW.fee_vat, NEW.allocation_method, NEW.carrier_id, NEW.departed_on, NEW.depart_gl_entry_id, NEW.origin_hub)
     IS DISTINCT FROM (OLD.freight_fee, OLD.port_fee, OLD.other_fee, OLD.fee_vat, OLD.allocation_method, OLD.carrier_id, OLD.departed_on, OLD.depart_gl_entry_id, OLD.origin_hub) THEN
    RAISE EXCEPTION 'FREIGHT_LOCKED: tàu đã chạy, cước và phí đã ghi sổ không sửa được';
  END IF;
  IF OLD.status <> NEW.status AND NOT (
       (OLD.status = 'DRAFT' AND NEW.status IN ('DEPARTED', 'CANCELLED'))
    OR (OLD.status = 'DEPARTED' AND NEW.status IN ('ARRIVED', 'CLOSED'))
    OR (OLD.status = 'ARRIVED' AND NEW.status = 'CLOSED')) THEN
    RAISE EXCEPTION 'FREIGHT_LOCKED: không chuyển trạng thái lô hàng từ % sang %', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER freight_shipments_guard BEFORE UPDATE OR DELETE ON "freight_shipments" FOR EACH ROW EXECUTE FUNCTION freight_shipments_guard();

CREATE OR REPLACE FUNCTION freight_lines_guard() RETURNS trigger AS $$
DECLARE st TEXT;
BEGIN
  SELECT status INTO st FROM freight_shipments WHERE id = OLD.shipment_id;
  IF TG_OP = 'DELETE' THEN
    IF st <> 'DRAFT' THEN RAISE EXCEPTION 'FREIGHT_LOCKED: tàu đã chạy, không bỏ dòng hàng'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.unloaded_at IS NOT NULL THEN RAISE EXCEPTION 'FREIGHT_LOCKED: dòng hàng đã dỡ, không sửa được'; END IF;
  IF st <> 'DRAFT' AND (NEW.loaded_qty, NEW.unit_price, NEW.goods_value, NEW.freight_alloc, NEW.po_line_id, NEW.order_id, NEW.item_id, NEW.property_id, NEW.weight_kg)
     IS DISTINCT FROM (OLD.loaded_qty, OLD.unit_price, OLD.goods_value, OLD.freight_alloc, OLD.po_line_id, OLD.order_id, OLD.item_id, OLD.property_id, OLD.weight_kg) THEN
    RAISE EXCEPTION 'FREIGHT_LOCKED: tàu đã chạy, số xếp hàng và giá trị không sửa được';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER freight_lines_guard BEFORE UPDATE OR DELETE ON "freight_shipment_lines" FOR EACH ROW EXECUTE FUNCTION freight_lines_guard();

CREATE OR REPLACE FUNCTION freight_claims_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'CLAIM_LOCKED: phiếu đòi tiền không xoá'; END IF;
  IF OLD.status = 'CLOSED' THEN RAISE EXCEPTION 'CLAIM_LOCKED: phiếu đòi tiền đã tất toán'; END IF;
  IF (NEW.amount, NEW.supplier_id, NEW.party_type, NEW.shipment_id, NEW.property_id, NEW.gl_entry_id) IS DISTINCT FROM (OLD.amount, OLD.supplier_id, OLD.party_type, OLD.shipment_id, OLD.property_id, OLD.gl_entry_id) THEN
    RAISE EXCEPTION 'CLAIM_LOCKED: số tiền và người phải trả của phiếu đòi tiền không sửa được';
  END IF;
  IF NEW.settled < OLD.settled THEN RAISE EXCEPTION 'CLAIM_LOCKED: số đã tất toán không giảm'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER freight_claims_guard BEFORE UPDATE OR DELETE ON "freight_claims" FOR EACH ROW EXECUTE FUNCTION freight_claims_guard();

CREATE OR REPLACE FUNCTION freight_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: % chỉ ghi thêm, không sửa, không xoá', TG_TABLE_NAME;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER freight_claim_lines_append BEFORE UPDATE OR DELETE ON "freight_claim_lines" FOR EACH ROW EXECUTE FUNCTION freight_append_only();
CREATE TRIGGER freight_claim_settlements_append BEFORE UPDATE OR DELETE ON "freight_claim_settlements" FOR EACH ROW EXECUTE FUNCTION freight_append_only();
CREATE TRIGGER packaging_moves_append BEFORE UPDATE OR DELETE ON "packaging_moves" FOR EACH ROW EXECUTE FUNCTION freight_append_only();

CREATE OR REPLACE FUNCTION packaging_returns_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'PACKAGING_LOCKED: chuyến gửi trả vỏ không xoá'; END IF;
  IF OLD.status = 'SETTLED' THEN RAISE EXCEPTION 'PACKAGING_LOCKED: chuyến gửi trả đã được hoàn ký quỹ'; END IF;
  IF (NEW.qty, NEW.type_id, NEW.supplier_id, NEW.property_id, NEW.dispatched_on) IS DISTINCT FROM (OLD.qty, OLD.type_id, OLD.supplier_id, OLD.property_id, OLD.dispatched_on) THEN
    RAISE EXCEPTION 'PACKAGING_LOCKED: số vỏ gửi trả không sửa được';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER packaging_returns_guard BEFORE UPDATE OR DELETE ON "packaging_returns" FOR EACH ROW EXECUTE FUNCTION packaging_returns_guard();
