-- CreateEnum
CREATE TYPE "StockGroup" AS ENUM ('BEVERAGE', 'FOOD', 'AMENITY', 'MINIBAR', 'SPA', 'CLEANING', 'ENGINEERING', 'OFFICE', 'OTHER');

-- CreateEnum
CREATE TYPE "StockDocType" AS ENUM ('RECEIPT', 'ISSUE', 'TRANSFER', 'COUNT');

-- CreateEnum
CREATE TYPE "StockDocStatus" AS ENUM ('POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PurchaseRequestStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'ORDERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('OPEN', 'PARTIAL', 'RECEIVED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'STOREKEEPER';

-- AlterTable
ALTER TABLE "purchase_invoices" ADD COLUMN     "stock_doc_id" UUID;

-- CreateTable
CREATE TABLE "stock_items" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "group" "StockGroup" NOT NULL,
    "inventory_account" TEXT NOT NULL DEFAULT '152',
    "expense_account" TEXT NOT NULL DEFAULT '632',
    "reorder_level" DECIMAL(19,4),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouses" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "usali_dept" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_balances" (
    "warehouse_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "value" BIGINT NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("warehouse_id","item_id")
);

-- CreateTable
CREATE TABLE "stock_docs" (
    "id" UUID NOT NULL,
    "doc_no" TEXT NOT NULL,
    "type" "StockDocType" NOT NULL,
    "property_id" TEXT NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "to_warehouse_id" UUID,
    "doc_date" DATE NOT NULL,
    "supplier_id" UUID,
    "purchase_order_id" UUID,
    "pay_method" TEXT,
    "invoice_serial" TEXT,
    "invoice_no" TEXT,
    "invoice_date" DATE,
    "vat_rate_bp" INTEGER,
    "net" BIGINT NOT NULL DEFAULT 0,
    "vat" BIGINT NOT NULL DEFAULT 0,
    "expense_account" TEXT,
    "usali_dept" TEXT,
    "description" TEXT NOT NULL,
    "status" "StockDocStatus" NOT NULL DEFAULT 'POSTED',
    "gl_entry_id" UUID,
    "cancel_entry_id" UUID,
    "cancel_reason" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_docs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_doc_lines" (
    "id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "unit_cost" BIGINT NOT NULL,
    "amount" BIGINT NOT NULL,
    "system_qty" DECIMAL(19,4),
    "counted_qty" DECIMAL(19,4),
    "po_line_id" UUID,

    CONSTRAINT "stock_doc_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_moves" (
    "id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "doc_id" UUID NOT NULL,
    "move_date" DATE NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "value" BIGINT NOT NULL,
    "balance_qty" DECIMAL(19,4) NOT NULL,
    "balance_value" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_requests" (
    "id" UUID NOT NULL,
    "request_no" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "needed_by" DATE,
    "note" TEXT,
    "status" "PurchaseRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "requested_by" TEXT NOT NULL,
    "decided_by" TEXT,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_request_lines" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "est_price" BIGINT,
    "note" TEXT,

    CONSTRAINT "purchase_request_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" UUID NOT NULL,
    "order_no" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "request_id" UUID,
    "expected_date" DATE,
    "vat_rate_bp" INTEGER,
    "note" TEXT,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'OPEN',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_lines" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "qty" DECIMAL(19,4) NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "received_qty" DECIMAL(19,4) NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_items_code_key" ON "stock_items"("code");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");

-- CreateIndex
CREATE UNIQUE INDEX "stock_docs_doc_no_key" ON "stock_docs"("doc_no");

-- CreateIndex
CREATE INDEX "stock_docs_property_id_doc_date_idx" ON "stock_docs"("property_id", "doc_date");

-- CreateIndex
CREATE INDEX "stock_moves_warehouse_id_item_id_created_at_idx" ON "stock_moves"("warehouse_id", "item_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requests_request_no_key" ON "purchase_requests"("request_no");

-- CreateIndex
CREATE INDEX "purchase_requests_property_id_status_idx" ON "purchase_requests"("property_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_order_no_key" ON "purchase_orders"("order_no");

-- CreateIndex
CREATE INDEX "purchase_orders_property_id_status_idx" ON "purchase_orders"("property_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_invoices_stock_doc_id_key" ON "purchase_invoices"("stock_doc_id");

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_docs" ADD CONSTRAINT "stock_docs_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_docs" ADD CONSTRAINT "stock_docs_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_doc_lines" ADD CONSTRAINT "stock_doc_lines_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "stock_docs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_doc_lines" ADD CONSTRAINT "stock_doc_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "stock_docs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "purchase_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "purchase_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Tồn kho không âm (chặn xuất quá tồn kể cả khi ghi đồng thời)
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_nonneg" CHECK ("qty" >= 0 AND "value" >= 0);
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "po_lines_qty" CHECK ("qty" > 0 AND "received_qty" >= 0 AND "unit_price" >= 0);
