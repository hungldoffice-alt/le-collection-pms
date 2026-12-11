-- CreateEnum
CREATE TYPE "ContractType" AS ENUM ('PROBATION', 'FIXED_TERM', 'INDEFINITE', 'SEASONAL');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('ACTIVE', 'ENDED');

-- CreateEnum
CREATE TYPE "RosterKind" AS ENUM ('SHIFT', 'OFF');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LEAVE', 'OFF');

-- CreateEnum
CREATE TYPE "LeaveStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'HR';

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "address" TEXT,
ADD COLUMN     "bank_account" TEXT,
ADD COLUMN     "bank_name" TEXT,
ADD COLUMN     "birth_date" DATE,
ADD COLUMN     "dependents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "gender" TEXT,
ADD COLUMN     "id_issued_on" DATE,
ADD COLUMN     "id_number" TEXT,
ADD COLUMN     "insurance_no" TEXT,
ADD COLUMN     "tax_code" TEXT;

-- CreateTable
CREATE TABLE "employment_contracts" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "contract_no" TEXT NOT NULL,
    "type" "ContractType" NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "base_salary" BIGINT NOT NULL,
    "insurance_salary" BIGINT NOT NULL,
    "allowances" JSONB NOT NULL DEFAULT '[]',
    "work_days_per_month" INTEGER NOT NULL DEFAULT 26,
    "status" "ContractStatus" NOT NULL DEFAULT 'ACTIVE',
    "note" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employment_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shifts" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "break_minutes" INTEGER NOT NULL DEFAULT 0,
    "work_days" DECIMAL(3,1) NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roster_entries" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" "RosterKind" NOT NULL DEFAULT 'SHIFT',
    "shift_id" UUID,
    "note" TEXT,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roster_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "AttendanceStatus" NOT NULL DEFAULT 'PRESENT',
    "check_in" TIMESTAMP(3),
    "check_out" TIMESTAMP(3),
    "worked_minutes" INTEGER NOT NULL DEFAULT 0,
    "late_minutes" INTEGER NOT NULL DEFAULT 0,
    "early_minutes" INTEGER NOT NULL DEFAULT 0,
    "ot_minutes" INTEGER NOT NULL DEFAULT 0,
    "work_days" DECIMAL(3,1) NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "note" TEXT,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timesheet_periods" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "locked_at" TIMESTAMP(3),
    "locked_by" TEXT,

    CONSTRAINT "timesheet_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_types" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "paid" BOOLEAN NOT NULL,
    "annual_quota" DECIMAL(4,1),
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "leave_types_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "leave_requests" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "type_code" TEXT NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "half_day" BOOLEAN NOT NULL DEFAULT false,
    "days" DECIMAL(4,1) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "LeaveStatus" NOT NULL DEFAULT 'SUBMITTED',
    "requested_by" TEXT NOT NULL,
    "decided_by" TEXT,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "employment_contracts_contract_no_key" ON "employment_contracts"("contract_no");

-- CreateIndex
CREATE INDEX "employment_contracts_employee_id_status_idx" ON "employment_contracts"("employee_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "shifts_property_id_code_key" ON "shifts"("property_id", "code");

-- CreateIndex
CREATE INDEX "roster_entries_date_idx" ON "roster_entries"("date");

-- CreateIndex
CREATE UNIQUE INDEX "roster_entries_employee_id_date_key" ON "roster_entries"("employee_id", "date");

-- CreateIndex
CREATE INDEX "attendance_property_id_date_idx" ON "attendance"("property_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_employee_id_date_key" ON "attendance"("employee_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "timesheet_periods_property_id_month_key" ON "timesheet_periods"("property_id", "month");

-- CreateIndex
CREATE INDEX "leave_requests_employee_id_from_date_idx" ON "leave_requests"("employee_id", "from_date");

-- AddForeignKey
ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roster_entries" ADD CONSTRAINT "roster_entries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roster_entries" ADD CONSTRAINT "roster_entries_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_type_code_fkey" FOREIGN KEY ("type_code") REFERENCES "leave_types"("code") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Guardrails
ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_salary_check" CHECK ("base_salary" >= 0 AND "insurance_salary" >= 0 AND "work_days_per_month" BETWEEN 1 AND 31);
ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_dates_check" CHECK ("end_date" IS NULL OR "end_date" >= "start_date");
CREATE UNIQUE INDEX "employment_contracts_one_active" ON "employment_contracts"("employee_id") WHERE "status" = 'ACTIVE';
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_time_check" CHECK ("start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "end_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "break_minutes" >= 0 AND "work_days" > 0);
ALTER TABLE "roster_entries" ADD CONSTRAINT "roster_entries_shift_check" CHECK (("kind" = 'SHIFT') = ("shift_id" IS NOT NULL));
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_minutes_check" CHECK ("worked_minutes" >= 0 AND "late_minutes" >= 0 AND "early_minutes" >= 0 AND "ot_minutes" >= 0 AND "work_days" >= 0 AND ("check_out" IS NULL OR "check_in" IS NULL OR "check_out" > "check_in"));
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_days_check" CHECK ("to_date" >= "from_date" AND "days" > 0 AND (NOT "half_day" OR "from_date" = "to_date"));
ALTER TABLE "employees" ADD CONSTRAINT "employees_dependents_check" CHECK ("dependents" BETWEEN 0 AND 20);

-- Loại nghỉ mặc định (Bộ luật Lao động 2019)
INSERT INTO "leave_types" ("code", "name", "paid", "annual_quota") VALUES
  ('AL', 'Phép năm', true, 12),
  ('PL', 'Việc riêng có lương (cưới, tang)', true, NULL),
  ('SL', 'Ốm đau (BHXH chi trả)', false, NULL),
  ('ML', 'Thai sản (BHXH chi trả)', false, NULL),
  ('UL', 'Không lương', false, NULL),
  ('HOL', 'Nghỉ lễ, Tết có lương', true, NULL);
