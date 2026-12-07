-- CreateEnum
CREATE TYPE "EmploymentStatus" AS ENUM ('ACTIVE', 'ON_LEAVE', 'TERMINATED');

-- CreateEnum
CREATE TYPE "ScPeriodStatus" AS ENUM ('DRAFT', 'APPROVED');

-- CreateTable
CREATE TABLE "sc_grades" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "coef_bp" INTEGER NOT NULL,

    CONSTRAINT "sc_grades_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "property_id" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "grade_id" UUID NOT NULL,
    "phone" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "status" "EmploymentStatus" NOT NULL DEFAULT 'ACTIVE',
    "user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sc_periods" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "status" "ScPeriodStatus" NOT NULL DEFAULT 'DRAFT',
    "collected" BIGINT NOT NULL DEFAULT 0,
    "retain_bp" INTEGER NOT NULL DEFAULT 0,
    "pool" BIGINT NOT NULL DEFAULT 0,
    "total_points" BIGINT NOT NULL DEFAULT 0,
    "computed_at" TIMESTAMP(3),
    "approved_at" TIMESTAMP(3),
    "approved_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,

    CONSTRAINT "sc_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sc_entries" (
    "id" UUID NOT NULL,
    "period_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "coef_bp" INTEGER NOT NULL,
    "work_days" DECIMAL(5,1) NOT NULL,
    "kpi_bp" INTEGER NOT NULL DEFAULT 10000,
    "points" BIGINT NOT NULL DEFAULT 0,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,

    CONSTRAINT "sc_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sc_grades_code_key" ON "sc_grades"("code");

-- CreateIndex
CREATE UNIQUE INDEX "employees_code_key" ON "employees"("code");

-- CreateIndex
CREATE UNIQUE INDEX "employees_user_id_key" ON "employees"("user_id");

-- CreateIndex
CREATE INDEX "employees_property_id_status_idx" ON "employees"("property_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sc_periods_property_id_month_key" ON "sc_periods"("property_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "sc_entries_period_id_employee_id_key" ON "sc_entries"("period_id", "employee_id");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "sc_grades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sc_entries" ADD CONSTRAINT "sc_entries_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "sc_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sc_entries" ADD CONSTRAINT "sc_entries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "sc_grades" ADD CONSTRAINT "sc_grade_ok" CHECK ("coef_bp" > 0 AND "coef_bp" <= 100000);
ALTER TABLE "sc_periods" ADD CONSTRAINT "sc_period_ok" CHECK ("month" ~ '^\d{4}-(0[1-9]|1[0-2])$' AND "retain_bp" BETWEEN 0 AND 10000 AND "pool" >= 0);
ALTER TABLE "sc_entries" ADD CONSTRAINT "sc_entry_ok" CHECK ("work_days" >= 0 AND "work_days" <= 31 AND "kpi_bp" BETWEEN 0 AND 20000 AND "amount" >= 0);
