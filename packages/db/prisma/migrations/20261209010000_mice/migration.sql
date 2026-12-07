-- CreateEnum
CREATE TYPE "FunctionSetup" AS ENUM ('THEATRE', 'CLASSROOM', 'BANQUET', 'U_SHAPE', 'BOARDROOM', 'COCKTAIL');

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('INQUIRY', 'TENTATIVE', 'DEFINITE', 'COMPLETED', 'CANCELLED', 'LOST');

-- CreateEnum
CREATE TYPE "BeoCategory" AS ENUM ('FOOD', 'BEVERAGE', 'ALCOHOL', 'ROOM_RENTAL', 'AV', 'DECOR', 'OTHER');

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "event_id" UUID;

-- CreateTable
CREATE TABLE "function_spaces" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "area_m2" INTEGER,
    "capacity" JSONB NOT NULL,
    "half_day_rate" BIGINT NOT NULL DEFAULT 0,
    "full_day_rate" BIGINT NOT NULL DEFAULT 0,
    "outdoor" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "function_spaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'MEETING',
    "status" "EventStatus" NOT NULL DEFAULT 'INQUIRY',
    "agent_id" UUID,
    "contact_name" TEXT NOT NULL,
    "contact_phone" TEXT,
    "contact_email" TEXT,
    "pax" INTEGER NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "option_date" DATE,
    "block_cutoff" DATE,
    "deposit_required" BIGINT NOT NULL DEFAULT 0,
    "folio_id" UUID,
    "beo_version" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "lost_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_sessions" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "space_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "setup" "FunctionSetup" NOT NULL,
    "pax" INTEGER NOT NULL,
    "holds_space" BOOLEAN NOT NULL DEFAULT false,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,

    CONSTRAINT "event_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_items" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "category" "BeoCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" BIGINT NOT NULL,
    "note" TEXT,
    "folio_line_id" UUID,

    CONSTRAINT "event_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_room_blocks" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "room_type_id" UUID NOT NULL,
    "night" DATE NOT NULL,
    "rooms" INTEGER NOT NULL,
    "rate" BIGINT NOT NULL,

    CONSTRAINT "event_room_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "beo_versions" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "issued_by" TEXT NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "beo_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "function_spaces_property_id_code_key" ON "function_spaces"("property_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "events_code_key" ON "events"("code");

-- CreateIndex
CREATE UNIQUE INDEX "events_folio_id_key" ON "events"("folio_id");

-- CreateIndex
CREATE INDEX "events_property_id_start_date_idx" ON "events"("property_id", "start_date");

-- CreateIndex
CREATE INDEX "events_status_idx" ON "events"("status");

-- CreateIndex
CREATE INDEX "event_sessions_event_id_idx" ON "event_sessions"("event_id");

-- CreateIndex
CREATE INDEX "event_sessions_space_id_starts_at_idx" ON "event_sessions"("space_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "event_items_folio_line_id_key" ON "event_items"("folio_line_id");

-- CreateIndex
CREATE INDEX "event_items_session_id_idx" ON "event_items"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "event_room_blocks_event_id_room_type_id_night_key" ON "event_room_blocks"("event_id", "room_type_id", "night");

-- CreateIndex
CREATE UNIQUE INDEX "beo_versions_event_id_version_key" ON "beo_versions"("event_id", "version");

-- CreateIndex
CREATE INDEX "reservations_event_id_idx" ON "reservations"("event_id");

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "function_spaces" ADD CONSTRAINT "function_spaces_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "sales_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_folio_id_fkey" FOREIGN KEY ("folio_id") REFERENCES "folios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_sessions" ADD CONSTRAINT "event_sessions_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_sessions" ADD CONSTRAINT "event_sessions_space_id_fkey" FOREIGN KEY ("space_id") REFERENCES "function_spaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_items" ADD CONSTRAINT "event_items_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "event_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_room_blocks" ADD CONSTRAINT "event_room_blocks_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_room_blocks" ADD CONSTRAINT "event_room_blocks_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "beo_versions" ADD CONSTRAINT "beo_versions_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Ràng buộc nghiệp vụ MICE
ALTER TABLE "function_spaces" ADD CONSTRAINT "function_space_rates_ok" CHECK ("half_day_rate" >= 0 AND "full_day_rate" >= 0);
ALTER TABLE "events" ADD CONSTRAINT "event_dates_ok" CHECK ("start_date" <= "end_date" AND "pax" > 0 AND "deposit_required" >= 0);
ALTER TABLE "event_sessions" ADD CONSTRAINT "event_session_ok" CHECK ("starts_at" < "ends_at" AND "pax" > 0 AND NOT ("holds_space" AND "cancelled"));
ALTER TABLE "event_items" ADD CONSTRAINT "event_item_ok" CHECK ("quantity" > 0 AND "unit_price" >= 0);
ALTER TABLE "event_room_blocks" ADD CONSTRAINT "event_block_ok" CHECK ("rooms" >= 0 AND "rate" >= 0);

-- Chống trùng lịch: một không gian không thể có hai buổi đang giữ chỗ chồng giờ nhau.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "event_sessions" ADD CONSTRAINT "event_session_no_overlap"
  EXCLUDE USING gist ("space_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("holds_space");
