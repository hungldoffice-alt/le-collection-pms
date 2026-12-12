-- Phát thông báo ra loa: máy loa ghép bằng mã 6 số (không đăng nhập tài khoản nhân viên), thông báo gõ tay / hẹn giờ / khẩn,
-- đọc tự động việc mới theo từng loại (mặc định tắt), nhật ký loa nào đã nhận và đã đọc.
SET lock_timeout = '3s';

-- CreateEnum
CREATE TYPE "AnnouncementDepartment" AS ENUM ('ALL', 'FRONT_OFFICE', 'HOUSEKEEPING', 'KITCHEN', 'ENGINEERING');

-- CreateEnum
CREATE TYPE "AnnouncementKind" AS ENUM ('MANUAL', 'AUTO');

-- CreateEnum
CREATE TYPE "AnnouncementStatus" AS ENUM ('SCHEDULED', 'SENT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SpeakerArea" AS ENUM ('STAFF', 'GUEST');

-- CreateTable
CREATE TABLE "announcement_speakers" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "area" "SpeakerArea" NOT NULL DEFAULT 'STAFF',
    "departments" "AnnouncementDepartment"[],
    "secret_hash" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "paired_by" TEXT NOT NULL,
    "paired_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3),
    "voice_name" TEXT,
    "voice_ok" BOOLEAN,
    "user_agent" TEXT,
    "revoked_by" TEXT,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "announcement_speakers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "speaker_pair_requests" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "secret_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "user_agent" TEXT,
    "claimed_at" TIMESTAMP(3),
    "speaker_id" UUID,

    CONSTRAINT "speaker_pair_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "kind" "AnnouncementKind" NOT NULL DEFAULT 'MANUAL',
    "auto_type" TEXT,
    "department" "AnnouncementDepartment" NOT NULL,
    "text" TEXT NOT NULL,
    "public_text" TEXT,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "repeat_count" INTEGER NOT NULL DEFAULT 1,
    "status" "AnnouncementStatus" NOT NULL DEFAULT 'SENT',
    "scheduled_at" TIMESTAMP(3),
    "sent_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_by" TEXT,
    "cancelled_at" TIMESTAMP(3),

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_deliveries" (
    "id" UUID NOT NULL,
    "announcement_id" UUID NOT NULL,
    "speaker_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_at" TIMESTAMP(3),
    "played_at" TIMESTAMP(3),

    CONSTRAINT "announcement_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voice_auto_rules" (
    "property_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "voice_auto_rules_pkey" PRIMARY KEY ("property_id","type")
);

-- CreateIndex
CREATE INDEX "announcement_speakers_property_id_is_active_idx" ON "announcement_speakers"("property_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "speaker_pair_requests_speaker_id_key" ON "speaker_pair_requests"("speaker_id");

-- CreateIndex
CREATE INDEX "speaker_pair_requests_code_claimed_at_idx" ON "speaker_pair_requests"("code", "claimed_at");

-- CreateIndex
CREATE INDEX "announcements_property_id_created_at_idx" ON "announcements"("property_id", "created_at");

-- CreateIndex
CREATE INDEX "announcements_status_scheduled_at_idx" ON "announcements"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "announcement_deliveries_speaker_id_received_at_idx" ON "announcement_deliveries"("speaker_id", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "announcement_deliveries_announcement_id_speaker_id_key" ON "announcement_deliveries"("announcement_id", "speaker_id");

-- AddForeignKey
ALTER TABLE "speaker_pair_requests" ADD CONSTRAINT "speaker_pair_requests_speaker_id_fkey" FOREIGN KEY ("speaker_id") REFERENCES "announcement_speakers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_deliveries" ADD CONSTRAINT "announcement_deliveries_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_deliveries" ADD CONSTRAINT "announcement_deliveries_speaker_id_fkey" FOREIGN KEY ("speaker_id") REFERENCES "announcement_speakers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ràng buộc dữ liệu
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_text_chk" CHECK (char_length(btrim(text)) BETWEEN 1 AND 300 AND (public_text IS NULL OR char_length(btrim(public_text)) BETWEEN 1 AND 300));
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_repeat_chk" CHECK (repeat_count BETWEEN 1 AND 3);
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_status_chk" CHECK ((status <> 'SENT' OR sent_at IS NOT NULL) AND (status <> 'SCHEDULED' OR scheduled_at IS NOT NULL) AND (status <> 'CANCELLED' OR cancelled_at IS NOT NULL));
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_auto_chk" CHECK ((kind = 'AUTO') = (auto_type IS NOT NULL) AND (kind = 'MANUAL' OR public_text IS NULL));
ALTER TABLE "announcement_speakers" ADD CONSTRAINT "announcement_speakers_dept_chk" CHECK (cardinality(departments) >= 1 AND char_length(btrim(name)) BETWEEN 1 AND 60);
ALTER TABLE "speaker_pair_requests" ADD CONSTRAINT "speaker_pair_requests_code_chk" CHECK (code ~ '^[0-9]{6}$' AND expires_at > created_at);

-- Nhật ký thông báo: không xoá, không sửa nội dung / người gửi / bộ phận sau khi tạo (chỉ đổi trạng thái gửi, huỷ hẹn giờ)
CREATE OR REPLACE FUNCTION announcements_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ANNOUNCEMENT_IMMUTABLE: không xoá được nhật ký thông báo';
  END IF;
  IF NEW.text IS DISTINCT FROM OLD.text OR NEW.public_text IS DISTINCT FROM OLD.public_text OR NEW.department IS DISTINCT FROM OLD.department
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.property_id IS DISTINCT FROM OLD.property_id OR NEW.urgent IS DISTINCT FROM OLD.urgent OR NEW.repeat_count IS DISTINCT FROM OLD.repeat_count THEN
    RAISE EXCEPTION 'ANNOUNCEMENT_IMMUTABLE: không sửa được nội dung thông báo đã tạo';
  END IF;
  IF OLD.status <> 'SCHEDULED' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'ANNOUNCEMENT_IMMUTABLE: thông báo đã phát hoặc đã huỷ';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER announcements_guard BEFORE UPDATE OR DELETE ON "announcements" FOR EACH ROW EXECUTE FUNCTION announcements_guard();
