import { addDays, type IsoDate } from './business-date';
import { fiscalYearRange } from './fiscal-year';

/**
 * Phase 152: dự phòng thuế theo pháp nhân.
 * - GTGT phải nộp từng kỳ (tháng / quý theo hồ sơ kê khai) = đầu ra 33311 − đầu vào được khấu trừ 133x − số còn được khấu trừ kỳ trước.
 * - TNDN tạm tính luỹ kế từ đầu năm tài chính = (lợi nhuận kế toán + chi phí không được trừ − khoản giảm trừ) × thuế suất.
 *   Thuế suất theo Luật 67/2025/QH15 (từ 01/10/2025): 15% nếu tổng doanh thu năm trước ≤ 3 tỷ, 17% nếu ≤ 50 tỷ, còn lại 20%;
 *   kế toán đặt tay được khi không đủ điều kiện ưu đãi. Tạm nộp 4 quý không thấp hơn 80% số quyết toán.
 */
const pad = (n: number) => String(n).padStart(2, '0');
export const CIT_STANDARD_BP = 2000;
export const CIT_PROVISIONAL_MIN_PCT = 80;
export const TAX_FUNDING_ALERT_DAYS_DEFAULT = 10;

export interface TaxPeriod {
  period: string;
  from: IsoDate;
  to: IsoDate;
}

/** Các kỳ kê khai GTGT của năm tài chính (tháng "2026-03" hoặc quý "2026-Q1") */
export function vatPeriodsOfYear(year: number, endMonth: number, vatPeriod: 'MONTHLY' | 'QUARTERLY'): TaxPeriod[] {
  const fy = fiscalYearRange(year, endMonth);
  if (vatPeriod === 'MONTHLY') {
    return fy.months.map((m) => {
      const [y, mm] = m.split('-').map(Number);
      const next = mm === 12 ? `${y + 1}-01-01` : `${y}-${pad(mm + 1)}-01`;
      return { period: m, from: `${m}-01`, to: addDays(next, -1) };
    });
  }
  return citQuartersOfYear(year, endMonth);
}

/** Các quý (theo quý dương lịch) trong năm tài chính: dùng cho TNDN tạm nộp và GTGT kê khai quý */
export function citQuartersOfYear(year: number, endMonth: number): TaxPeriod[] {
  const fy = fiscalYearRange(year, endMonth);
  const out: TaxPeriod[] = [];
  for (let i = 0; i < 12; i += 3) {
    const [y, m] = fy.months[i].split('-').map(Number);
    const q = Math.floor((m - 1) / 3) + 1;
    const last = fy.months[i + 2];
    const [ly, lm] = last.split('-').map(Number);
    const next = lm === 12 ? `${ly + 1}-01-01` : `${ly}-${pad(lm + 1)}-01`;
    out.push({ period: `${y}-Q${q}`, from: `${fy.months[i]}-01`, to: addDays(next, -1) });
  }
  return out;
}

export interface VatRow {
  period: string;
  output: bigint;
  input: bigint;
}
export interface VatScheduleRow extends VatRow {
  net: bigint;
  creditBroughtForward: bigint;
  payable: bigint;
  creditCarriedForward: bigint;
}

/** Số phải nộp từng kỳ có trừ số thuế còn được khấu trừ chuyển từ kỳ trước */
export function vatSchedule(rows: readonly VatRow[], openingCredit = 0n): VatScheduleRow[] {
  let credit = openingCredit > 0n ? openingCredit : 0n;
  return rows.map((r) => {
    const net = r.output - r.input;
    const avail = net - credit;
    const out = { ...r, net, creditBroughtForward: credit, payable: avail > 0n ? avail : 0n, creditCarriedForward: avail < 0n ? -avail : 0n };
    credit = out.creditCarriedForward;
    return out;
  });
}

/** Thuế suất TNDN (điểm cơ bản): đặt tay > theo doanh thu năm trước > 20% khi chưa có số năm trước */
export function citRateBp(priorYearRevenue: bigint | null, override?: number | null): number {
  if (override !== null && override !== undefined && Number.isInteger(override) && override >= 0 && override <= 5000) return override;
  if (priorYearRevenue === null) return CIT_STANDARD_BP;
  if (priorYearRevenue <= 3_000_000_000n) return 1500;
  if (priorYearRevenue <= 50_000_000_000n) return 1700;
  return CIT_STANDARD_BP;
}

export const citOn = (taxable: bigint, rateBp: number) => (taxable > 0n ? (taxable * BigInt(rateBp)) / 10000n : 0n);

export interface CitQuarterInput {
  period: string;
  /** thu nhập tính thuế luỹ kế từ đầu năm đến hết quý (đã cộng chi phí không được trừ) */
  cumTaxable: bigint;
  /** đã tạm nộp trong quý (số tiền nộp vào ngân sách, ghi Nợ 3334) */
  paid: bigint;
  /** quý đã kết thúc hay còn đang chạy */
  closed: boolean;
}
export interface CitQuarterRow extends CitQuarterInput {
  cumCit: bigint;
  cumPaidBefore: bigint;
  suggested: bigint;
}

/** Số nên tạm nộp mỗi quý = thuế luỹ kế đến hết quý − số đã nộp các quý trước (không âm) */
export function citProvisionalSchedule(quarters: readonly CitQuarterInput[], rateBp: number): CitQuarterRow[] {
  let paidBefore = 0n;
  return quarters.map((q) => {
    const cumCit = citOn(q.cumTaxable, rateBp);
    const due = cumCit - paidBefore;
    const row = { ...q, cumCit, cumPaidBefore: paidBefore, suggested: due > 0n ? due : 0n };
    paidBefore += q.paid;
    return row;
  });
}

/** Ước thuế cả năm theo số luỹ kế (ngoại suy theo số tháng đã qua) và số còn thiếu để tạm nộp đủ 80% */
export function citAnnualCheck(cumTaxableYtd: bigint, monthsElapsed: number, rateBp: number, paidTotal: bigint) {
  const m = Math.min(12, Math.max(1, Math.floor(monthsElapsed)));
  const annualTaxable = (cumTaxableYtd * 12n) / BigInt(m);
  const annualCit = citOn(annualTaxable, rateBp);
  const min = (annualCit * BigInt(CIT_PROVISIONAL_MIN_PCT)) / 100n;
  return { annualTaxable, annualCit, minProvisional: min, shortfall: min > paidTotal ? min - paidTotal : 0n };
}

/** Nhắc chuẩn bị tiền: từ T−days đến hạn (quá hạn mà còn mở vẫn nhắc) */
export function taxFundingAlertDue(dueDate: IsoDate, today: IsoDate, days = TAX_FUNDING_ALERT_DAYS_DEFAULT): boolean {
  return addDays(today, days) >= dueDate;
}

/** Chia một khoản theo trọng số (phần dư dồn vào phần lớn nhất); không có trọng số dương thì dồn hết vào phần đầu */
export function allocateByWeight(total: bigint, weights: readonly bigint[]): bigint[] {
  if (!weights.length) return [];
  const pos = weights.map((w) => (w > 0n ? w : 0n));
  const sum = pos.reduce((a, w) => a + w, 0n);
  if (sum === 0n) return weights.map((_, i) => (i === 0 ? total : 0n));
  const out = pos.map((w) => (total * w) / sum);
  const rest = total - out.reduce((a, x) => a + x, 0n);
  let big = 0;
  pos.forEach((w, i) => { if (w > pos[big]) big = i; });
  out[big] += rest;
  return out;
}

/**
 * Gán các khoản đã nộp vào kỳ: mỗi khoản nộp tính cho kỳ đầu tiên có hạn nộp từ ngày nộp trở đi
 * (nộp trước hạn kỳ nào thì tính cho kỳ đó). Khoản nộp sau hạn kỳ cuối không thuộc các kỳ này (vd quyết toán năm).
 */
export function attributePayments(dueDates: readonly IsoDate[], payments: readonly { date: IsoDate; amount: bigint }[]): { perPeriod: bigint[]; after: bigint } {
  const perPeriod = dueDates.map(() => 0n);
  let after = 0n;
  const order = dueDates.map((d, i) => ({ d, i })).sort((a, b) => a.d.localeCompare(b.d));
  for (const p of payments) {
    const hit = order.find((o) => o.d >= p.date);
    if (hit) perPeriod[hit.i] += p.amount;
    else after += p.amount;
  }
  return { perPeriod, after };
}
