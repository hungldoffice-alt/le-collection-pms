-- Định tuyến folio cho đặt phòng (bản sửa 4 sau đánh giá kiến trúc, 13/12/2026): quy tắc theo đặt phòng, chọn
-- bộ phận nào ghi thẳng vào folio nào (công ty trả tiền phòng, khách tự trả minibar…). Folio tổng của đoàn và
-- OTA thu hộ vẫn ưu tiên trước. Quy tắc không sửa, không xoá: chỉ được kết thúc một lần (ghi người, lúc kết thúc).
-- CreateTable
CREATE TABLE "folio_routing_rules" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "target_folio_id" UUID NOT NULL,
    "departments" TEXT[],
    "all_departments" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_by" TEXT,
    "ended_at" TIMESTAMPTZ(3),

    CONSTRAINT "folio_routing_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "folio_routing_rules_reservation_id_ended_at_idx" ON "folio_routing_rules"("reservation_id", "ended_at");

-- CreateIndex
CREATE INDEX "folio_routing_rules_target_folio_id_idx" ON "folio_routing_rules"("target_folio_id");

-- AddForeignKey
ALTER TABLE "folio_routing_rules" ADD CONSTRAINT "folio_routing_rules_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_routing_rules" ADD CONSTRAINT "folio_routing_rules_target_folio_id_fkey" FOREIGN KEY ("target_folio_id") REFERENCES "folios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "folio_routing_rules" ADD CONSTRAINT "folio_routing_rules_scope_chk"
  CHECK ("all_departments" OR cardinality("departments") > 0);
ALTER TABLE "folio_routing_rules" ADD CONSTRAINT "folio_routing_rules_ended_chk"
  CHECK (("ended_at" IS NULL) = ("ended_by" IS NULL));

-- Folio đích phải thuộc cùng đặt phòng; quy tắc chỉ được kết thúc, không sửa nội dung, không xoá
CREATE OR REPLACE FUNCTION folio_routing_rules_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'APPEND_ONLY: quy tắc định tuyến folio không xoá, hãy kết thúc quy tắc';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM folios f WHERE f.id = NEW.target_folio_id AND f.reservation_id = NEW.reservation_id AND f.property_id = NEW.property_id) THEN
      RAISE EXCEPTION 'ROUTING_TARGET: folio đích phải thuộc cùng đặt phòng';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.ended_at IS NOT NULL
     OR NEW.id <> OLD.id OR NEW.property_id <> OLD.property_id OR NEW.reservation_id <> OLD.reservation_id
     OR NEW.target_folio_id <> OLD.target_folio_id OR NEW.departments IS DISTINCT FROM OLD.departments
     OR NEW.all_departments <> OLD.all_departments OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'APPEND_ONLY: quy tắc định tuyến folio chỉ được kết thúc một lần';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER folio_routing_rules_guard BEFORE INSERT OR UPDATE OR DELETE ON "folio_routing_rules" FOR EACH ROW EXECUTE FUNCTION folio_routing_rules_guard();
