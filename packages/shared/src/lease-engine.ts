import { addDays, type IsoDate } from './business-date';

/**
 * Phase 127: tính tiền thuê mặt bằng theo hợp đồng: miễn tiền thuê thời gian sửa chữa (fit-out),
 * bậc tăng giá nhiều năm theo %, tiền thuê cố định + % doanh thu vượt ngưỡng; trích trước theo tháng.
 */
export interface LeaseStep {
  /** số tháng tính từ ngày bắt đầu hợp đồng thì áp bậc này (vd 24 = từ đầu năm thứ ba) */
  afterMonths: number;
  /** tăng so với giá đang áp, phần vạn (500 = 5%), cộng dồn */
  increaseBp: number;
}

export interface LeaseTerms {
  startDate: IsoDate;
  endDate: IsoDate;
  monthlyRent: bigint;
  /** tăng đều (cũ): escalationBp mỗi escalationEveryMonths tháng; bị bỏ qua khi có stepSchedule */
  escalationBp: number;
  escalationEveryMonths: number;
  /** miễn tiền thuê cố định đến hết ngày này (thời gian sửa chữa, chuẩn bị kinh doanh) */
  rentFreeUntil?: IsoDate | null;
  stepSchedule?: LeaseStep[] | null;
  /** % doanh thu thuần vượt ngưỡng tháng, phần vạn (300 = 3%) */
  revenueShareBp?: number;
  /** ngưỡng doanh thu thuần tháng (đồng); tháng thuê không trọn được chia theo số ngày thuê */
  revenueShareThreshold?: bigint;
}

/** Số tháng tròn từ a đến b (theo ngày trong tháng) */
export function leaseMonthsBetween(a: IsoDate, b: IsoDate) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am) - (bd < ad ? 1 : 0);
}

/** Kiểm tra bậc tăng giá: tháng tăng dần, từ 1 đến 600, mức tăng 0–100% */
export function leaseStepsError(steps: LeaseStep[] | null | undefined): string | null {
  if (!steps?.length) return null;
  let prev = 0;
  for (const s of steps) {
    if (!Number.isInteger(s.afterMonths) || s.afterMonths < 1 || s.afterMonths > 600) return 'Bậc tăng giá: số tháng từ 1 đến 600';
    if (s.afterMonths <= prev) return 'Bậc tăng giá: số tháng phải tăng dần, không trùng';
    if (!Number.isInteger(s.increaseBp) || s.increaseBp < 0 || s.increaseBp > 10000) return 'Bậc tăng giá: mức tăng từ 0% đến 100%';
    prev = s.afterMonths;
  }
  return null;
}

const bump = (r: bigint, bp: number) => (r * BigInt(10000 + bp) + 5000n) / 10000n;

/** Tiền thuê cố định tháng áp dụng tại ngày d (chưa trừ miễn tiền thuê); 0 ngoài thời hạn hợp đồng */
export function leaseRentOn(t: LeaseTerms, d: IsoDate): bigint {
  if (d < t.startDate || d > t.endDate) return 0n;
  const m = leaseMonthsBetween(t.startDate, d);
  let r = t.monthlyRent;
  if (t.stepSchedule?.length) {
    for (const s of t.stepSchedule) if (m >= s.afterMonths) r = bump(r, s.increaseBp);
    return r;
  }
  const steps = t.escalationBp > 0 && t.escalationEveryMonths > 0 ? Math.floor(m / t.escalationEveryMonths) : 0;
  for (let i = 0; i < steps; i++) r = bump(r, t.escalationBp);
  return r;
}

const daysIn = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();

export interface LeaseSegment {
  from: IsoDate;
  to: IsoDate;
  days: number;
  monthlyRent: bigint;
  rentFree: boolean;
}

/**
 * Trích tiền thuê một tháng (YYYY-MM): chia theo ngày trong tháng.
 * Tiền cố định = Σ (giá tháng của từng đoạn × số ngày tính tiền) / số ngày của tháng; ngày miễn tiền thuê không tính.
 * Phần doanh thu = % × (doanh thu thuần tháng − ngưỡng × ngày thuê / ngày của tháng), không âm. Miễn tiền thuê chỉ miễn phần cố định.
 */
export function leaseMonthAccrual(t: LeaseTerms, month: string, revenue: bigint | null) {
  const n = daysIn(month);
  const first = `${month}-01` as IsoDate;
  const segments: LeaseSegment[] = [];
  let leasedDays = 0;
  let rentFreeDays = 0;
  for (let i = 0; i < n; i++) {
    const d = addDays(first, i);
    if (d < t.startDate || d > t.endDate) continue;
    leasedDays++;
    const free = !!t.rentFreeUntil && d <= t.rentFreeUntil;
    if (free) rentFreeDays++;
    const rent = leaseRentOn(t, d);
    const last = segments[segments.length - 1];
    if (last && last.monthlyRent === rent && last.rentFree === free && addDays(last.to, 1) === d) {
      last.to = d;
      last.days++;
    } else segments.push({ from: d, to: d, days: 1, monthlyRent: rent, rentFree: free });
  }
  const num = segments.filter((s) => !s.rentFree).reduce((a, s) => a + s.monthlyRent * BigInt(s.days), 0n);
  const baseRent = (num + BigInt(Math.floor(n / 2))) / BigInt(n);
  const bp = t.revenueShareBp ?? 0;
  const threshold = ((t.revenueShareThreshold ?? 0n) * BigInt(leasedDays) + BigInt(Math.floor(n / 2))) / BigInt(n);
  const over = revenue !== null && bp > 0 && leasedDays > 0 && revenue > threshold ? revenue - threshold : 0n;
  const revenueShare = (over * BigInt(bp) + 5000n) / 10000n;
  return { month, daysInMonth: n, leasedDays, rentFreeDays, segments, baseRent, threshold, revenue: revenue ?? 0n, revenueShare, total: baseRent + revenueShare };
}

/** Tháng (YYYY-MM) giao với thời hạn hợp đồng, từ `from` đến `to` */
export function leaseMonths(t: Pick<LeaseTerms, 'startDate' | 'endDate'>, from: string, to: string): string[] {
  const out: string[] = [];
  let y = +from.slice(0, 4);
  let m = +from.slice(5, 7);
  for (;;) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    if (k > to) break;
    if (k >= t.startDate.slice(0, 7) && k <= t.endDate.slice(0, 7)) out.push(k);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** Bút toán trích trước: Nợ chi phí dịch vụ mua ngoài 6427 (gắn cơ sở) / Có chi phí phải trả 335 */
export const LEASE_EXPENSE_ACCOUNT = '6427';
export const LEASE_ACCRUED_ACCOUNT = '335';
