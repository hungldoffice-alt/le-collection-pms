-- Soát ăn sáng tại nhà hàng
CREATE TABLE "breakfast_checks" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "room_numbers" TEXT NOT NULL,
    "adults" INTEGER NOT NULL,
    "children" INTEGER NOT NULL DEFAULT 0,
    "extra_adults" INTEGER NOT NULL DEFAULT 0,
    "extra_children" INTEGER NOT NULL DEFAULT 0,
    "extra_amount" BIGINT NOT NULL DEFAULT 0,
    "folio_line_id" UUID,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "breakfast_checks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "breakfast_checks_pax_check" CHECK ("adults" >= 0 AND "children" >= 0 AND "adults" + "children" > 0)
);

CREATE INDEX "breakfast_checks_property_id_date_idx" ON "breakfast_checks"("property_id", "date");
CREATE INDEX "breakfast_checks_reservation_id_idx" ON "breakfast_checks"("reservation_id");

ALTER TABLE "breakfast_checks" ADD CONSTRAINT "breakfast_checks_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
