-- Bộ AI phần 4 (13/12/2026): lễ tân AI trên hộp thư khách. Mỗi cuộc trò chuyện có chế độ AI / nhân viên;
-- ai_mode_by trống = theo công tắc lễ tân AI của cơ sở. AI chuyển nhân viên thì ghi lúc nào, lý do gì.
SET lock_timeout = '3s';

-- AlterTable
ALTER TABLE "guest_conversations" ADD COLUMN     "ai_handoff_at" TIMESTAMPTZ(3),
ADD COLUMN     "ai_handoff_reason" TEXT,
ADD COLUMN     "ai_mode" TEXT NOT NULL DEFAULT 'HUMAN',
ADD COLUMN     "ai_mode_by" TEXT;

ALTER TABLE "guest_conversations" ADD CONSTRAINT "guest_conversations_ai_mode_check" CHECK ("ai_mode" IN ('AI', 'HUMAN'));
