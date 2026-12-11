-- Báo cáo gửi email định kỳ theo người dùng
CREATE TYPE "ReportFrequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');
CREATE TYPE "ReportPeriod" AS ENUM ('PREV_DAY', 'LAST_7_DAYS', 'MONTH_TO_DATE', 'PREV_MONTH', 'NEXT_30_DAYS');

CREATE TABLE "report_schedules" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "report_key" TEXT NOT NULL,
    "property_id" TEXT,
    "frequency" "ReportFrequency" NOT NULL DEFAULT 'DAILY',
    "weekday" INTEGER,
    "month_day" INTEGER,
    "hour" INTEGER NOT NULL DEFAULT 7,
    "period" "ReportPeriod" NOT NULL DEFAULT 'PREV_DAY',
    "email" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_sent_on" DATE,
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "report_schedules_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "report_schedules_user_id_idx" ON "report_schedules"("user_id");

ALTER TABLE "report_schedules" ADD CONSTRAINT "report_schedules_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
