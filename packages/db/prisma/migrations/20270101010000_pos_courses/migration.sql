-- AlterTable
ALTER TABLE "fnb_check_items" ADD COLUMN     "course" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "held" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "station" TEXT NOT NULL DEFAULT 'KITCHEN',
ADD COLUMN     "ticket_id" UUID;

-- AlterTable
ALTER TABLE "fnb_menu_items" ADD COLUMN     "station" TEXT;

-- CreateTable
CREATE TABLE "fnb_tickets" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "outlet_id" UUID NOT NULL,
    "check_id" UUID NOT NULL,
    "station" TEXT NOT NULL,
    "course" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "done_at" TIMESTAMP(3),
    "done_by" TEXT,

    CONSTRAINT "fnb_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fnb_tickets_property_id_done_at_idx" ON "fnb_tickets"("property_id", "done_at");

-- CreateIndex
CREATE INDEX "fnb_tickets_check_id_idx" ON "fnb_tickets"("check_id");

-- CreateIndex
CREATE INDEX "fnb_check_items_ticket_id_idx" ON "fnb_check_items"("ticket_id");

-- AddForeignKey
ALTER TABLE "fnb_check_items" ADD CONSTRAINT "fnb_check_items_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "fnb_tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Món đã gọi trước khi có khu chế biến: đồ uống thuộc quầy bar
UPDATE "fnb_check_items" SET "station" = 'BAR' WHERE "department" IN ('FB_BEVERAGE', 'FB_ALCOHOL');
