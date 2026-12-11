-- CreateEnum
CREATE TYPE "TrainingKind" AS ENUM ('INTERNAL', 'EXTERNAL', 'CERTIFICATE');

-- CreateTable
CREATE TABLE "comp_leave_credits" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "work_date" DATE NOT NULL,
    "days" DECIMAL(3,1) NOT NULL,
    "expires_on" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" TEXT,

    CONSTRAINT "comp_leave_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_records" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "kind" "TrainingKind" NOT NULL DEFAULT 'INTERNAL',
    "title" TEXT NOT NULL,
    "provider" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "hours" DECIMAL(5,1) NOT NULL DEFAULT 0,
    "cost" BIGINT NOT NULL DEFAULT 0,
    "result" TEXT,
    "certificate_no" TEXT,
    "expires_on" DATE,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "training_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "comp_leave_credits_employee_id_work_date_key" ON "comp_leave_credits"("employee_id", "work_date");

-- CreateIndex
CREATE INDEX "training_records_employee_id_idx" ON "training_records"("employee_id");

-- CreateIndex
CREATE INDEX "training_records_expires_on_idx" ON "training_records"("expires_on");

-- AddForeignKey
ALTER TABLE "comp_leave_credits" ADD CONSTRAINT "comp_leave_credits_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_records" ADD CONSTRAINT "training_records_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Loại nghỉ bù: trừ vào ngày nghỉ bù đã cộng
INSERT INTO "leave_types" ("code", "name", "paid", "annual_quota") VALUES ('CL', 'Nghỉ bù', true, NULL) ON CONFLICT ("code") DO NOTHING;
