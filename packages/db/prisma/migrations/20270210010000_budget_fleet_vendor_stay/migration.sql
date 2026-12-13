-- Phase 113-116: ngân sách bộ phận kiểm trước khi mua, công tơ mét và nhiên liệu xe, chấm điểm nhà cung cấp + quy tắc 3 báo giá,
-- QR dịch vụ theo lượt ở và hạn tiếp nhận yêu cầu khách 15 phút.
-- allow-blocking: guest_requests, purchase_requests, purchase_orders, vehicles trên máy chủ dưới 5.000 dòng (12/2026): thêm cột, cập nhật hạn và tạo 2 chỉ mục mất dưới 1 giây
SET lock_timeout = '3s';

-- CreateEnum
CREATE TYPE "BudgetPeriodKind" AS ENUM ('MONTH', 'QUARTER');

-- CreateEnum
CREATE TYPE "VehicleTripPurpose" AS ENUM ('TRANSFER', 'LOGISTICS', 'OTHER');

-- CreateEnum
CREATE TYPE "SoleSourceStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'USED');

-- AlterEnum
ALTER TYPE "PurchaseRequestStatus" ADD VALUE 'BUDGET_OVERRIDE_REQUIRED';

-- AlterTable
ALTER TABLE "guest_requests" ADD COLUMN     "escalated_at" TIMESTAMPTZ(3),
ADD COLUMN     "escalated_to" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "sla_due_at" TIMESTAMPTZ(3),
ADD COLUMN     "stay_pass_id" UUID;
-- Yêu cầu cũ: hạn = lúc gửi + 15 phút (không báo lại yêu cầu cũ, máy quét chỉ xét yêu cầu trong 24 giờ)
UPDATE "guest_requests" SET "sla_due_at" = "created_at" + interval '15 minutes';
ALTER TABLE "guest_requests" ALTER COLUMN "sla_due_at" SET DEFAULT CURRENT_TIMESTAMP, ALTER COLUMN "sla_due_at" SET NOT NULL;

-- AlterTable
ALTER TABLE "purchase_orders" ADD COLUMN     "budget_override_reason" TEXT,
ADD COLUMN     "rfq_justification" TEXT,
ADD COLUMN     "rfq_quote_count" INTEGER,
ADD COLUMN     "sole_source_exception_id" UUID;

-- AlterTable
ALTER TABLE "purchase_requests" ADD COLUMN     "budget_check" JSONB,
ADD COLUMN     "budget_override_at" TIMESTAMP(3),
ADD COLUMN     "budget_override_by" TEXT,
ADD COLUMN     "budget_override_reason" TEXT,
ADD COLUMN     "est_total" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "vehicles" ADD COLUMN     "fuel_baseline_l100" DECIMAL(5,2),
ADD COLUMN     "track_odometer" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "budget_envelopes" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "period_kind" "BudgetPeriodKind" NOT NULL,
    "period_start" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "budget_envelopes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fleet_routes" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "expected_km" DECIMAL(7,1) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fleet_routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_trips" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "purpose" "VehicleTripPurpose" NOT NULL,
    "transfer_job_id" UUID,
    "route_id" UUID,
    "stops" TEXT,
    "driver_name" TEXT,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "odometer_start" INTEGER NOT NULL,
    "odometer_end" INTEGER NOT NULL,
    "distance_km" INTEGER NOT NULL,
    "expected_km" DECIMAL(7,1),
    "over_baseline" BOOLEAN NOT NULL DEFAULT false,
    "gap_km" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "void_reason" TEXT,

    CONSTRAINT "vehicle_trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_fuel_logs" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "filled_at" TIMESTAMPTZ(3) NOT NULL,
    "odometer" INTEGER NOT NULL,
    "liters" DECIMAL(8,2) NOT NULL,
    "amount" BIGINT NOT NULL,
    "full_tank" BOOLEAN NOT NULL DEFAULT true,
    "station" TEXT,
    "receipt_no" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "void_reason" TEXT,

    CONSTRAINT "vehicle_fuel_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_quotes" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "request_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "total" BIGINT NOT NULL,
    "valid_until" DATE,
    "reference" TEXT,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawn_at" TIMESTAMP(3),
    "withdrawn_by" TEXT,

    CONSTRAINT "purchase_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sole_source_exceptions" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "request_id" UUID,
    "max_amount" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "SoleSourceStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by" TEXT NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" TEXT,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,

    CONSTRAINT "sole_source_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "po_receipt_checks" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "stock_doc_id" UUID,
    "received_on" DATE NOT NULL,
    "expected_date" DATE,
    "on_time" BOOLEAN,
    "qty_accepted" DECIMAL(19,4) NOT NULL,
    "qty_rejected" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "reject_note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "po_receipt_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_passes" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issued_by" TEXT,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,
    "revoke_reason" TEXT,

    CONSTRAINT "stay_passes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "budget_envelopes_property_id_department_period_kind_period__key" ON "budget_envelopes"("property_id", "department", "period_kind", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "fleet_routes_property_id_code_key" ON "fleet_routes"("property_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_trips_transfer_job_id_key" ON "vehicle_trips"("transfer_job_id");

-- CreateIndex
CREATE INDEX "vehicle_trips_vehicle_id_odometer_end_idx" ON "vehicle_trips"("vehicle_id", "odometer_end");

-- CreateIndex
CREATE INDEX "vehicle_trips_property_id_started_at_idx" ON "vehicle_trips"("property_id", "started_at");

-- CreateIndex
CREATE INDEX "vehicle_trips_route_id_idx" ON "vehicle_trips"("route_id");

-- CreateIndex
CREATE INDEX "vehicle_fuel_logs_vehicle_id_odometer_idx" ON "vehicle_fuel_logs"("vehicle_id", "odometer");

-- CreateIndex
CREATE INDEX "vehicle_fuel_logs_property_id_filled_at_idx" ON "vehicle_fuel_logs"("property_id", "filled_at");

-- CreateIndex
CREATE INDEX "purchase_quotes_request_id_idx" ON "purchase_quotes"("request_id");

-- CreateIndex
CREATE INDEX "purchase_quotes_supplier_id_idx" ON "purchase_quotes"("supplier_id");

-- CreateIndex
CREATE INDEX "sole_source_exceptions_property_id_status_idx" ON "sole_source_exceptions"("property_id", "status");

-- CreateIndex
CREATE INDEX "sole_source_exceptions_supplier_id_idx" ON "sole_source_exceptions"("supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "po_receipt_checks_stock_doc_id_key" ON "po_receipt_checks"("stock_doc_id");

-- CreateIndex
CREATE INDEX "po_receipt_checks_order_id_idx" ON "po_receipt_checks"("order_id");

-- CreateIndex
CREATE INDEX "po_receipt_checks_supplier_id_received_on_idx" ON "po_receipt_checks"("supplier_id", "received_on");

-- CreateIndex
CREATE UNIQUE INDEX "stay_passes_token_key" ON "stay_passes"("token");

-- CreateIndex
CREATE INDEX "stay_passes_reservation_id_idx" ON "stay_passes"("reservation_id");

-- CreateIndex
CREATE INDEX "stay_passes_room_id_idx" ON "stay_passes"("room_id");

-- CreateIndex
CREATE INDEX "guest_requests_stay_pass_id_idx" ON "guest_requests"("stay_pass_id");

-- CreateIndex
CREATE INDEX "guest_requests_status_sla_due_at_idx" ON "guest_requests"("status", "sla_due_at");

-- CreateIndex
CREATE INDEX "purchase_orders_sole_source_exception_id_idx" ON "purchase_orders"("sole_source_exception_id");

-- AddForeignKey
ALTER TABLE "guest_requests" ADD CONSTRAINT "guest_requests_stay_pass_id_fkey" FOREIGN KEY ("stay_pass_id") REFERENCES "stay_passes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_sole_source_exception_id_fkey" FOREIGN KEY ("sole_source_exception_id") REFERENCES "sole_source_exceptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_trips" ADD CONSTRAINT "vehicle_trips_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_trips" ADD CONSTRAINT "vehicle_trips_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "fleet_routes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_trips" ADD CONSTRAINT "vehicle_trips_transfer_job_id_fkey" FOREIGN KEY ("transfer_job_id") REFERENCES "transfer_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_fuel_logs" ADD CONSTRAINT "vehicle_fuel_logs_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_quotes" ADD CONSTRAINT "purchase_quotes_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "purchase_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_quotes" ADD CONSTRAINT "purchase_quotes_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sole_source_exceptions" ADD CONSTRAINT "sole_source_exceptions_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "po_receipt_checks" ADD CONSTRAINT "po_receipt_checks_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_passes" ADD CONSTRAINT "stay_passes_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_passes" ADD CONSTRAINT "stay_passes_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------- ràng buộc dữ liệu
ALTER TABLE "budget_envelopes" ADD CONSTRAINT "budget_envelopes_amount_chk" CHECK ("amount" >= 0),
  ADD CONSTRAINT "budget_envelopes_period_chk" CHECK (
    ("period_kind" = 'MONTH' AND "period_start" = date_trunc('month', "period_start")::date)
    OR ("period_kind" = 'QUARTER' AND "period_start" = date_trunc('quarter', "period_start")::date));
ALTER TABLE "fleet_routes" ADD CONSTRAINT "fleet_routes_km_chk" CHECK ("expected_km" > 0);
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_fuel_baseline_chk" CHECK ("fuel_baseline_l100" IS NULL OR "fuel_baseline_l100" > 0);
ALTER TABLE "vehicle_trips" ADD CONSTRAINT "vehicle_trips_odometer_chk" CHECK ("odometer_start" >= 0 AND "odometer_end" > "odometer_start" AND "distance_km" = "odometer_end" - "odometer_start" AND "gap_km" >= 0);
ALTER TABLE "vehicle_fuel_logs" ADD CONSTRAINT "vehicle_fuel_logs_chk" CHECK ("odometer" >= 0 AND "liters" > 0 AND "amount" >= 0);
ALTER TABLE "purchase_quotes" ADD CONSTRAINT "purchase_quotes_total_chk" CHECK ("total" > 0);
ALTER TABLE "sole_source_exceptions" ADD CONSTRAINT "sole_source_exceptions_chk" CHECK ("max_amount" > 0 AND length(btrim("reason")) >= 20);
ALTER TABLE "po_receipt_checks" ADD CONSTRAINT "po_receipt_checks_qty_chk" CHECK ("qty_accepted" >= 0 AND "qty_rejected" >= 0 AND ("qty_accepted" > 0 OR "qty_rejected" > 0));
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_est_total_chk" CHECK ("est_total" >= 0);

-- Mỗi phòng của một lượt ở chỉ có một QR còn hiệu lực; mỗi nhà cung cấp một báo giá còn hiệu lực cho một yêu cầu
CREATE UNIQUE INDEX "stay_passes_active_key" ON "stay_passes"("reservation_id", "room_id") WHERE "revoked_at" IS NULL;
CREATE UNIQUE INDEX "purchase_quotes_active_key" ON "purchase_quotes"("request_id", "supplier_id") WHERE "withdrawn_at" IS NULL;

-- ---------------------------------------------------------------- không sửa, không xoá (chỉ huỷ / thu hồi có lý do)
CREATE FUNCTION fleet_log_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'FLEET_LOG_IMMUTABLE: nhật ký xe không xoá được; hãy huỷ có lý do' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."voided_at" IS NOT NULL OR NEW."voided_at" IS NULL OR NEW."void_reason" IS NULL
     OR (to_jsonb(NEW) - 'voided_at' - 'voided_by' - 'void_reason') <> (to_jsonb(OLD) - 'voided_at' - 'voided_by' - 'void_reason') THEN
    RAISE EXCEPTION 'FLEET_LOG_IMMUTABLE: nhật ký xe không sửa được; huỷ dòng sai rồi ghi lại' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER vehicle_trips_guard BEFORE UPDATE OR DELETE ON "vehicle_trips" FOR EACH ROW EXECUTE FUNCTION fleet_log_guard();
CREATE TRIGGER vehicle_fuel_logs_guard BEFORE UPDATE OR DELETE ON "vehicle_fuel_logs" FOR EACH ROW EXECUTE FUNCTION fleet_log_guard();

CREATE FUNCTION purchase_quotes_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."withdrawn_at" IS NOT NULL OR NEW."withdrawn_at" IS NULL
     OR (to_jsonb(NEW) - 'withdrawn_at' - 'withdrawn_by') <> (to_jsonb(OLD) - 'withdrawn_at' - 'withdrawn_by') THEN
    RAISE EXCEPTION 'QUOTE_IMMUTABLE: báo giá đã ghi không sửa, không xoá; rút báo giá rồi ghi báo giá mới' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER purchase_quotes_guard BEFORE UPDATE OR DELETE ON "purchase_quotes" FOR EACH ROW EXECUTE FUNCTION purchase_quotes_guard();

CREATE FUNCTION po_receipt_checks_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'RECEIPT_CHECK_IMMUTABLE: kết quả kiểm hàng khi nhận không sửa, không xoá' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER po_receipt_checks_guard BEFORE UPDATE OR DELETE ON "po_receipt_checks" FOR EACH ROW EXECUTE FUNCTION po_receipt_checks_guard();

CREATE FUNCTION stay_passes_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."revoked_at" IS NOT NULL OR NEW."revoked_at" IS NULL
     OR (to_jsonb(NEW) - 'revoked_at' - 'revoked_by' - 'revoke_reason') <> (to_jsonb(OLD) - 'revoked_at' - 'revoked_by' - 'revoke_reason') THEN
    RAISE EXCEPTION 'STAY_PASS_IMMUTABLE: QR lượt ở chỉ thu hồi được, không sửa, không xoá' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stay_passes_guard BEFORE UPDATE OR DELETE ON "stay_passes" FOR EACH ROW EXECUTE FUNCTION stay_passes_guard();

-- Ngoại lệ một nguồn: đã quyết thì không đổi nội dung; chỉ APPROVED -> USED (gắn đơn) và USED -> APPROVED (huỷ đơn)
CREATE FUNCTION sole_source_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'SOLE_SOURCE_IMMUTABLE: ngoại lệ một nguồn không xoá được' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."property_id" <> OLD."property_id" OR NEW."supplier_id" <> OLD."supplier_id" OR NEW."max_amount" <> OLD."max_amount"
     OR NEW."reason" <> OLD."reason" OR NEW."requested_by" <> OLD."requested_by" OR NEW."request_id" IS DISTINCT FROM OLD."request_id" THEN
    RAISE EXCEPTION 'SOLE_SOURCE_IMMUTABLE: không sửa nội dung ngoại lệ đã gửi' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" <> 'PENDING' AND NOT ((OLD."status" = 'APPROVED' AND NEW."status" = 'USED') OR (OLD."status" = 'USED' AND NEW."status" = 'APPROVED'))
     AND NEW."status" <> OLD."status" THEN
    RAISE EXCEPTION 'SOLE_SOURCE_IMMUTABLE: ngoại lệ đã quyết không đổi trạng thái được' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" <> 'PENDING' AND (NEW."decided_by" IS DISTINCT FROM OLD."decided_by" OR NEW."decided_at" IS DISTINCT FROM OLD."decided_at" OR NEW."decision_note" IS DISTINCT FROM OLD."decision_note") THEN
    RAISE EXCEPTION 'SOLE_SOURCE_IMMUTABLE: không sửa quyết định đã ghi' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sole_source_guard BEFORE UPDATE OR DELETE ON "sole_source_exceptions" FOR EACH ROW EXECUTE FUNCTION sole_source_guard();
