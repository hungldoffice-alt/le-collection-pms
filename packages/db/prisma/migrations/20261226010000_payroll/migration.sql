-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'APPROVED', 'PAID', 'CANCELLED');

-- CreateTable
CREATE TABLE "payroll_settings" (
    "id" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" TEXT,

    CONSTRAINT "payroll_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_runs" (
    "id" UUID NOT NULL,
    "property_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "config" JSONB NOT NULL,
    "gross" BIGINT NOT NULL DEFAULT 0,
    "net" BIGINT NOT NULL DEFAULT 0,
    "employer_cost" BIGINT NOT NULL DEFAULT 0,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT NOT NULL,
    "approved_at" TIMESTAMP(3),
    "approved_by" TEXT,
    "gl_entry_id" UUID,
    "paid_at" TIMESTAMP(3),
    "paid_by" TEXT,
    "pay_method" TEXT,
    "pay_gl_entry_id" UUID,
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,

    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_lines" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "contract_id" UUID,
    "department" TEXT NOT NULL,
    "expense_account" TEXT NOT NULL,
    "base_salary" BIGINT NOT NULL DEFAULT 0,
    "insurance_salary" BIGINT NOT NULL DEFAULT 0,
    "std_days" DECIMAL(4,1) NOT NULL,
    "work_days" DECIMAL(4,1) NOT NULL,
    "paid_leave" DECIMAL(4,1) NOT NULL,
    "salary" BIGINT NOT NULL DEFAULT 0,
    "allowances" JSONB NOT NULL DEFAULT '[]',
    "allowance_taxable" BIGINT NOT NULL DEFAULT 0,
    "allowance_exempt" BIGINT NOT NULL DEFAULT 0,
    "ot_hours" DECIMAL(6,1) NOT NULL,
    "ot_pay" BIGINT NOT NULL DEFAULT 0,
    "ot_exempt" BIGINT NOT NULL DEFAULT 0,
    "bonus" BIGINT NOT NULL DEFAULT 0,
    "sc_amount" BIGINT NOT NULL DEFAULT 0,
    "gross" BIGINT NOT NULL DEFAULT 0,
    "emp_si" BIGINT NOT NULL DEFAULT 0,
    "emp_hi" BIGINT NOT NULL DEFAULT 0,
    "emp_ui" BIGINT NOT NULL DEFAULT 0,
    "taxable_income" BIGINT NOT NULL DEFAULT 0,
    "family_deduction" BIGINT NOT NULL DEFAULT 0,
    "assessable" BIGINT NOT NULL DEFAULT 0,
    "pit_method" TEXT NOT NULL DEFAULT 'PROGRESSIVE',
    "pit" BIGINT NOT NULL DEFAULT 0,
    "net" BIGINT NOT NULL DEFAULT 0,
    "er_si" BIGINT NOT NULL DEFAULT 0,
    "er_hi" BIGINT NOT NULL DEFAULT 0,
    "er_ui" BIGINT NOT NULL DEFAULT 0,
    "er_union" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,

    CONSTRAINT "payroll_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payroll_runs_property_id_month_idx" ON "payroll_runs"("property_id", "month");

-- CreateIndex
CREATE INDEX "payroll_lines_employee_id_idx" ON "payroll_lines"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_lines_run_id_employee_id_key" ON "payroll_lines"("run_id", "employee_id");

-- AddForeignKey
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Một bảng lương còn hiệu lực cho mỗi cơ sở mỗi tháng (bảng đã huỷ giữ lại để tra cứu)
CREATE UNIQUE INDEX "payroll_runs_one_live" ON "payroll_runs"("property_id", "month") WHERE "status" <> 'CANCELLED';
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_month_chk" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_amounts_chk" CHECK ("gross" >= 0 AND "net" >= 0 AND "employer_cost" >= 0);
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_amounts_chk" CHECK (
  "base_salary" >= 0 AND "insurance_salary" >= 0 AND "salary" >= 0 AND "allowance_taxable" >= 0 AND "allowance_exempt" >= 0
  AND "ot_pay" >= 0 AND "ot_exempt" >= 0 AND "ot_exempt" <= "ot_pay" AND "bonus" >= 0 AND "sc_amount" >= 0 AND "gross" >= 0
  AND "emp_si" >= 0 AND "emp_hi" >= 0 AND "emp_ui" >= 0 AND "pit" >= 0 AND "net" >= 0
  AND "er_si" >= 0 AND "er_hi" >= 0 AND "er_ui" >= 0 AND "er_union" >= 0
  AND "net" = "gross" - "emp_si" - "emp_hi" - "emp_ui" - "pit");
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_days_chk" CHECK ("std_days" > 0 AND "work_days" >= 0 AND "paid_leave" >= 0 AND "ot_hours" >= 0);
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_pit_method_chk" CHECK ("pit_method" IN ('PROGRESSIVE', 'FLAT10', 'NONE'));
