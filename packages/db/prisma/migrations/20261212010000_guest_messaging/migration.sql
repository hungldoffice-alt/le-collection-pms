-- Tin nhắn khách (Zalo ZNS, WhatsApp, email) trước khi đến và sau khi đi, khảo sát sau lưu trú
-- CreateEnum
CREATE TYPE "MessageChannel" AS ENUM ('ZNS', 'WHATSAPP', 'EMAIL');

-- CreateEnum
CREATE TYPE "MessageKind" AS ENUM ('PRE_ARRIVAL', 'POST_STAY');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "message_templates" (
    "id" UUID NOT NULL,
    "kind" "MessageKind" NOT NULL,
    "channel" "MessageChannel" NOT NULL,
    "property_id" TEXT NOT NULL DEFAULT '*',
    "language" TEXT NOT NULL DEFAULT 'vi',
    "provider_template" TEXT,
    "subject" TEXT,
    "body" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" TEXT,

    CONSTRAINT "message_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_messages" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "kind" "MessageKind" NOT NULL,
    "channel" "MessageChannel" NOT NULL,
    "recipient" TEXT,
    "language" TEXT NOT NULL DEFAULT 'vi',
    "status" "MessageStatus" NOT NULL DEFAULT 'QUEUED',
    "provider_id" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "scheduled_for" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_surveys" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "rating" INTEGER,
    "recommend" INTEGER,
    "comment" TEXT,
    "submitted_at" TIMESTAMP(3),
    "needs_attention" BOOLEAN NOT NULL DEFAULT false,
    "handled_at" TIMESTAMP(3),
    "handled_by" TEXT,
    "handle_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stay_surveys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zalo_tokens" (
    "id" TEXT NOT NULL DEFAULT 'oa',
    "access_token" TEXT NOT NULL,
    "refresh_token" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "zalo_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "message_templates_kind_channel_property_id_language_key" ON "message_templates"("kind", "channel", "property_id", "language");

-- CreateIndex
CREATE INDEX "guest_messages_status_scheduled_for_idx" ON "guest_messages"("status", "scheduled_for");

-- CreateIndex
CREATE INDEX "guest_messages_property_id_created_at_idx" ON "guest_messages"("property_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "guest_messages_reservation_id_kind_channel_key" ON "guest_messages"("reservation_id", "kind", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "stay_surveys_reservation_id_key" ON "stay_surveys"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "stay_surveys_token_key" ON "stay_surveys"("token");

-- CreateIndex
CREATE INDEX "stay_surveys_property_id_submitted_at_idx" ON "stay_surveys"("property_id", "submitted_at");

-- AddForeignKey
ALTER TABLE "guest_messages" ADD CONSTRAINT "guest_messages_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_surveys" ADD CONSTRAINT "stay_surveys_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ràng buộc nghiệp vụ
ALTER TABLE "stay_surveys" ADD CONSTRAINT "stay_surveys_rating_range" CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 5);
ALTER TABLE "stay_surveys" ADD CONSTRAINT "stay_surveys_recommend_range" CHECK ("recommend" IS NULL OR "recommend" BETWEEN 0 AND 10);
ALTER TABLE "message_templates" ADD CONSTRAINT "message_templates_language" CHECK ("language" IN ('vi', 'en'));

-- Mẫu tin mặc định toàn chuỗi. Email bật sẵn; ZNS và WhatsApp tắt cho tới khi điền mã mẫu đã được Zalo/Meta duyệt.
INSERT INTO "message_templates" ("id", "kind", "channel", "property_id", "language", "subject", "body", "is_active", "updated_at") VALUES
(gen_random_uuid(), 'PRE_ARRIVAL', 'EMAIL', '*', 'vi', 'Le Collection chờ đón {{guest_name}} ngày {{check_in}}',
'Kính chào {{guest_name}},

{{property_name}} rất vui được đón quý khách:
- Mã đặt phòng: {{reservation_code}}
- Nhận phòng: {{check_in}} từ 14:00
- Trả phòng: {{check_out}} trước 12:00 ({{nights}} đêm, {{room_type}})

Quý khách cần đưa đón sân bay, đặt spa hay bữa tối, vui lòng trả lời email này hoặc gọi {{hotline}}.

Hẹn gặp quý khách tại Phú Quốc,
Le Collection', true, now()),
(gen_random_uuid(), 'PRE_ARRIVAL', 'EMAIL', '*', 'en', 'We look forward to welcoming you on {{check_in}}',
'Dear {{guest_name}},

{{property_name}} is delighted to welcome you:
- Booking reference: {{reservation_code}}
- Check-in: {{check_in}} from 2 pm
- Check-out: {{check_out}} by noon ({{nights}} nights, {{room_type}})

For airport transfers, spa or dinner reservations, simply reply to this email or call {{hotline}}.

See you soon in Phu Quoc,
Le Collection', true, now()),
(gen_random_uuid(), 'POST_STAY', 'EMAIL', '*', 'vi', 'Cảm ơn {{guest_name}} đã lưu trú tại {{property_name}}',
'Kính chào {{guest_name}},

Cảm ơn quý khách đã chọn {{property_name}} ({{check_in}} – {{check_out}}).
Chúng tôi rất mong nghe cảm nhận của quý khách, chỉ mất một phút:
{{survey_url}}

Hẹn gặp lại quý khách,
Le Collection', true, now()),
(gen_random_uuid(), 'POST_STAY', 'EMAIL', '*', 'en', 'Thank you for staying at {{property_name}}',
'Dear {{guest_name}},

Thank you for choosing {{property_name}} ({{check_in}} – {{check_out}}).
We would love to hear about your stay. It takes one minute:
{{survey_url}}

We hope to welcome you back,
Le Collection', true, now()),
(gen_random_uuid(), 'PRE_ARRIVAL', 'ZNS', '*', 'vi', NULL, NULL, false, now()),
(gen_random_uuid(), 'POST_STAY', 'ZNS', '*', 'vi', NULL, NULL, false, now()),
(gen_random_uuid(), 'PRE_ARRIVAL', 'WHATSAPP', '*', 'en', NULL, NULL, false, now()),
(gen_random_uuid(), 'POST_STAY', 'WHATSAPP', '*', 'en', NULL, NULL, false, now());
