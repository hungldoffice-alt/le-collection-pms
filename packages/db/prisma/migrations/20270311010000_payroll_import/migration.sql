-- 15/12/2026: nhập bảng lương từ file Excel của công ty (giữ nguyên số liệu), thêm khoản lương ngày lễ, cộng bù, trừ tạm ứng, làm tròn
ALTER TABLE "payroll_runs" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'COMPUTED';
ALTER TABLE "payroll_runs" ADD COLUMN "source_file" TEXT;

ALTER TABLE "payroll_lines" ADD COLUMN "holiday_days" DECIMAL(4,1) NOT NULL DEFAULT 0;
ALTER TABLE "payroll_lines" ADD COLUMN "holiday_pay" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "payroll_lines" ADD COLUMN "adjustment" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "payroll_lines" ADD COLUMN "advance" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "payroll_lines" ADD COLUMN "rounding" BIGINT NOT NULL DEFAULT 0;

-- công nhật: lương theo đơn giá một công (DAILY) thay vì lương tháng chia công chuẩn (MONTHLY)
ALTER TABLE "employment_contracts" ADD COLUMN "pay_basis" TEXT NOT NULL DEFAULT 'MONTHLY';

-- thực lĩnh = tổng thu nhập − BH − thuế − tạm ứng + cộng bù + làm tròn
ALTER TABLE "payroll_lines" DROP CONSTRAINT "payroll_lines_amounts_chk";
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_amounts_chk" CHECK (
  "base_salary" >= 0 AND "insurance_salary" >= 0 AND "salary" >= 0 AND "allowance_taxable" >= 0 AND "allowance_exempt" >= 0
  AND "ot_pay" >= 0 AND "ot_exempt" >= 0 AND "ot_exempt" <= "ot_pay" AND "bonus" >= 0 AND "sc_amount" >= 0 AND "gross" >= 0
  AND "holiday_pay" >= 0 AND "advance" >= 0
  AND "emp_si" >= 0 AND "emp_hi" >= 0 AND "emp_ui" >= 0 AND "pit" >= 0 AND "net" >= 0
  AND "er_si" >= 0 AND "er_hi" >= 0 AND "er_ui" >= 0 AND "er_union" >= 0
  AND "net" = "gross" - "emp_si" - "emp_hi" - "emp_ui" - "pit" - "advance" + "adjustment" + "rounding");
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_source_chk" CHECK ("source" IN ('COMPUTED', 'IMPORT'));
ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_pay_basis_chk" CHECK ("pay_basis" IN ('MONTHLY', 'DAILY'));
