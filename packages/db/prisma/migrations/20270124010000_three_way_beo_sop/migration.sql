-- CreateEnum
CREATE TYPE "PurchaseMatchStatus" AS ENUM ('NOT_APPLICABLE', 'MATCHED', 'VARIANCE', 'VARIANCE_APPROVED');

-- CreateEnum
CREATE TYPE "BeoTaskDept" AS ENUM ('FNB', 'AV_ENGINEERING', 'SETUP', 'OTHER');

-- CreateEnum
CREATE TYPE "BeoTaskStatus" AS ENUM ('OPEN', 'DONE', 'CANCELLED');

-- AlterTable
ALTER TABLE "event_sessions" ADD COLUMN     "block_ends_at" TIMESTAMPTZ(6),
ADD COLUMN     "block_starts_at" TIMESTAMPTZ(6),
ADD COLUMN     "setup_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "teardown_minutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "function_spaces" ADD COLUMN     "setup_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "teardown_minutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "purchase_invoices" ADD COLUMN     "match_detail" JSONB,
ADD COLUMN     "match_status" "PurchaseMatchStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
ADD COLUMN     "purchase_order_id" UUID,
ADD COLUMN     "variance_approved_at" TIMESTAMP(3),
ADD COLUMN     "variance_approved_by" TEXT,
ADD COLUMN     "variance_reason" TEXT;

-- CreateTable
CREATE TABLE "event_tasks" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "session_id" UUID,
    "department" "BeoTaskDept" NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "BeoTaskStatus" NOT NULL DEFAULT 'OPEN',
    "beo_version" INTEGER NOT NULL,
    "done_by" TEXT,
    "done_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_deposit_milestones" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" BIGINT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_deposit_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sop_certifications" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "sop_code" TEXT NOT NULL,
    "certified_at" TIMESTAMPTZ(6) NOT NULL,
    "expires_at" TIMESTAMPTZ(6),
    "certified_by_user_id" UUID NOT NULL,
    "certified_by" TEXT NOT NULL,
    "note" TEXT,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,
    "revoke_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sop_certifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "event_tasks_event_id_idx" ON "event_tasks"("event_id");

-- CreateIndex
CREATE INDEX "event_tasks_department_due_at_idx" ON "event_tasks"("department", "due_at");

-- CreateIndex
CREATE UNIQUE INDEX "event_deposit_milestones_event_id_seq_key" ON "event_deposit_milestones"("event_id", "seq");

-- CreateIndex
CREATE INDEX "sop_certifications_employee_id_sop_code_idx" ON "sop_certifications"("employee_id", "sop_code");

-- CreateIndex
CREATE INDEX "purchase_invoices_supplier_id_match_status_idx" ON "purchase_invoices"("supplier_id", "match_status");

-- AddForeignKey
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_tasks" ADD CONSTRAINT "event_tasks_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_tasks" ADD CONSTRAINT "event_tasks_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "event_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_deposit_milestones" ADD CONSTRAINT "event_deposit_milestones_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sop_certifications" ADD CONSTRAINT "sop_certifications_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------- Phase 49: đối chiếu 3 chiều
-- Hoá đơn cũ ghi từ phiếu nhập theo đơn mua: gắn đơn mua (trạng thái đối chiếu giữ NOT_APPLICABLE: không chặn công nợ cũ)
UPDATE "purchase_invoices" pi SET "purchase_order_id" = sd."purchase_order_id"
  FROM "stock_docs" sd WHERE pi."stock_doc_id" = sd."id" AND sd."purchase_order_id" IS NOT NULL;
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_variance_approval_chk"
  CHECK ("match_status" <> 'VARIANCE_APPROVED' OR ("variance_approved_by" IS NOT NULL AND "variance_approved_at" IS NOT NULL AND length(trim("variance_reason")) >= 10));

-- ---------------------------------------------------------------- Phase 50: dựng / dọn sự kiện
ALTER TABLE "event_sessions" ADD CONSTRAINT "event_sessions_buffer_chk" CHECK ("setup_minutes" BETWEEN 0 AND 720 AND "teardown_minutes" BETWEEN 0 AND 720);
ALTER TABLE "function_spaces" ADD CONSTRAINT "function_spaces_buffer_chk" CHECK ("setup_minutes" BETWEEN 0 AND 720 AND "teardown_minutes" BETWEEN 0 AND 720);

-- Khoảng giữ không gian = [bắt đầu − dựng, kết thúc + dọn): tính trong trigger (phép trừ interval trên timestamptz không IMMUTABLE nên không đưa thẳng vào chỉ mục)
CREATE OR REPLACE FUNCTION event_session_block_range() RETURNS trigger AS $$
BEGIN
  NEW.block_starts_at := NEW.starts_at - make_interval(mins => NEW.setup_minutes);
  NEW.block_ends_at := NEW.ends_at + make_interval(mins => NEW.teardown_minutes);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER event_session_block_range BEFORE INSERT OR UPDATE ON "event_sessions"
  FOR EACH ROW EXECUTE FUNCTION event_session_block_range();
UPDATE "event_sessions" SET "setup_minutes" = "setup_minutes";

-- Chống trùng lịch trên khoảng đã cộng dựng / dọn (thay ràng buộc cũ chỉ tính giờ buổi)
ALTER TABLE "event_sessions" DROP CONSTRAINT "event_session_no_overlap";
ALTER TABLE "event_sessions" ADD CONSTRAINT "event_session_no_overlap"
  EXCLUDE USING gist ("space_id" WITH =, tstzrange("block_starts_at", "block_ends_at", '[)') WITH &&)
  WHERE ("holds_space");

ALTER TABLE "event_deposit_milestones" ADD CONSTRAINT "event_deposit_milestones_amount_chk" CHECK ("amount" > 0 AND "seq" > 0);
ALTER TABLE "event_tasks" ADD CONSTRAINT "event_tasks_done_chk" CHECK ("status" <> 'DONE' OR ("done_by" IS NOT NULL AND "done_at" IS NOT NULL));

-- ---------------------------------------------------------------- Phase 51: chứng chỉ SOP
ALTER TABLE "sop_certifications" ADD CONSTRAINT "sop_certifications_code_chk" CHECK ("sop_code" ~ '^SOP_[A-Z0-9_]{2,40}$');
ALTER TABLE "sop_certifications" ADD CONSTRAINT "sop_certifications_dates_chk" CHECK ("expires_at" IS NULL OR "expires_at" > "certified_at");
ALTER TABLE "sop_certifications" ADD CONSTRAINT "sop_certifications_revoke_chk" CHECK ("revoked_at" IS NULL OR ("revoked_by" IS NOT NULL AND length(trim("revoke_reason")) >= 5));
-- Mỗi nhân viên chỉ có một chứng chỉ còn hiệu lực cho một SOP (cấp lại = thu hồi bản cũ)
CREATE UNIQUE INDEX "sop_certifications_active_key" ON "sop_certifications"("employee_id", "sop_code") WHERE "revoked_at" IS NULL;
