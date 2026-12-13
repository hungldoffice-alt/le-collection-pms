-- Phase 145-148: cửa sổ bảo trì chỉ đọc; danh mục quy chuẩn thương hiệu (đồ vải, nội thất, vật liệu, thiết bị, cây cảnh) và đối chiếu
-- yêu cầu mua cải tạo; (Phase 146 dư nợ tín dụng tổng và Phase 148 lợi nhuận góp theo phân khúc tính từ dữ liệu có sẵn, không thêm bảng).
-- Chỉ thêm bảng, thêm cột có mặc định; không đổi dữ liệu đang có.
SET lock_timeout = '3s';

-- AlterTable
ALTER TABLE "purchase_request_lines" ADD COLUMN     "brand_spec_id" UUID,
ADD COLUMN     "spec_status" TEXT NOT NULL DEFAULT 'NOT_GOVERNED';

-- AlterTable
ALTER TABLE "purchase_requests" ADD COLUMN     "capex_project_id" UUID,
ADD COLUMN     "off_spec_lines" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "off_spec_reason" TEXT,
ADD COLUMN     "off_spec_waived_at" TIMESTAMP(3),
ADD COLUMN     "off_spec_waived_by" TEXT;

-- AlterTable
ALTER TABLE "stock_items" ADD COLUMN     "brand_spec_code" TEXT,
ADD COLUMN     "spec_category" TEXT;

-- CreateTable
CREATE TABLE "maintenance_windows" (
    "id" UUID NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "message" TEXT NOT NULL,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "urgent_reason" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "announced_at" TIMESTAMP(3),
    "start_notified_at" TIMESTAMP(3),
    "extended_count" INTEGER NOT NULL DEFAULT 0,
    "ended_at" TIMESTAMP(3),
    "ended_by" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by" TEXT,
    "cancel_reason" TEXT,

    CONSTRAINT "maintenance_windows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_specs" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "spec_text" TEXT NOT NULL,
    "attributes" JSONB NOT NULL DEFAULT '[]',
    "approved_suppliers" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "supersedes_id" UUID,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retired_at" TIMESTAMP(3),
    "retired_by" TEXT,
    "retired_reason" TEXT,

    CONSTRAINT "brand_specs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "maintenance_windows_starts_at_idx" ON "maintenance_windows"("starts_at");

-- CreateIndex
CREATE INDEX "brand_specs_category_status_idx" ON "brand_specs"("category", "status");

-- CreateIndex
CREATE UNIQUE INDEX "brand_specs_code_version_key" ON "brand_specs"("code", "version");

-- CreateIndex
CREATE INDEX "purchase_requests_capex_project_id_idx" ON "purchase_requests"("capex_project_id");

-- CreateIndex
CREATE INDEX "purchase_request_lines_brand_spec_id_idx" ON "purchase_request_lines"("brand_spec_id");

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_capex_project_fk" FOREIGN KEY ("capex_project_id") REFERENCES "capex_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_brand_spec_fk" FOREIGN KEY ("brand_spec_id") REFERENCES "brand_specs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------- ràng buộc
ALTER TABLE "maintenance_windows" ADD CONSTRAINT "maintenance_windows_time_chk" CHECK ("ends_at" > "starts_at" AND "ends_at" <= "starts_at" + interval '12 hours');
ALTER TABLE "maintenance_windows" ADD CONSTRAINT "maintenance_windows_message_chk" CHECK (char_length(btrim("message")) BETWEEN 10 AND 300);
ALTER TABLE "maintenance_windows" ADD CONSTRAINT "maintenance_windows_urgent_chk" CHECK (NOT "urgent" OR char_length(btrim(coalesce("urgent_reason", ''))) >= 10);
ALTER TABLE "maintenance_windows" ADD CONSTRAINT "maintenance_windows_cancel_chk" CHECK ("cancelled_at" IS NULL OR char_length(btrim(coalesce("cancel_reason", ''))) >= 10);
ALTER TABLE "maintenance_windows" ADD CONSTRAINT "maintenance_windows_end_chk" CHECK ("ended_at" IS NULL OR "cancelled_at" IS NULL);

ALTER TABLE "brand_specs" ADD CONSTRAINT "brand_specs_code_chk" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9_-]{2,39}$');
ALTER TABLE "brand_specs" ADD CONSTRAINT "brand_specs_category_chk" CHECK ("category" IN ('LINEN', 'FFE', 'FINISH', 'HVAC', 'PLUMBING', 'LIGHTING', 'LANDSCAPE', 'AMENITY', 'OTHER'));
ALTER TABLE "brand_specs" ADD CONSTRAINT "brand_specs_status_chk" CHECK ("status" IN ('ACTIVE', 'RETIRED'));
ALTER TABLE "brand_specs" ADD CONSTRAINT "brand_specs_version_chk" CHECK ("version" >= 1);
ALTER TABLE "brand_specs" ADD CONSTRAINT "brand_specs_text_chk" CHECK (char_length(btrim("spec_text")) >= 10 AND jsonb_typeof("attributes") = 'array');
ALTER TABLE "brand_specs" ADD CONSTRAINT "brand_specs_retired_chk" CHECK (("status" = 'ACTIVE' AND "retired_at" IS NULL) OR ("status" = 'RETIRED' AND "retired_at" IS NOT NULL AND char_length(btrim(coalesce("retired_reason", ''))) >= 10));
-- một mã chỉ có một phiên bản đang áp dụng
CREATE UNIQUE INDEX "brand_specs_active_code_key" ON "brand_specs"("code") WHERE "status" = 'ACTIVE';

ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_spec_category_chk" CHECK ("spec_category" IS NULL OR "spec_category" IN ('LINEN', 'FFE', 'FINISH', 'HVAC', 'PLUMBING', 'LIGHTING', 'LANDSCAPE', 'AMENITY', 'OTHER'));
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_spec_status_chk" CHECK ("spec_status" IN ('ON_SPEC', 'OFF_SPEC', 'NOT_GOVERNED'));
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_off_spec_chk" CHECK ("off_spec_lines" >= 0 AND ("off_spec_waived_at" IS NULL OR "off_spec_waived_by" IS NOT NULL));

-- ---------------------------------------------------------------- quy chuẩn: không xoá, không sửa nội dung; chỉ ngừng một lần
CREATE OR REPLACE FUNCTION brand_specs_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'BRAND_SPEC_LOCKED: quy chuẩn không xoá được, hãy ngừng áp dụng có lý do';
  END IF;
  IF NEW."code" <> OLD."code" OR NEW."version" <> OLD."version" OR NEW."category" <> OLD."category" OR NEW."name" <> OLD."name"
     OR NEW."spec_text" <> OLD."spec_text" OR NEW."attributes" <> OLD."attributes" OR NEW."approved_suppliers" IS DISTINCT FROM OLD."approved_suppliers"
     OR NEW."supersedes_id" IS DISTINCT FROM OLD."supersedes_id" OR NEW."created_by" <> OLD."created_by" OR NEW."created_at" <> OLD."created_at" THEN
    RAISE EXCEPTION 'BRAND_SPEC_LOCKED: không sửa nội dung quy chuẩn, hãy lập phiên bản mới';
  END IF;
  IF OLD."status" = 'RETIRED' THEN
    RAISE EXCEPTION 'BRAND_SPEC_LOCKED: quy chuẩn đã ngừng áp dụng';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER brand_specs_guard BEFORE UPDATE OR DELETE ON "brand_specs" FOR EACH ROW EXECUTE FUNCTION brand_specs_guard();

-- ---------------------------------------------------------------- lịch bảo trì: không xoá; đã kết thúc / huỷ thì không đổi
CREATE OR REPLACE FUNCTION maintenance_windows_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'MAINTENANCE_LOCKED: lịch bảo trì không xoá được, hãy huỷ có lý do';
  END IF;
  IF OLD."cancelled_at" IS NOT NULL OR OLD."ended_at" IS NOT NULL THEN
    RAISE EXCEPTION 'MAINTENANCE_LOCKED: lịch bảo trì đã kết thúc hoặc đã huỷ';
  END IF;
  IF NEW."created_by" <> OLD."created_by" OR NEW."created_at" <> OLD."created_at" OR NEW."message" <> OLD."message" THEN
    RAISE EXCEPTION 'MAINTENANCE_LOCKED: không sửa người lập, nội dung thông báo';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER maintenance_windows_guard BEFORE UPDATE OR DELETE ON "maintenance_windows" FOR EACH ROW EXECUTE FUNCTION maintenance_windows_guard();
