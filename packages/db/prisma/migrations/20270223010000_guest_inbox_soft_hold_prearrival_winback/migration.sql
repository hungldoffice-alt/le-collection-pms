-- Phase 165–168: hộp thư khách hợp nhất (Zalo OA, WhatsApp, chat web), giữ phòng 15 phút kèm cọc VietQR, nhận phòng trước, mời khách quay lại
SET lock_timeout = '3s';

-- CreateEnum
CREATE TYPE "ConvoChannel" AS ENUM ('ZALO', 'WHATSAPP', 'WEBCHAT');

-- AlterEnum
ALTER TYPE "MessageKind" ADD VALUE 'PREARRIVAL_CHECKIN';
ALTER TYPE "MessageKind" ADD VALUE 'WINBACK_90';
ALTER TYPE "MessageKind" ADD VALUE 'WINBACK_180';

-- AlterTable
ALTER TABLE "guests" ADD COLUMN     "marketing_opt_out_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "stay_occupants" ADD COLUMN     "self_reported" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "guest_conversations" (
    "id" UUID NOT NULL,
    "channel" "ConvoChannel" NOT NULL,
    "external_id" TEXT NOT NULL,
    "property_id" TEXT,
    "display_name" TEXT,
    "phone_e164" TEXT,
    "email" TEXT,
    "language" TEXT NOT NULL DEFAULT 'vi',
    "guest_id" UUID,
    "linked_by" TEXT,
    "linked_at" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assigned_to" TEXT,
    "unread" INTEGER NOT NULL DEFAULT 0,
    "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_inbound_at" TIMESTAMP(3),
    "opt_out_at" TIMESTAMP(3),
    "consent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_conversation_messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "direction" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "provider_message_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "error" TEXT,
    "sent_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_conversation_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "soft_holds" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "conversation_id" UUID,
    "payment_request_id" UUID,
    "payment_ref" TEXT,
    "deposit" BIGINT NOT NULL,
    "total" BIGINT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "converted_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),
    "closed_by" TEXT,
    "close_reason" TEXT,

    CONSTRAINT "soft_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prearrival_checkins" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "opened_at" TIMESTAMP(3),
    "submitted_at" TIMESTAMP(3),
    "submit_count" INTEGER NOT NULL DEFAULT 0,
    "occupants" INTEGER NOT NULL DEFAULT 0,
    "eta" TEXT,
    "arrival_flight" TEXT,
    "pickup" BOOLEAN NOT NULL DEFAULT false,
    "transfer_job_id" UUID,
    "spa_requests" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "reviewed_by" TEXT,
    "created_by" TEXT NOT NULL DEFAULT 'system',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prearrival_checkins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "winback_settings" (
    "property_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "promotion_id" UUID,
    "valid_days" INTEGER NOT NULL DEFAULT 60,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "winback_settings_pkey" PRIMARY KEY ("property_id")
);

-- CreateTable
CREATE TABLE "winback_offers" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "guest_id" UUID NOT NULL,
    "anchor_reservation_id" UUID NOT NULL,
    "window" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "promotion_id" UUID NOT NULL,
    "valid_until" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "redeemed_reservation_id" UUID,
    "redeemed_property_id" TEXT,
    "redeemed_at" TIMESTAMP(3),
    "redeemed_channel" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "winback_offers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guest_conversations_status_last_message_at_idx" ON "guest_conversations"("status", "last_message_at");

-- CreateIndex
CREATE INDEX "guest_conversations_property_id_last_message_at_idx" ON "guest_conversations"("property_id", "last_message_at");

-- CreateIndex
CREATE INDEX "guest_conversations_guest_id_idx" ON "guest_conversations"("guest_id");

-- CreateIndex
CREATE UNIQUE INDEX "guest_conversations_channel_external_id_key" ON "guest_conversations"("channel", "external_id");

-- CreateIndex
CREATE INDEX "guest_conversation_messages_conversation_id_created_at_idx" ON "guest_conversation_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "guest_conversation_messages_conversation_id_provider_messag_key" ON "guest_conversation_messages"("conversation_id", "provider_message_id");

-- CreateIndex
CREATE UNIQUE INDEX "soft_holds_reservation_id_key" ON "soft_holds"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "soft_holds_payment_request_id_key" ON "soft_holds"("payment_request_id");

-- CreateIndex
CREATE INDEX "soft_holds_status_expires_at_idx" ON "soft_holds"("status", "expires_at");

-- CreateIndex
CREATE INDEX "soft_holds_property_id_created_at_idx" ON "soft_holds"("property_id", "created_at");

-- CreateIndex
CREATE INDEX "soft_holds_conversation_id_idx" ON "soft_holds"("conversation_id");

-- CreateIndex
CREATE UNIQUE INDEX "prearrival_checkins_reservation_id_key" ON "prearrival_checkins"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "prearrival_checkins_token_key" ON "prearrival_checkins"("token");

-- CreateIndex
CREATE INDEX "prearrival_checkins_property_id_submitted_at_idx" ON "prearrival_checkins"("property_id", "submitted_at");

-- CreateIndex
CREATE UNIQUE INDEX "winback_offers_code_key" ON "winback_offers"("code");

-- CreateIndex
CREATE UNIQUE INDEX "winback_offers_redeemed_reservation_id_key" ON "winback_offers"("redeemed_reservation_id");

-- CreateIndex
CREATE INDEX "winback_offers_property_id_created_at_idx" ON "winback_offers"("property_id", "created_at");

-- CreateIndex
CREATE INDEX "winback_offers_status_valid_until_idx" ON "winback_offers"("status", "valid_until");

-- CreateIndex
CREATE UNIQUE INDEX "winback_offers_guest_id_window_anchor_reservation_id_key" ON "winback_offers"("guest_id", "window", "anchor_reservation_id");

-- AddForeignKey
ALTER TABLE "guest_conversations" ADD CONSTRAINT "guest_conversations_guest_id_fkey" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_conversation_messages" ADD CONSTRAINT "guest_conversation_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "guest_conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "soft_holds" ADD CONSTRAINT "soft_holds_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "soft_holds" ADD CONSTRAINT "soft_holds_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "guest_conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prearrival_checkins" ADD CONSTRAINT "prearrival_checkins_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "winback_settings" ADD CONSTRAINT "winback_settings_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "winback_settings" ADD CONSTRAINT "winback_settings_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "rate_promotions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "winback_offers" ADD CONSTRAINT "winback_offers_guest_id_fkey" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "winback_offers" ADD CONSTRAINT "winback_offers_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "rate_promotions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------- ràng buộc và khoá dữ liệu
ALTER TABLE "guest_conversations" ADD CONSTRAINT "guest_conversations_chk" CHECK ("status" IN ('OPEN', 'WAITING', 'CLOSED') AND "unread" >= 0);
ALTER TABLE "guest_conversation_messages" ADD CONSTRAINT "guest_conversation_messages_chk" CHECK ("direction" IN ('IN', 'OUT', 'NOTE') AND "status" IN ('RECEIVED', 'SENT', 'FAILED', 'NOTE') AND length("body") BETWEEN 1 AND 4000);
-- tin chỉ thêm: không xoá, không sửa nội dung (trừ ẩn danh theo yêu cầu của khách); tin gửi đi được cập nhật trạng thái gửi
CREATE OR REPLACE FUNCTION guest_conversation_messages_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'APPEND_ONLY: tin nhắn khách không xoá'; END IF;
  IF NEW.conversation_id <> OLD.conversation_id OR NEW.direction <> OLD.direction OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'APPEND_ONLY: tin nhắn khách không sửa';
  END IF;
  IF NEW.body <> OLD.body AND NEW.body <> '[đã ẩn danh]' THEN RAISE EXCEPTION 'APPEND_ONLY: nội dung tin nhắn khách không sửa'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER guest_conversation_messages_guard BEFORE UPDATE OR DELETE ON "guest_conversation_messages" FOR EACH ROW EXECUTE FUNCTION guest_conversation_messages_guard();

ALTER TABLE "soft_holds" ADD CONSTRAINT "soft_holds_chk" CHECK ("status" IN ('ACTIVE', 'CONVERTED', 'EXPIRED', 'RELEASED') AND "deposit" > 0 AND "deposit" <= "total" AND ("status" <> 'RELEASED' OR length(coalesce("close_reason", '')) >= 3));
-- giữ phòng đã kết thúc (đã nhận cọc, hết giờ, nhả tay) thì khoá
CREATE OR REPLACE FUNCTION soft_holds_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'APPEND_ONLY: lượt giữ phòng không xoá'; END IF;
  IF OLD.status <> 'ACTIVE' THEN RAISE EXCEPTION 'SOFTHOLD_LOCKED: lượt giữ phòng đã kết thúc'; END IF;
  IF NEW.deposit <> OLD.deposit OR NEW.reservation_id <> OLD.reservation_id OR NEW.created_by <> OLD.created_by THEN RAISE EXCEPTION 'SOFTHOLD_LOCKED: không đổi tiền cọc, đặt phòng của lượt giữ'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER soft_holds_guard BEFORE UPDATE OR DELETE ON "soft_holds" FOR EACH ROW EXECUTE FUNCTION soft_holds_guard();

ALTER TABLE "prearrival_checkins" ADD CONSTRAINT "prearrival_checkins_chk" CHECK ("eta" IS NULL OR "eta" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

ALTER TABLE "winback_settings" ADD CONSTRAINT "winback_settings_chk" CHECK ("valid_days" BETWEEN 30 AND 365 AND (NOT "enabled" OR "promotion_id" IS NOT NULL));
ALTER TABLE "winback_offers" ADD CONSTRAINT "winback_offers_chk" CHECK ("window" IN ('D90', 'D180') AND "status" IN ('ISSUED', 'REDEEMED', 'EXPIRED', 'VOID') AND "code" ~ '^WB[2-9A-HJ-NP-Z]{6}$' AND ("status" <> 'REDEEMED' OR ("redeemed_reservation_id" IS NOT NULL AND "redeemed_at" IS NOT NULL)));
CREATE OR REPLACE FUNCTION winback_offers_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'APPEND_ONLY: mã mời quay lại không xoá'; END IF;
  IF NEW.code <> OLD.code OR NEW.guest_id <> OLD.guest_id OR NEW.window <> OLD.window THEN RAISE EXCEPTION 'WINBACK_LOCKED: không đổi mã, khách của mã'; END IF;
  IF OLD.status IN ('EXPIRED', 'VOID') THEN RAISE EXCEPTION 'WINBACK_LOCKED: mã đã hết hạn / đã huỷ'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER winback_offers_guard BEFORE UPDATE OR DELETE ON "winback_offers" FOR EACH ROW EXECUTE FUNCTION winback_offers_guard();
