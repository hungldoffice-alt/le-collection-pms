-- QR concierge trong phòng: mã QR mỗi phòng, yêu cầu của khách, đánh giá giữa kỳ lưu trú
-- CreateEnum
CREATE TYPE "GuestRequestKind" AS ENUM ('HOUSEKEEPING', 'MAINTENANCE', 'FNB', 'SPA', 'FRONT_DESK');

-- CreateEnum
CREATE TYPE "GuestRequestStatus" AS ENUM ('NEW', 'ACKNOWLEDGED', 'DONE', 'CANCELLED');

-- AlterTable
ALTER TABLE "rooms" ADD COLUMN     "qr_token" TEXT NOT NULL DEFAULT substr(md5(random()::text || clock_timestamp()::text), 1, 20);

-- CreateTable
CREATE TABLE "guest_requests" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "room_id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "kind" "GuestRequestKind" NOT NULL,
    "preset" TEXT,
    "message" TEXT,
    "preferred_time" TEXT,
    "language" TEXT NOT NULL DEFAULT 'vi',
    "status" "GuestRequestStatus" NOT NULL DEFAULT 'NEW',
    "staff_note" TEXT,
    "acknowledged_at" TIMESTAMP(3),
    "acknowledged_by" TEXT,
    "done_at" TIMESTAMP(3),
    "done_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_feedback" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "room_number" TEXT NOT NULL,
    "business_date" DATE NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "needs_attention" BOOLEAN NOT NULL DEFAULT false,
    "handled_at" TIMESTAMP(3),
    "handled_by" TEXT,
    "handle_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stay_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guest_requests_property_id_status_created_at_idx" ON "guest_requests"("property_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "guest_requests_reservation_id_idx" ON "guest_requests"("reservation_id");

-- CreateIndex
CREATE INDEX "stay_feedback_property_id_needs_attention_idx" ON "stay_feedback"("property_id", "needs_attention");

-- CreateIndex
CREATE UNIQUE INDEX "stay_feedback_reservation_id_business_date_key" ON "stay_feedback"("reservation_id", "business_date");

-- CreateIndex
CREATE UNIQUE INDEX "rooms_qr_token_key" ON "rooms"("qr_token");

-- AddForeignKey
ALTER TABLE "guest_requests" ADD CONSTRAINT "guest_requests_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_requests" ADD CONSTRAINT "guest_requests_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_feedback" ADD CONSTRAINT "stay_feedback_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ràng buộc nghiệp vụ
ALTER TABLE "stay_feedback" ADD CONSTRAINT "stay_feedback_rating_range" CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "guest_requests" ADD CONSTRAINT "guest_requests_preferred_time_fmt" CHECK ("preferred_time" IS NULL OR "preferred_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
