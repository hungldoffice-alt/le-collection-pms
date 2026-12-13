/**
 * Phase 138: quỹ phí phục vụ (SC 5%) và tip điện tử của khách, chia theo giờ công đã xác nhận.
 *
 * - Cách chia "DAYS" (đã có từ trước): điểm = hệ số bậc × ngày công × KPI.
 * - Cách chia "HOURS" (mới): điểm = hệ số bậc × trọng số bộ phận × phút làm việc trên bảng công đã khoá × KPI. Ngày vắng không
 *   phép không có giờ công nên không được chia; bảng công phải khoá trước khi duyệt.
 * - Tip điện tử (thẻ, VietQR, chuyển khoản) thu hộ người lao động: ghi Nợ 1121 / Có 3388; tip khách ghi đích danh người nhận thì
 *   trả đúng người đó, phần còn lại vào quỹ chia chung theo cùng điểm. Tiền chia (SC + tip) qua bảng lương là thu nhập
 *   từ tiền lương, tiền công: tính thuế TNCN cùng lương tháng.
 */
import { allocate } from './money';

export const SC_BASES = ['DAYS', 'HOURS'] as const;
export type ScBasis = (typeof SC_BASES)[number];
export const SC_BASIS_LABEL: Record<ScBasis, string> = {
  DAYS: 'Theo ngày công (hệ số bậc × ngày công × KPI)',
  HOURS: 'Theo giờ công đã chấm (hệ số bậc × trọng số bộ phận × giờ công × KPI)',
};
export const TIP_SOURCES = ['FOLIO', 'FNB', 'SPA', 'OTHER'] as const;
export type TipSource = (typeof TIP_SOURCES)[number];
export const TIP_SOURCE_LABEL: Record<TipSource, string> = { FOLIO: 'Lễ tân (folio)', FNB: 'Nhà hàng, quầy bar', SPA: 'Spa', OTHER: 'Khác' };
export const TIP_METHODS = ['CARD', 'VIETQR', 'BANK_TRANSFER'] as const;
export type TipMethod = (typeof TIP_METHODS)[number];
export const TIP_METHOD_LABEL: Record<TipMethod, string> = { CARD: 'Thẻ', VIETQR: 'VietQR', BANK_TRANSFER: 'Chuyển khoản' };
/** Tài khoản tiền nhận tip điện tử (cùng tài khoản thu tiền thẻ / QR / chuyển khoản của folio) */
export const TIP_CASH_ACCOUNT = '1121';
export const TIP_LIABILITY_ACCOUNT = '3388';
export const TIP_MAX_VND = 50_000_000n;

/** Trọng số bộ phận mặc định 1,0 (10000 phần vạn); cho phép 0,1 – 3,0 */
export const DEPT_WEIGHT_MIN_BP = 1000;
export const DEPT_WEIGHT_MAX_BP = 30000;
export const DEFAULT_DEPT_WEIGHT_BP = 10000;

/** Phút công một ngày chấm tay không có giờ vào / ra: lấy số công × 8 giờ */
export const MINUTES_PER_WORKDAY = 480;

export interface AttendanceLike {
  status: 'PRESENT' | 'ABSENT' | 'LEAVE' | 'OFF';
  workedMinutes: number;
  workDays: number;
}
/** Giờ công đã chấm: chỉ ngày có mặt; ngày chấm tay không có phút thì lấy số công × 480 phút. Vắng không phép đếm riêng. */
export function verifiedMinutes(rows: AttendanceLike[]): { minutes: number; absentDays: number; presentDays: number } {
  let minutes = 0;
  let absentDays = 0;
  let presentDays = 0;
  for (const r of rows) {
    if (r.status === 'ABSENT') absentDays += 1;
    if (r.status !== 'PRESENT') continue;
    presentDays += 1;
    minutes += r.workedMinutes > 0 ? r.workedMinutes : Math.round(r.workDays * MINUTES_PER_WORKDAY);
  }
  return { minutes, absentDays, presentDays };
}

export interface PoolEntry {
  employeeId: string;
  coefBp: number;
  deptWeightBp: number;
  workMinutes: number;
  workDaysTenths: bigint;
  kpiBp: number;
}
/** Điểm chia theo cách chia của kỳ */
export function scPoints(e: PoolEntry, basis: ScBasis): bigint {
  if (basis === 'DAYS') return BigInt(e.coefBp) * e.workDaysTenths * BigInt(e.kpiBp);
  return BigInt(e.coefBp) * BigInt(e.deptWeightBp) * BigInt(Math.max(0, e.workMinutes)) * BigInt(e.kpiBp);
}

export interface TipLike {
  amount: bigint;
  employeeId: string | null;
}
/**
 * Chia quỹ SC và tip: tip đích danh cho người có trong kỳ → trả thẳng; tip đích danh cho người không có trong kỳ hoặc
 * không ghi người nhận → vào quỹ tip chung chia theo điểm. Chia số dư lớn nhất nên tổng khớp tới từng đồng.
 */
export function splitPool(entries: { employeeId: string; points: bigint }[], scPool: bigint, tips: TipLike[]) {
  const ids = new Set(entries.map((e) => e.employeeId));
  const direct = new Map<string, bigint>();
  let tipPool = 0n;
  let tipCollected = 0n;
  for (const t of tips) {
    tipCollected += t.amount;
    if (t.employeeId && ids.has(t.employeeId)) direct.set(t.employeeId, (direct.get(t.employeeId) ?? 0n) + t.amount);
    else tipPool += t.amount;
  }
  const points = entries.map((e) => e.points);
  const total = points.reduce((a, b) => a + b, 0n);
  const sc = total > 0n ? allocate(scPool, points) : points.map(() => 0n);
  const tp = total > 0n ? allocate(tipPool, points) : points.map(() => 0n);
  return {
    tipCollected,
    tipPool,
    tipDirect: tipCollected - tipPool,
    totalPoints: total,
    rows: entries.map((e, i) => ({ employeeId: e.employeeId, points: e.points, amount: sc[i], tipAmount: tp[i] + (direct.get(e.employeeId) ?? 0n), tipDirect: direct.get(e.employeeId) ?? 0n })),
  };
}
