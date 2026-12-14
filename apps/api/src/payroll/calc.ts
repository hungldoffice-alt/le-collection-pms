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
  /** 15/12 (theo bảng lương công ty): trả lương cả những ngày làm vượt công chuẩn (mặc định không: tối đa = công chuẩn) */
  payBeyondStd?: boolean;
  /** ngày lễ, tết (YYYY-MM-DD): công đi làm ngày này tính riêng là công lễ, không cộng vào công thường */
  holidays?: string[];
  /** lương mỗi công lễ so với lương ngày: 30000 = 300% (Điều 98 BLLĐ: ít nhất 300%). Thiếu = 30000 */
  holidayRateBp?: number;
  /** làm tròn thực lĩnh đến bội số này (1000 = nghìn đồng); 0 hoặc thiếu = không làm tròn */
  roundNetTo?: number;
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
  payBeyondStd: false,
  holidays: [],
  holidayRateBp: 30000,
  roundNetTo: 0,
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
  /** MONTHLY: lương tháng chia công chuẩn; DAILY: công nhật, baseSalary là đơn giá một công. Thiếu = MONTHLY */
  payBasis?: 'MONTHLY' | 'DAILY';
  baseSalary: bigint;
  insuranceSalary: bigint;
  stdDays: number;
  workDays: number;
  paidLeave: number;
  otHours: number;
  /** giờ làm đêm đã được quản lý duyệt */
  nightHours?: number;
  /** perDay: amount là đơn giá mỗi công (vd ăn trưa), nhân số công hưởng lương; không thì chia theo công như lương */
  allowances: { code: string; name: string; amount: bigint; taxable: boolean; perDay?: boolean }[];
  /** công đi làm ngày lễ (không nằm trong workDays) */
  holidayDays?: number;
  /** trừ tạm ứng, cộng bù / truy lĩnh: sau thuế, nhập tay trên phiếu */
  advance?: bigint;
  adjustment?: bigint;
  bonus: bigint;
  scAmount: bigint;
  dependents: number;
  region: string;
}

export function computeLine(i: LineInput, c: PayrollConfig) {
  const daily = i.payBasis === 'DAILY';
  const worked = i.workDays + i.paidLeave;
  // công nhật và "trả cả công vượt chuẩn" không chặn ở công chuẩn
  const paidDays = daily || c.payBeyondStd ? worked : Math.min(worked, i.stdDays);
  const salary = i.baseSalary === 0n ? 0n : daily ? ratio(i.baseSalary, paidDays, 1) : ratio(i.baseSalary, paidDays, i.stdDays);
  const allowances = i.allowances.map((a) => ({ code: a.code, name: a.name, taxable: a.taxable, amount: a.perDay ? ratio(a.amount, paidDays, 1) : ratio(a.amount, Math.min(paidDays, i.stdDays), i.stdDays) }));
  const allowanceTaxable = allowances.filter((a) => a.taxable).reduce((s, a) => s + a.amount, 0n);
  const allowanceExempt = allowances.filter((a) => !a.taxable).reduce((s, a) => s + a.amount, 0n);

  // làm thêm giờ: lương giờ = lương / ngày công chuẩn / giờ mỗi ngày; phần cao hơn giờ thường miễn thuế
  const dayRate = daily ? i.baseSalary : i.stdDays > 0 ? ratio(i.baseSalary, 1, i.stdDays) : 0n;
  const hourly = daily ? ratio(i.baseSalary, 1, c.hoursPerDay) : i.stdDays > 0 ? ratio(i.baseSalary, 1, i.stdDays * c.hoursPerDay) : 0n;
  const otNormal = ratio(hourly, i.otHours, 1);
  const otPay = pct(otNormal, c.otRateBp);
  const otExempt = otPay > otNormal ? otPay - otNormal : 0n;
  // làm đêm: chỉ phần cộng thêm so với giờ ngày (giờ làm đã nằm trong lương / tăng ca); toàn bộ phần này miễn thuế TNCN
  const nightHours = i.nightHours ?? 0;
  const nightPay = nightHours > 0 ? pct(ratio(hourly, nightHours, 1), c.nightRateBp ?? 3000) : 0n;

  // làm ngày lễ: lương ngày × hệ số (mặc định 300%); phần trên 100% miễn thuế TNCN như làm thêm giờ
  const holidayDays = i.holidayDays ?? 0;
  const holidayNormal = holidayDays > 0 ? ratio(dayRate, holidayDays, 1) : 0n;
  const holidayPay = pct(holidayNormal, c.holidayRateBp ?? 30000);
  const holidayExempt = holidayPay > holidayNormal ? holidayPay - holidayNormal : 0n;

  const sc = c.includeSc ? i.scAmount : 0n;
  const gross = salary + allowanceTaxable + allowanceExempt + otPay + nightPay + holidayPay + i.bonus + sc;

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
  const taxableIncome = gross - allowanceExempt - otExempt - nightPay - holidayExempt;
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
  const advance = i.advance ?? 0n;
  const adjustment = i.adjustment ?? 0n;
  const raw = gross - empSi - empHi - empUi - pit - advance + adjustment;
  const step = BigInt(c.roundNetTo ?? 0);
  const net = step > 0n ? ((raw + step / 2n) / step) * step : raw;
  const rounding = net - raw;
  return {
    insuranceSalary: basisSiHi,
    salary,
    allowances: allowances.map((a) => ({ ...a, amount: a.amount.toString() })),
    allowanceTaxable,
    allowanceExempt,
    otPay,
    otExempt,
    nightPay,
    holidayPay,
    advance,
    adjustment,
    rounding,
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

/**
 * 15/12/2026: tách tham số lương thành hai nhóm.
 * STATUTORY: chế độ theo quy định nhà nước (Luật Thuế TNCN, Luật BHXH, BHYT, Việc làm, Công đoàn, Bộ luật Lao động 2019, NĐ lương tối thiểu vùng).
 * COMPANY: chính sách riêng của công ty, công ty tự quyết, không trái luật.
 */
export const STATUTORY_KEYS = [
  'personalDeduction', 'dependentDeduction', 'pit', 'flatRateBp', 'flatThreshold',
  'employee', 'employer', 'baseSalaryRef', 'capMultiple', 'regionMinWage', 'propertyRegion',
  'otRateBp', 'nightRateBp', 'holidayRateBp', 'holidays', 'minPaidDaysForInsurance',
] as const satisfies readonly (keyof PayrollConfig)[];
export const COMPANY_KEYS = ['payBeyondStd', 'roundNetTo', 'hoursPerDay', 'includeSc', 'expenseAccounts'] as const satisfies readonly (keyof PayrollConfig)[];

/** Mức tối thiểu luật định (phần vạn) */
export const LEGAL_MIN = {
  otRateBp: 15000, // Điều 98 BLLĐ 2019: làm thêm ngày thường ít nhất 150%
  nightRateBp: 3000, // Điều 98: làm đêm thêm ít nhất 30%
  holidayRateBp: 30000, // Điều 98: làm thêm ngày lễ, tết ít nhất 300% (chưa kể lương ngày lễ được hưởng)
  employee: { si: 800, hi: 150, ui: 100 },
  employer: { si: 1750, hi: 300, ui: 100, union: 200 },
} as const;

/** Các điểm tham số đang thấp hơn / khác quy định nhà nước: hiện cảnh báo, không chặn (kế toán chịu trách nhiệm quyết định) */
export function statutoryWarnings(c: PayrollConfig): string[] {
  const w: string[] = [];
  const pctS = (bp: number) => `${(bp / 100).toLocaleString('vi-VN')}%`;
  if (c.otRateBp < LEGAL_MIN.otRateBp) w.push(`Lương làm thêm ${pctS(c.otRateBp)} thấp hơn mức tối thiểu 150% (Điều 98 Bộ luật Lao động 2019)`);
  if ((c.nightRateBp ?? 3000) < LEGAL_MIN.nightRateBp) w.push(`Phụ cấp làm đêm ${pctS(c.nightRateBp ?? 3000)} thấp hơn mức tối thiểu 30%`);
  if ((c.holidayRateBp ?? 30000) < LEGAL_MIN.holidayRateBp) w.push(`Lương làm ngày lễ ${pctS(c.holidayRateBp ?? 30000)} thấp hơn mức tối thiểu 300%`);
  for (const k of ['si', 'hi', 'ui'] as const) {
    if (c.employee[k] !== LEGAL_MIN.employee[k]) w.push(`Tỷ lệ ${k.toUpperCase()} người lao động ${pctS(c.employee[k])} khác mức luật định ${pctS(LEGAL_MIN.employee[k])}`);
  }
  for (const k of ['si', 'hi', 'ui', 'union'] as const) {
    if (c.employer[k] !== LEGAL_MIN.employer[k]) w.push(`Tỷ lệ ${k === 'union' ? 'KPCĐ' : k.toUpperCase()} doanh nghiệp ${pctS(c.employer[k])} khác mức luật định ${pctS(LEGAL_MIN.employer[k])}`);
  }
  if (!(c.holidays ?? []).length) w.push('Chưa khai báo ngày lễ, tết: công đi làm ngày lễ đang tính như ngày thường');
  return w;
}

/**
 * 15/12/2026: bảng lương nhập từ file công ty chỉ có phần thu nhập theo chính sách công ty; PMS tự tính phần luật định:
 * - bù làm thêm giờ lên mức luật định (otRateBp, mặc định 150%) khi file trả thấp hơn;
 * - BHXH, BHYT, BHTN người lao động và doanh nghiệp, KPCĐ: người có cột Bảo hiểm = Có, không phải thử việc; căn cứ = lương chính (có trần);
 * - thuế TNCN: chính thức → lũy tiến sau giảm trừ gia cảnh và BH; thử việc, công nhật, thời vụ → khấu trừ 10% khi thu nhập từ 2 triệu.
 * Phụ cấp ăn trưa, phần làm thêm cao hơn giờ thường không chịu thuế.
 */
export interface StatutoryInput {
  kind: 'OFFICIAL' | 'PROBATION' | 'DAILY';
  insured: boolean;
  baseSalary: bigint; // lương chính (DAILY: đơn giá một công)
  stdDays: number;
  otHours: number;
  otPay: bigint; // tiền tăng ca theo file
  gross: bigint; // tổng thu nhập theo file
  exempt: bigint; // khoản không chịu thuế theo file (ăn trưa)
  advance: bigint;
  adjustment: bigint;
  dependents: number;
  region: string;
}
export function applyStatutory(i: StatutoryInput, c: PayrollConfig) {
  const hourly = i.kind === 'DAILY' ? ratio(i.baseSalary, 1, c.hoursPerDay) : i.stdDays > 0 ? ratio(i.baseSalary, 1, i.stdDays * c.hoursPerDay) : 0n;
  const otNormal = ratio(hourly, i.otHours, 1);
  const otLegal = pct(otNormal, c.otRateBp);
  const otTopUp = otLegal > i.otPay ? otLegal - i.otPay : 0n;
  const otPay = i.otPay + otTopUp;
  const otExempt = otPay > otNormal ? otPay - otNormal : 0n;
  const gross = i.gross + otTopUp;

  const insured = i.insured && i.kind === 'OFFICIAL' && i.baseSalary > 0n;
  const capSiHi = BigInt(c.baseSalaryRef) * BigInt(c.capMultiple);
  const capUi = BigInt(c.regionMinWage[i.region] ?? c.regionMinWage.II ?? '0') * BigInt(c.capMultiple);
  const base = insured ? i.baseSalary : 0n;
  const basisSiHi = base < capSiHi ? base : capSiHi;
  const basisUi = base < capUi ? base : capUi;
  const empSi = pct(basisSiHi, c.employee.si);
  const empHi = pct(basisSiHi, c.employee.hi);
  const empUi = pct(basisUi, c.employee.ui);
  const erSi = pct(basisSiHi, c.employer.si);
  const erHi = pct(basisSiHi, c.employer.hi);
  const erUi = pct(basisUi, c.employer.ui);
  const erUnion = pct(basisSiHi, c.employer.union);

  const taxableIncome = gross - i.exempt - otExempt;
  let pitMethod: 'PROGRESSIVE' | 'FLAT10' | 'NONE' = 'PROGRESSIVE';
  let familyDeduction = 0n;
  let assessable = 0n;
  let pit = 0n;
  if (i.kind === 'OFFICIAL') {
    familyDeduction = BigInt(c.personalDeduction) + BigInt(c.dependentDeduction) * BigInt(i.dependents);
    const a = taxableIncome - empSi - empHi - empUi - familyDeduction;
    assessable = a > 0n ? a : 0n;
    pit = progressivePit(assessable, c.pit);
  } else if (taxableIncome >= BigInt(c.flatThreshold)) {
    pitMethod = 'FLAT10';
    assessable = taxableIncome;
    pit = pct(taxableIncome, c.flatRateBp);
  } else pitMethod = 'NONE';

  const raw = gross - empSi - empHi - empUi - pit - i.advance + i.adjustment;
  const step = BigInt(c.roundNetTo ?? 0);
  const net = step > 0n ? ((raw + step / 2n) / step) * step : raw;
  return { insuranceSalary: basisSiHi, otPay, otTopUp, otExempt, gross, empSi, empHi, empUi, erSi, erHi, erUi, erUnion, taxableIncome, familyDeduction, assessable, pitMethod, pit, net, rounding: net - raw };
}
