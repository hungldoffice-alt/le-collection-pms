-- Phase 23: cảnh báo bất thường
CREATE TABLE "security_alerts" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'HIGH',
    "actor" TEXT,
    "property_id" TEXT,
    "title" TEXT NOT NULL,
    "detail" JSONB,
    "dedupe_key" TEXT NOT NULL,
    "audit_log_id" BIGINT,
    "ack_at" TIMESTAMP(3),
    "ack_by" TEXT,
    "ack_note" TEXT,
    CONSTRAINT "security_alerts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "security_alerts_dedupe_key_key" ON "security_alerts"("dedupe_key");
CREATE INDEX "security_alerts_ack_at_created_at_idx" ON "security_alerts"("ack_at", "created_at");

CREATE TABLE "security_scan_cursor" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "last_id" BIGINT NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "security_scan_cursor_pkey" PRIMARY KEY ("id")
);
-- Bắt đầu quét từ nhật ký mới (không dựng cảnh báo cho lịch sử cũ)
INSERT INTO "security_scan_cursor" ("id", "last_id", "updated_at") SELECT 1, COALESCE(MAX("id"), 0), CURRENT_TIMESTAMP FROM "audit_logs";

-- Tra nhật ký theo người thao tác (đăng nhập lạ, đếm huỷ / hoàn trong ca)
CREATE INDEX "audit_logs_actor_action_at_idx" ON "audit_logs"("actor", "action", "at");
