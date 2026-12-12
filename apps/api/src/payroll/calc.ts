/**
 * Công thức tính lương, thuần (không đọc CSDL) để kiểm thử dễ.
 * Tiền là BigInt VND. Tỷ lệ tính bằng phần vạn (bp): 800 = 8%.
 */

export interface PitBracket {
  upTo: string | null; // trần bậc (VND), null = bậc cuối
  rateBp: number;
}
export interface PayrollConfig {
  personalDeduction: string; // giảm trừ bản thân / tháng
  dependentDeduction: string; // giảm trừ mỗi người phụ thuộc / tháng
  baseSalaryRef: string; // mức lương cơ sở (trần BHXH, BHYT = 20 lần)
  regionMinWage: Record<string, string>; // lương tối thiểu vùng I..IV (trần BHTN = 20 lần)
  propertyRegion: Record<string, string>; // vùng của từng cơ sở, mặc định 'default'
  capMultiple: number;
  employee: { si: number; hi: number; ui: number };
  employer: { si: number; hi: number; ui: number; union: number };
  pit: PitBracket[];
  flatRateBp: number; // khấu trừ 10% với HĐ dưới 3 tháng / thử việc
  flatThreshold: string; // chỉ khấu trừ khi thu nhập từ mức này
  otRateBp: number; // 15000 = 150% lương giờ
  /** phụ cấp làm đêm (22:00–06:00) so với lương giờ ngày thường: 3000 = thêm 30% (Điều 98 BLLĐ). Thiếu = 3000 */
  nightRateBp?: number;
  hoursPerDay: number;
  minPaidDaysForInsurance: number; // nghỉ không lương từ 14 ngày trong tháng thì không đóng BH
  includeSc: boolean; // đưa phí phục vụ đã chia vào phiếu lương (tính thuế, chi cùng lương)
  expenseAccounts: Record<string, string>; // bộ phận -> TK chi phí, 'default' bắt buộc
}

/** Mặc định 2026: NQ 110/2025/UBTVQH15 (giảm trừ, áp dụng từ kỳ tính thuế 2026), biểu thuế 5 bậc theo Luật Thuế TNCN sửa đổi, NĐ 293/2025 (lương tối thiểu vùng). Kế toán cần soát lại. */
export const DEFAULT_CONFIG: PayrollConfig = {
  personalDeduction: '15500000',
  dependentDeduction: '6200000',
  baseSalaryRef: '2340000',
  regionMinWage: { I: '5310000', II: '4730000', III: '4140000', IV: '3700000' },
  propertyRegion: { default: 'II' },
  capMultiple: 20,
  employee: { si: 800, hi: 150, ui: 100 },
  employer: { si: 1750, hi: 300, ui: 100, union: 200 },
  pit: [
    { upTo: '10000000', rateBp: 500 },
    { upTo: '30000000', rateBp: 1000 },
    { upTo: '60000000', rateBp: 2000 },
    { upTo: '100000000', rateBp: 3000 },
    { upTo: null, rateBp: 3500 },
  ],
  flatRateBp: 1000,
  flatThreshold: '2000000',
  otRateBp: 15000,
  hoursPerDay: 8,
  minPaidDaysForInsurance: 14,
  includeSc: true,
  expenseAccounts: { default: '154', ADMIN: '6421' },
};

/** a × bp / 10000, làm tròn nửa lên */
export const pct = (a: bigint, bp: number) => (a * BigInt(bp) + 5000n) / 10000n;
/** a × num / den, làm tròn nửa lên (den > 0) */
export const ratio = (a: bigint, num: number, den: number) => {
  // nhân 10 để giữ một chữ số thập phân của số ngày
  const n = BigInt(Math.round(num * 10));
  const d = BigInt(Math.round(den * 10));
  return (a * n * 2n + d) / (2n * d);
};

export function progressivePit(assessable: bigint, brackets: PitBracket[]) {
  let tax = 0n;
  let lower = 0n;
  for (const b of brackets) {
    if (assessable <= lower) break;
    const upper = b.upTo === null ? assessable : BigInt(b.upTo);
    const slice = (assessable < upper ? assessable : upper) - lower;
    if (slice > 0n) tax += pct(slice, b.rateBp);
    lower = upper;
  }
  return tax;
}

export interface LineInput {
  contractType: 'PROBATION' | 'FIXED_TERM' | 'INDEFINITE' | 'SEASONAL' | null;
  baseSalary: bigint;
  insuranceSalary: bigint;
  stdDays: number;
  workDays: number;
  paidLeave: number;
  otHours: number;
  /** giờ làm đêm đã được quản lý duyệt */
  nightHours?: number;
  allowances: { code: string; name: string; amount: bigint; taxable: boolean }[];
  bonus: bigint;
  scAmount: bigint;
  dependents: number;
  region: string;
}

export function computeLine(i: LineInput, c: PayrollConfig) {
  const paidDays = Math.min(i.workDays + i.paidLeave, i.stdDays);
  const salary = i.baseSalary === 0n ? 0n : ratio(i.baseSalary, paidDays, i.stdDays);
  const allowances = i.allowances.map((a) => ({ code: a.code, name: a.name, taxable: a.taxable, amount: ratio(a.amount, paidDays, i.stdDays) }));
  const allowanceTaxable = allowances.filter((a) => a.taxable).reduce((s, a) => s + a.amount, 0n);
  const allowanceExempt = allowances.filter((a) => !a.taxable).reduce((s, a) => s + a.amount, 0n);

  // làm thêm giờ: lương giờ = lương / ngày công chuẩn / giờ mỗi ngày; phần cao hơn giờ thường miễn thuế
  const hourly = i.stdDays > 0 ? ratio(i.baseSalary, 1, i.stdDays * c.hoursPerDay) : 0n;
  const otNormal = ratio(hourly, i.otHours, 1);
  const otPay = pct(otNormal, c.otRateBp);
  const otExempt = otPay > otNormal ? otPay - otNormal : 0n;
  // làm đêm: chỉ phần cộng thêm so với giờ ngày (giờ làm đã nằm trong lương / tăng ca); toàn bộ phần này miễn thuế TNCN
  const nightHours = i.nightHours ?? 0;
  const nightPay = nightHours > 0 ? pct(ratio(hourly, nightHours, 1), c.nightRateBp ?? 3000) : 0n;

  const sc = c.includeSc ? i.scAmount : 0n;
  const gross = salary + allowanceTaxable + allowanceExempt + otPay + nightPay + i.bonus + sc;

  // bảo hiểm bắt buộc: không áp dụng hợp đồng thử việc; nghỉ không lương từ 14 ngày trong tháng thì không đóng
  const unpaidDays = i.stdDays - paidDays;
  const insured = i.contractType !== null && i.contractType !== 'PROBATION' && i.insuranceSalary > 0n && unpaidDays < c.minPaidDaysForInsurance;
  const capSiHi = BigInt(c.baseSalaryRef) * BigInt(c.capMultiple);
  const capUi = BigInt(c.regionMinWage[i.region] ?? c.regionMinWage.II ?? '0') * BigInt(c.capMultiple);
  const basisSiHi = insured ? (i.insuranceSalary < capSiHi ? i.insuranceSalary : capSiHi) : 0n;
  const basisUi = insured ? (i.insuranceSalary < capUi ? i.insuranceSalary : capUi) : 0n;
  const empSi = pct(basisSiHi, c.employee.si);
  const empHi = pct(basisSiHi, c.employee.hi);
  const empUi = pct(basisUi, c.employee.ui);
  const erSi = pct(basisSiHi, c.employer.si);
  const erHi = pct(basisSiHi, c.employer.hi);
  const erUi = pct(basisUi, c.employer.ui);
  const erUnion = pct(basisSiHi, c.employer.union);

  // thuế TNCN
  const taxableIncome = gross - allowanceExempt - otExempt - nightPay;
  let pitMethod: 'PROGRESSIVE' | 'FLAT10' | 'NONE' = 'PROGRESSIVE';
  let familyDeduction = 0n;
  let assessable = 0n;
  let pit = 0n;
  if (i.contractType === 'PROBATION' || i.contractType === 'SEASONAL' || i.contractType === null) {
    // HĐ dưới 3 tháng / thử việc / không có HĐ: khấu trừ 10% trên thu nhập từ 2 triệu
    if (taxableIncome >= BigInt(c.flatThreshold)) {
      pitMethod = 'FLAT10';
      assessable = taxableIncome;
      pit = pct(taxableIncome, c.flatRateBp);
    } else pitMethod = 'NONE';
  } else {
    familyDeduction = BigInt(c.personalDeduction) + BigInt(c.dependentDeduction) * BigInt(i.dependents);
    const a = taxableIncome - empSi - empHi - empUi - familyDeduction;
    assessable = a > 0n ? a : 0n;
    pit = progressivePit(assessable, c.pit);
  }
  const net = gross - empSi - empHi - empUi - pit;
  return {
    insuranceSalary: basisSiHi,
    salary,
    allowances: allowances.map((a) => ({ ...a, amount: a.amount.toString() })),
    allowanceTaxable,
    allowanceExempt,
    otPay,
    otExempt,
    nightPay,
    scAmount: sc,
    gross,
    empSi,
    empHi,
    empUi,
    taxableIncome,
    familyDeduction,
    assessable,
    pitMethod,
    pit,
    net,
    erSi,
    erHi,
    erUi,
    erUnion,
  };
}
