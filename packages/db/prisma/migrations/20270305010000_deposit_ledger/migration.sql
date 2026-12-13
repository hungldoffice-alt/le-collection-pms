-- Sổ tiền cọc riêng (bản sửa 5 sau đánh giá kiến trúc, 13/12/2026): Kiểm toán đêm chụp số cọc còn giữ theo đặt phòng và
-- kết chuyển trong TK 131 sang đối tượng DEPOSIT (người mua trả tiền trước), để bảng cân đối không bù trừ cọc với phải thu.
-- CreateTable
CREATE TABLE "deposit_ledger_runs" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "business_date" DATE NOT NULL,
    "night_audit_id" UUID NOT NULL,
    "total" BIGINT NOT NULL,
    "reservations" INTEGER NOT NULL,
    "transferred" BIGINT NOT NULL,
    "gl_entry_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deposit_ledger_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deposit_ledger_snapshots" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "business_date" DATE NOT NULL,
    "reservation_id" UUID NOT NULL,
    "held" BIGINT NOT NULL,

    CONSTRAINT "deposit_ledger_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "deposit_ledger_runs_night_audit_id_key" ON "deposit_ledger_runs"("night_audit_id");

-- CreateIndex
CREATE INDEX "deposit_ledger_runs_property_id_business_date_idx" ON "deposit_ledger_runs"("property_id", "business_date");

-- CreateIndex
CREATE INDEX "deposit_ledger_snapshots_reservation_id_idx" ON "deposit_ledger_snapshots"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "deposit_ledger_snapshots_run_id_reservation_id_key" ON "deposit_ledger_snapshots"("run_id", "reservation_id");

-- AddForeignKey
ALTER TABLE "deposit_ledger_snapshots" ADD CONSTRAINT "deposit_ledger_snapshots_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "deposit_ledger_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "deposit_ledger_snapshots" ADD CONSTRAINT "deposit_ledger_snapshots_held_chk" CHECK ("held" > 0);

CREATE OR REPLACE FUNCTION deposit_ledger_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: % chỉ ghi thêm, không sửa, không xoá', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER deposit_ledger_runs_append BEFORE UPDATE OR DELETE ON "deposit_ledger_runs" FOR EACH ROW EXECUTE FUNCTION deposit_ledger_append_only();
CREATE TRIGGER deposit_ledger_snapshots_append BEFORE UPDATE OR DELETE ON "deposit_ledger_snapshots" FOR EACH ROW EXECUTE FUNCTION deposit_ledger_append_only();
