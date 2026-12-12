-- CreateEnum
CREATE TYPE "ForceMajeureStatus" AS ENUM ('ACTIVE', 'ENDED');

-- CreateEnum
CREATE TYPE "ForceMajeureAction" AS ENUM ('WAIVE_FEE', 'DEFER_DEPOSIT', 'DISTRESS_RATE');

-- CreateEnum
CREATE TYPE "AuditExceptionStatus" AS ENUM ('OPEN', 'CLEARED');

-- CreateEnum
CREATE TYPE "WebhookStatus" AS ENUM ('PENDING', 'DELIVERED', 'DEAD');

-- AlterEnum
ALTER TYPE "EmploymentStatus" ADD VALUE 'SUSPENDED';

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "si_enrolled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "night_audits" ADD COLUMN     "exception_count" INTEGER;

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "deposit_credit_until" DATE;

-- CreateTable
CREATE TABLE "force_majeure_events" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "distress_rate" BIGINT,
    "credit_days" INTEGER NOT NULL DEFAULT 365,
    "status" "ForceMajeureStatus" NOT NULL DEFAULT 'ACTIVE',
    "reason" TEXT NOT NULL,
    "declared_by" TEXT NOT NULL,
    "declared_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_by" TEXT,
    "ended_at" TIMESTAMP(3),

    CONSTRAINT "force_majeure_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "force_majeure_actions" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "reservation_id" UUID NOT NULL,
    "action" "ForceMajeureAction" NOT NULL,
    "amount" BIGINT NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "reason" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "force_majeure_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "headcount_budgets" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "approved" INTEGER NOT NULL,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "headcount_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr_alerts" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ref_key" TEXT NOT NULL,
    "employee_id" UUID,
    "department" TEXT,
    "title" TEXT NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ack_by" TEXT,
    "ack_at" TIMESTAMP(3),

    CONSTRAINT "hr_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_exceptions" (
    "id" UUID NOT NULL,
    "night_audit_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "business_date" DATE NOT NULL,
    "rule" TEXT NOT NULL,
    "ref_key" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" TEXT,
    "title" TEXT NOT NULL,
    "amount" BIGINT,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "status" "AuditExceptionStatus" NOT NULL DEFAULT 'OPEN',
    "cleared_by" TEXT,
    "cleared_at" TIMESTAMP(3),
    "clear_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_deliveries" (
    "id" UUID NOT NULL,
    "topic" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "WebhookStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "last_http_status" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "delivered_at" TIMESTAMP(3),
    "replay_count" INTEGER NOT NULL DEFAULT 0,
    "replayed_by" TEXT,

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_keys" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "prefix" TEXT NOT NULL,
    "primary_hash" TEXT NOT NULL,
    "secondary_hash" TEXT,
    "secondary_expires_at" TIMESTAMP(3),
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rotated_at" TIMESTAMP(3),
    "last_used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "force_majeure_events_property_id_status_start_date_idx" ON "force_majeure_events"("property_id", "status", "start_date");

-- CreateIndex
CREATE INDEX "force_majeure_actions_property_id_created_at_idx" ON "force_majeure_actions"("property_id", "created_at");

-- CreateIndex
CREATE INDEX "force_majeure_actions_reservation_id_idx" ON "force_majeure_actions"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "headcount_budgets_property_id_department_key" ON "headcount_budgets"("property_id", "department");

-- CreateIndex
CREATE UNIQUE INDEX "hr_alerts_ref_key_key" ON "hr_alerts"("ref_key");

-- CreateIndex
CREATE INDEX "hr_alerts_property_id_ack_at_idx" ON "hr_alerts"("property_id", "ack_at");

-- CreateIndex
CREATE INDEX "audit_exceptions_property_id_status_business_date_idx" ON "audit_exceptions"("property_id", "status", "business_date");

-- CreateIndex
CREATE UNIQUE INDEX "audit_exceptions_rule_ref_key_key" ON "audit_exceptions"("rule", "ref_key");

-- CreateIndex
CREATE INDEX "webhook_deliveries_status_next_attempt_at_idx" ON "webhook_deliveries"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "webhook_deliveries_topic_created_at_idx" ON "webhook_deliveries"("topic", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_prefix_key" ON "api_keys"("prefix");

-- AddForeignKey
ALTER TABLE "force_majeure_events" ADD CONSTRAINT "force_majeure_events_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "force_majeure_actions" ADD CONSTRAINT "force_majeure_actions_event_fk" FOREIGN KEY ("event_id") REFERENCES "force_majeure_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "force_majeure_actions" ADD CONSTRAINT "force_majeure_actions_reservation_fk" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_exceptions" ADD CONSTRAINT "audit_exceptions_night_audit_fk" FOREIGN KEY ("night_audit_id") REFERENCES "night_audits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Phase 65-68: ràng buộc dữ liệu
ALTER TABLE "force_majeure_events" ADD CONSTRAINT "force_majeure_events_chk" CHECK (
  "end_date" >= "start_date" AND length(btrim("title")) > 0 AND length(btrim("reason")) >= 10
  AND ("distress_rate" IS NULL OR "distress_rate" >= 0) AND "credit_days" BETWEEN 1 AND 730
  AND ("status" = 'ACTIVE' OR ("ended_by" IS NOT NULL AND "ended_at" IS NOT NULL)));
ALTER TABLE "force_majeure_actions" ADD CONSTRAINT "force_majeure_actions_chk" CHECK ("amount" >= 0 AND length(btrim("reason")) >= 10);
ALTER TABLE "headcount_budgets" ADD CONSTRAINT "headcount_budgets_chk" CHECK ("approved" >= 0);
ALTER TABLE "audit_exceptions" ADD CONSTRAINT "audit_exceptions_chk" CHECK ("status" = 'OPEN' OR ("cleared_by" IS NOT NULL AND length(btrim(coalesce("clear_note", ''))) >= 10));
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_chk" CHECK ("attempts" >= 0 AND "url" ~ '^https?://');
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_chk" CHECK (("secondary_hash" IS NULL) = ("secondary_expires_at" IS NULL));
