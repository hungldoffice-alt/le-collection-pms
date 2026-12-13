-- Phase 137-140: nhật ký trạm xử lý nước thải, vượt chuẩn, chứng từ chất thải nguy hại; quỹ tip điện tử và chia SC theo giờ công
-- (trọng số bộ phận); đề xuất điều chuyển hàng giữa các cơ sở cùng cụm trước khi mua ngoài; tỉ trọng doanh thu phòng theo kênh.
-- Chỉ thêm bảng, thêm cột có mặc định, thêm giá trị enum; không đổi dữ liệu đang có.
SET lock_timeout = '3s';


-- AlterEnum
ALTER TYPE "MediaCategory" ADD VALUE 'ENVIRONMENT';

-- AlterTable
ALTER TABLE "sc_periods" ADD COLUMN     "basis" TEXT NOT NULL DEFAULT 'DAYS',
ADD COLUMN     "tip_collected" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "tip_direct" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "tip_pool" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sc_entries" ADD COLUMN     "absent_days" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "dept_weight_bp" INTEGER NOT NULL DEFAULT 10000,
ADD COLUMN     "tip_amount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "tip_direct" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "work_minutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "purchase_requests" ADD COLUMN     "transfer_check" JSONB,
ADD COLUMN     "transfer_override_by" TEXT,
ADD COLUMN     "transfer_override_reason" TEXT;

-- CreateTable
CREATE TABLE "wastewater_plants" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'DOMESTIC',
    "standard" TEXT NOT NULL DEFAULT 'QCVN14_2025',
    "column" TEXT DEFAULT 'B',
    "design_capacity_m3" DECIMAL(12,2),
    "permit_ref" TEXT,
    "ph_min" DECIMAL(4,2),
    "ph_max" DECIMAL(4,2),
    "bod5_max" DECIMAL(12,2),
    "cod_max" DECIMAL(12,2),
    "tss_max" DECIMAL(12,2),
    "nh4_max" DECIMAL(12,2),
    "total_n_max" DECIMAL(12,2),
    "total_p_max" DECIMAL(12,2),
    "coliform_max" DECIMAL(14,0),
    "oil_grease_max" DECIMAL(12,2),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "wastewater_plants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wastewater_logs" (
    "id" UUID NOT NULL,
    "plant_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "log_date" DATE NOT NULL,
    "discharge_m3" DECIMAL(12,2) NOT NULL,
    "influent_ph" DECIMAL(4,2),
    "effluent_ph" DECIMAL(4,2),
    "bod5" DECIMAL(12,2),
    "cod" DECIMAL(12,2),
    "tss" DECIMAL(12,2),
    "nh4" DECIMAL(12,2),
    "total_n" DECIMAL(12,2),
    "total_p" DECIMAL(12,2),
    "coliform" DECIMAL(14,0),
    "oil_grease" DECIMAL(12,2),
    "lab_ref" TEXT,
    "chemicals" JSONB NOT NULL DEFAULT '[]',
    "limits" JSONB NOT NULL,
    "exceeded" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT,
    "corrects_id" UUID,
    "correction_reason" TEXT,
    "recorded_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "wastewater_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "env_exceedances" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "plant_id" UUID NOT NULL,
    "log_id" UUID NOT NULL,
    "parameter" TEXT NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,
    "limit_text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "corrective_action" TEXT,
    "work_order_id" UUID,
    "resolved_by" TEXT,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "env_exceedances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hazardous_waste_manifests" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "waste_code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity_kg" DECIMAL(12,2) NOT NULL,
    "unit_count" INTEGER,
    "stored_from" DATE NOT NULL,
    "storage_location" TEXT,
    "status" TEXT NOT NULL DEFAULT 'STORED',
    "transfer_date" DATE,
    "collector_name" TEXT,
    "collector_license_no" TEXT,
    "manifest_no" TEXT,
    "transferred_by" TEXT,
    "returned_copy_at" DATE,
    "scan_media_id" UUID,
    "scan_sha256" TEXT,
    "void_reason" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "hazardous_waste_manifests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sc_dept_weights" (
    "property_id" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "weight_bp" INTEGER NOT NULL,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "sc_dept_weights_pkey" PRIMARY KEY ("property_id","department")
);

-- CreateTable
CREATE TABLE "guest_tips" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "business_date" DATE NOT NULL,
    "source" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "ref" TEXT,
    "employee_id" UUID,
    "period_id" UUID,
    "recorded_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(3),
    "voided_by" TEXT,
    "void_reason" TEXT,
    CONSTRAINT "guest_tips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfer_proposals" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "item_id" UUID NOT NULL,
    "from_property_id" TEXT NOT NULL,
    "from_warehouse_id" UUID NOT NULL,
    "to_property_id" TEXT NOT NULL,
    "to_warehouse_id" UUID NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "reason" TEXT NOT NULL,
    "earliest_expiry" DATE,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "requested_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" TEXT,
    "decided_at" TIMESTAMP(3),
    "decline_reason" TEXT,
    "stock_doc_id" UUID,
    CONSTRAINT "stock_transfer_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_mix_snapshots" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "snapshot_date" DATE NOT NULL,
    "window" TEXT NOT NULL,
    "total" BIGINT NOT NULL,
    "room_nights" INTEGER NOT NULL,
    "rows" JSONB NOT NULL,
    "direct_bp" INTEGER NOT NULL,
    "top_ota" TEXT,
    "top_ota_bp" INTEGER,
    "breaches" JSONB NOT NULL DEFAULT '[]',
    "evaluated" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "channel_mix_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_concentration_alerts" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "window" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "channel" TEXT,
    "first_bp" INTEGER NOT NULL,
    "last_bp" INTEGER NOT NULL,
    "threshold_bp" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_on" DATE NOT NULL,
    "ack_by" TEXT,
    "ack_at" TIMESTAMP(3),
    "ack_note" TEXT,
    "resolved_at" TIMESTAMP(3),
    CONSTRAINT "channel_concentration_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wastewater_plants_property_id_code_key" ON "wastewater_plants"("property_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "wastewater_logs_corrects_id_key" ON "wastewater_logs"("corrects_id");

-- CreateIndex
CREATE INDEX "wastewater_logs_plant_id_log_date_idx" ON "wastewater_logs"("plant_id", "log_date");

-- CreateIndex
CREATE INDEX "wastewater_logs_property_id_log_date_idx" ON "wastewater_logs"("property_id", "log_date");

-- CreateIndex
CREATE INDEX "env_exceedances_property_id_status_idx" ON "env_exceedances"("property_id", "status");

-- CreateIndex
CREATE INDEX "env_exceedances_plant_id_idx" ON "env_exceedances"("plant_id");

-- CreateIndex
CREATE INDEX "env_exceedances_log_id_idx" ON "env_exceedances"("log_id");

-- CreateIndex
CREATE UNIQUE INDEX "hazardous_waste_manifests_code_key" ON "hazardous_waste_manifests"("code");

-- CreateIndex
CREATE INDEX "hazardous_waste_manifests_property_id_status_idx" ON "hazardous_waste_manifests"("property_id", "status");

-- CreateIndex
CREATE INDEX "guest_tips_property_id_business_date_idx" ON "guest_tips"("property_id", "business_date");

-- CreateIndex
CREATE INDEX "guest_tips_period_id_idx" ON "guest_tips"("period_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfer_proposals_code_key" ON "stock_transfer_proposals"("code");

-- CreateIndex
CREATE INDEX "stock_transfer_proposals_to_property_id_status_idx" ON "stock_transfer_proposals"("to_property_id", "status");

-- CreateIndex
CREATE INDEX "stock_transfer_proposals_from_property_id_status_idx" ON "stock_transfer_proposals"("from_property_id", "status");

-- CreateIndex
CREATE INDEX "stock_transfer_proposals_item_id_idx" ON "stock_transfer_proposals"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "channel_mix_snapshots_property_id_snapshot_date_window_key" ON "channel_mix_snapshots"("property_id", "snapshot_date", "window");

-- CreateIndex
CREATE INDEX "channel_concentration_alerts_property_id_status_idx" ON "channel_concentration_alerts"("property_id", "status");

-- AddForeignKey
ALTER TABLE "wastewater_logs" ADD CONSTRAINT "wastewater_logs_plant_fk" FOREIGN KEY ("plant_id") REFERENCES "wastewater_plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wastewater_logs" ADD CONSTRAINT "wastewater_logs_corrects_fk" FOREIGN KEY ("corrects_id") REFERENCES "wastewater_logs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "env_exceedances" ADD CONSTRAINT "env_exceedances_plant_fk" FOREIGN KEY ("plant_id") REFERENCES "wastewater_plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "env_exceedances" ADD CONSTRAINT "env_exceedances_log_fk" FOREIGN KEY ("log_id") REFERENCES "wastewater_logs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_tips" ADD CONSTRAINT "guest_tips_period_fk" FOREIGN KEY ("period_id") REFERENCES "sc_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------- Phase 137
ALTER TABLE "wastewater_plants" ADD CONSTRAINT "wastewater_plants_chk" CHECK (
  kind IN ('DOMESTIC', 'LAUNDRY', 'OTHER') AND standard IN ('QCVN14_2025', 'CUSTOM')
  AND ("column" IS NULL OR "column" IN ('A', 'B', 'C'))
  AND (ph_min IS NULL OR ph_max IS NULL OR ph_min <= ph_max)
  AND (design_capacity_m3 IS NULL OR design_capacity_m3 > 0)
);
ALTER TABLE "wastewater_logs" ADD CONSTRAINT "wastewater_logs_chk" CHECK (
  discharge_m3 >= 0
  AND (influent_ph IS NULL OR influent_ph BETWEEN 0 AND 14) AND (effluent_ph IS NULL OR effluent_ph BETWEEN 0 AND 14)
  AND COALESCE(bod5, 0) >= 0 AND COALESCE(cod, 0) >= 0 AND COALESCE(tss, 0) >= 0 AND COALESCE(nh4, 0) >= 0
  AND COALESCE(total_n, 0) >= 0 AND COALESCE(total_p, 0) >= 0 AND COALESCE(coliform, 0) >= 0 AND COALESCE(oil_grease, 0) >= 0
  AND ((corrects_id IS NULL) = (correction_reason IS NULL))
  AND (lab_ref IS NOT NULL OR (bod5 IS NULL AND cod IS NULL AND tss IS NULL AND nh4 IS NULL AND total_n IS NULL AND total_p IS NULL AND coliform IS NULL AND oil_grease IS NULL))
);
-- mỗi trạm mỗi ngày một bản gốc; bản sửa trỏ về bản gốc
CREATE UNIQUE INDEX "wastewater_logs_one_original" ON "wastewater_logs" ("plant_id", "log_date") WHERE corrects_id IS NULL;
CREATE TRIGGER wastewater_logs_guard BEFORE UPDATE OR DELETE ON "wastewater_logs" FOR EACH ROW EXECUTE FUNCTION append_only_guard();

ALTER TABLE "env_exceedances" ADD CONSTRAINT "env_exceedances_chk" CHECK (
  status IN ('OPEN', 'RESOLVED')
  AND (status = 'OPEN' OR (length(btrim(coalesce(corrective_action, ''))) >= 10 AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL))
);
CREATE FUNCTION env_exceedances_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'ENV_EXCEEDANCE_LOCKED: không xoá sự cố vượt chuẩn' USING ERRCODE = 'P0001'; END IF;
  IF OLD.status = 'RESOLVED' THEN RAISE EXCEPTION 'ENV_EXCEEDANCE_LOCKED: sự cố đã đóng, không sửa được' USING ERRCODE = 'P0001'; END IF;
  IF NEW.work_order_id IS DISTINCT FROM OLD.work_order_id AND OLD.work_order_id IS NOT NULL THEN
    RAISE EXCEPTION 'ENV_EXCEEDANCE_LOCKED: không đổi phiếu công việc đã gắn' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.log_id <> OLD.log_id OR NEW.plant_id <> OLD.plant_id OR NEW.parameter <> OLD.parameter OR NEW.value <> OLD.value OR NEW.limit_text <> OLD.limit_text OR NEW.property_id <> OLD.property_id THEN
    RAISE EXCEPTION 'ENV_EXCEEDANCE_LOCKED: chỉ ghi được biện pháp khắc phục' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER env_exceedances_guard BEFORE UPDATE OR DELETE ON "env_exceedances" FOR EACH ROW EXECUTE FUNCTION env_exceedances_guard();

ALTER TABLE "hazardous_waste_manifests" ADD CONSTRAINT "hazardous_waste_manifests_chk" CHECK (
  category IN ('FLUORESCENT', 'BATTERY', 'LEAD_ACID_BATTERY', 'CHEMICAL_CONTAINER', 'WASTE_OIL', 'INK_TONER', 'ELECTRONIC', 'MEDICAL', 'OTHER')
  AND status IN ('STORED', 'TRANSFERRED', 'VOID')
  AND waste_code ~ '^[0-9]{2} [0-9]{2} [0-9]{2}$'
  AND quantity_kg > 0 AND (unit_count IS NULL OR unit_count > 0)
  AND (status <> 'TRANSFERRED' OR (transfer_date IS NOT NULL AND transfer_date >= stored_from AND length(btrim(coalesce(collector_name, ''))) > 0
       AND length(btrim(coalesce(collector_license_no, ''))) > 0 AND length(btrim(coalesce(manifest_no, ''))) > 0 AND transferred_by IS NOT NULL))
  AND (status <> 'VOID' OR length(btrim(coalesce(void_reason, ''))) >= 10)
  AND (returned_copy_at IS NULL OR (transfer_date IS NOT NULL AND returned_copy_at >= transfer_date))
);
CREATE FUNCTION hazardous_waste_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'HAZWASTE_LOCKED: không xoá chứng từ chất thải nguy hại' USING ERRCODE = 'P0001'; END IF;
  IF OLD.status IN ('TRANSFERRED', 'VOID') THEN
    IF NEW.status <> OLD.status OR NEW.code <> OLD.code OR NEW.category <> OLD.category OR NEW.waste_code <> OLD.waste_code OR NEW.description <> OLD.description
       OR NEW.quantity_kg <> OLD.quantity_kg OR NEW.unit_count IS DISTINCT FROM OLD.unit_count OR NEW.stored_from <> OLD.stored_from
       OR NEW.transfer_date IS DISTINCT FROM OLD.transfer_date OR NEW.collector_name IS DISTINCT FROM OLD.collector_name
       OR NEW.collector_license_no IS DISTINCT FROM OLD.collector_license_no OR NEW.manifest_no IS DISTINCT FROM OLD.manifest_no
       OR NEW.void_reason IS DISTINCT FROM OLD.void_reason
       OR (OLD.returned_copy_at IS NOT NULL AND NEW.returned_copy_at IS DISTINCT FROM OLD.returned_copy_at)
       OR (OLD.scan_media_id IS NOT NULL AND (NEW.scan_media_id IS DISTINCT FROM OLD.scan_media_id OR NEW.scan_sha256 IS DISTINCT FROM OLD.scan_sha256)) THEN
      RAISE EXCEPTION 'HAZWASTE_LOCKED: chứng từ đã chuyển giao / huỷ, chỉ ghi thêm ngày nhận lại liên chứng từ và bản scan' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER hazardous_waste_guard BEFORE UPDATE OR DELETE ON "hazardous_waste_manifests" FOR EACH ROW EXECUTE FUNCTION hazardous_waste_guard();

-- ---------------------------------------------------------------- Phase 138
ALTER TABLE "sc_periods" ADD CONSTRAINT "sc_periods_basis_chk" CHECK (basis IN ('DAYS', 'HOURS') AND tip_collected >= 0 AND tip_pool >= 0 AND tip_direct >= 0 AND tip_pool + tip_direct = tip_collected);
ALTER TABLE "sc_entries" ADD CONSTRAINT "sc_entries_tip_chk" CHECK (work_minutes >= 0 AND absent_days >= 0 AND dept_weight_bp BETWEEN 1000 AND 30000 AND tip_amount >= 0 AND tip_direct >= 0 AND tip_direct <= tip_amount);
ALTER TABLE "sc_dept_weights" ADD CONSTRAINT "sc_dept_weights_chk" CHECK (weight_bp BETWEEN 1000 AND 30000);
ALTER TABLE "guest_tips" ADD CONSTRAINT "guest_tips_chk" CHECK (
  source IN ('FOLIO', 'FNB', 'SPA', 'OTHER') AND method IN ('CARD', 'VIETQR', 'BANK_TRANSFER') AND amount > 0
  AND ((voided_at IS NULL) = (voided_by IS NULL)) AND (voided_at IS NULL OR length(btrim(coalesce(void_reason, ''))) >= 10)
  AND NOT (voided_at IS NOT NULL AND period_id IS NOT NULL)
);
CREATE FUNCTION guest_tips_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'TIP_LOCKED: không xoá dòng tip, hãy huỷ có lý do' USING ERRCODE = 'P0001'; END IF;
  IF NEW.property_id <> OLD.property_id OR NEW.business_date <> OLD.business_date OR NEW.source <> OLD.source OR NEW.method <> OLD.method
     OR NEW.amount <> OLD.amount OR NEW.ref IS DISTINCT FROM OLD.ref OR NEW.employee_id IS DISTINCT FROM OLD.employee_id OR NEW.recorded_by <> OLD.recorded_by THEN
    RAISE EXCEPTION 'TIP_LOCKED: không sửa dòng tip đã ghi sổ, hãy huỷ rồi ghi lại' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.voided_at IS NOT NULL OR (OLD.period_id IS NOT NULL AND NEW.period_id IS DISTINCT FROM OLD.period_id) THEN
    RAISE EXCEPTION 'TIP_LOCKED: dòng tip đã huỷ hoặc đã chia' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guest_tips_guard BEFORE UPDATE OR DELETE ON "guest_tips" FOR EACH ROW EXECUTE FUNCTION guest_tips_guard();

-- ---------------------------------------------------------------- Phase 139
ALTER TABLE "stock_transfer_proposals" ADD CONSTRAINT "stock_transfer_proposals_chk" CHECK (
  qty > 0 AND reason IN ('NEAR_EXPIRY', 'EXCESS') AND status IN ('PROPOSED', 'ACCEPTED', 'DECLINED', 'CANCELLED')
  AND from_warehouse_id <> to_warehouse_id AND from_property_id <> to_property_id
  AND (status <> 'DECLINED' OR length(btrim(coalesce(decline_reason, ''))) >= 5)
  AND (status <> 'ACCEPTED' OR stock_doc_id IS NOT NULL)
  AND (status = 'PROPOSED' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE FUNCTION stock_transfer_proposals_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'TRANSFER_PROPOSAL_LOCKED: không xoá đề xuất chuyển hàng' USING ERRCODE = 'P0001'; END IF;
  IF OLD.status <> 'PROPOSED' THEN RAISE EXCEPTION 'TRANSFER_PROPOSAL_LOCKED: đề xuất đã xử lý, không sửa được' USING ERRCODE = 'P0001'; END IF;
  IF NEW.item_id <> OLD.item_id OR NEW.qty <> OLD.qty OR NEW.from_warehouse_id <> OLD.from_warehouse_id OR NEW.to_warehouse_id <> OLD.to_warehouse_id THEN
    RAISE EXCEPTION 'TRANSFER_PROPOSAL_LOCKED: không sửa mặt hàng, số lượng, kho của đề xuất' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_transfer_proposals_guard BEFORE UPDATE OR DELETE ON "stock_transfer_proposals" FOR EACH ROW EXECUTE FUNCTION stock_transfer_proposals_guard();

-- ---------------------------------------------------------------- Phase 140
ALTER TABLE "channel_mix_snapshots" ADD CONSTRAINT "channel_mix_snapshots_chk" CHECK ("window" IN ('TRAILING_30', 'FORWARD_60') AND total >= 0 AND room_nights >= 0);
ALTER TABLE "channel_concentration_alerts" ADD CONSTRAINT "channel_concentration_alerts_chk" CHECK (
  status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED') AND "window" IN ('TRAILING_30', 'FORWARD_60') AND kind IN ('OTA_CONCENTRATION', 'DIRECT_LOW')
  AND (status <> 'ACKNOWLEDGED' OR (ack_by IS NOT NULL AND length(btrim(coalesce(ack_note, ''))) >= 10))
  AND (status <> 'RESOLVED' OR resolved_at IS NOT NULL)
);
CREATE UNIQUE INDEX "channel_concentration_alerts_one_open" ON "channel_concentration_alerts" ("property_id", "key") WHERE status <> 'RESOLVED';
