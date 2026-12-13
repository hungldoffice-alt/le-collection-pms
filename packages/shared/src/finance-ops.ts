/**
 * Phase 89-92: hàm thuần dùng chung cho nhắc nợ, tuổi nợ, xuất chứng từ ghi sổ và chấm KPI.
 */

// ------------------------------------------------------------ Phase 89: tuổi nợ, mốc nhắc nợ

export type AgingBucket = 'current' | 'd0_30' | 'd31_60' | 'd61_90' | 'd90_plus';
export const AGING_LABEL: Record<AgingBucket, string> = {
  current: 'Chưa đến hạn',
  d0_30: 'Quá hạn 0–30 ngày',
  d31_60: 'Quá hạn 31–60 ngày',
  d61_90: 'Quá hạn 61–90 ngày',
  d90_plus: 'Quá hạn trên 90 ngày',
};

/** Số ngày quá hạn (âm = còn bao nhiêu ngày đến hạn). Ngày dạng yyyy-mm-dd. */
export function daysPastDue(dueDate: string, asOf: string) {
  return Math.round((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 864e5);
}

/** Nhóm tuổi nợ theo số ngày quá hạn: chưa đến hạn (≤ 0), 0–30 (1..30), 31–60, 61–90, trên 90. */
export function agingBucket(late: number): AgingBucket {
  if (late <= 0) return 'current';
  if (late <= 30) return 'd0_30';
  if (late <= 60) return 'd31_60';
  if (late <= 90) return 'd61_90';
  return 'd90_plus';
}

export type DunningStage = 'T_MINUS_3' | 'T_PLUS_1' | 'T_PLUS_15';
export const DUNNING_LABEL: Record<DunningStage, string> = {
  T_MINUS_3: 'Nhắc trước hạn 3 ngày',
  T_PLUS_1: 'Quá hạn 1 ngày',
  T_PLUS_15: 'Quá hạn 15 ngày',
};

/**
 * Mốc nhắc nợ của một hoá đơn còn mở theo số ngày quá hạn. Chỉ trả mốc đang hiệu lực (mốc sau thay mốc trước),
 * để hoá đơn lâu ngày mới đưa vào hệ thống không nhận ba thư một lúc.
 * - còn 1..3 ngày đến hạn hoặc đến hạn hôm nay: T_MINUS_3
 * - quá hạn 1..14 ngày: T_PLUS_1
 * - quá hạn từ 15 ngày: T_PLUS_15
 */
export function dunningStage(late: number): DunningStage | null {
  if (late >= 15) return 'T_PLUS_15';
  if (late >= 1) return 'T_PLUS_1';
  if (late >= -3) return 'T_MINUS_3';
  return null;
}

/** Khoá tín dụng khi còn hoá đơn quá hạn vượt ngưỡng (mặc định 30 ngày). */
export function shouldCreditHold(maxDaysLate: number, holdDays = 30) {
  return maxDaysLate > holdDays;
}

// ------------------------------------------------------------ Phase 91: chứng từ ghi sổ (cặp Nợ/Có) cho MISA / FAST

export interface GlLineIn {
  accountCode: string;
  debit: bigint;
  credit: bigint;
  usaliDept?: string | null;
  description?: string | null;
}
export interface VoucherPair {
  debitAccount: string;
  creditAccount: string;
  amount: bigint;
  usaliDept: string | null;
  description: string | null;
}

/**
 * Tách một chứng từ kép nhiều dòng thành các cặp Nợ/Có (định dạng nhập MISA / FAST: mỗi dòng một TK Nợ, một TK Có, một số tiền).
 * Ghép tham lam theo thứ tự dòng; chứng từ cân thì tổng các cặp = tổng Nợ = tổng Có. Chứng từ lệch => lỗi.
 */
export function entryToPairs(lines: GlLineIn[]): VoucherPair[] {
  const debits = lines.filter((l) => l.debit > 0n).map((l) => ({ ...l, left: l.debit }));
  const credits = lines.filter((l) => l.credit > 0n).map((l) => ({ ...l, left: l.credit }));
  const td = debits.reduce((a, l) => a + l.left, 0n);
  const tc = credits.reduce((a, l) => a + l.left, 0n);
  if (td !== tc) throw new Error(`Chứng từ lệch: Nợ ${td} ≠ Có ${tc}`);
  const out: VoucherPair[] = [];
  let i = 0;
  let j = 0;
  while (i < debits.length && j < credits.length) {
    const d = debits[i];
    const c = credits[j];
    const amt = d.left < c.left ? d.left : c.left;
    // bộ phận / diễn giải lấy từ phía doanh thu hoặc chi phí (phía có bộ phận)
    out.push({ debitAccount: d.accountCode, creditAccount: c.accountCode, amount: amt, usaliDept: c.usaliDept ?? d.usaliDept ?? null, description: c.description ?? d.description ?? null });
    d.left -= amt;
    c.left -= amt;
    if (d.left === 0n) i++;
    if (c.left === 0n) j++;
  }
  return out;
}

export interface CoaMapRow {
  target: string; // ALL | MISA | FAST
  accountCode: string;
  usaliDept: string; // '' = mọi bộ phận
  exportCode: string;
}

/** Tài khoản xuất ra phần mềm kế toán: ưu tiên dòng đúng phần mềm + bộ phận, rồi phần mềm, rồi ALL + bộ phận, rồi ALL; không có thì giữ nguyên. */
export function mapAccount(map: CoaMapRow[], target: 'MISA' | 'FAST', accountCode: string, usaliDept?: string | null) {
  const dept = usaliDept ?? '';
  const find = (t: string, d: string) => map.find((m) => m.target === t && m.accountCode === accountCode && m.usaliDept === d);
  return (find(target, dept) ?? (dept ? find(target, '') : undefined) ?? find('ALL', dept) ?? (dept ? find('ALL', '') : undefined))?.exportCode ?? accountCode;
}

/** Nhóm doanh thu / số dư cần ánh xạ (gợi ý cho kế toán): theo TT99/2025 mặc định PMS ghi */
export const COA_MAP_HINTS: { accountCode: string; usaliDept: string; label: string }[] = [
  { accountCode: '5113', usaliDept: 'ROOMS', label: 'Doanh thu phòng' },
  { accountCode: '5113', usaliDept: 'FB', label: 'Doanh thu ăn uống (nhà hàng, bar, tiệc)' },
  { accountCode: '5113', usaliDept: 'SPA', label: 'Doanh thu spa' },
  { accountCode: '5113', usaliDept: 'OOD', label: 'Doanh thu giặt là, đưa đón, tour' },
  { accountCode: '5111', usaliDept: 'MINIBAR', label: 'Doanh thu minibar (bán hàng hoá)' },
  { accountCode: '5111', usaliDept: 'OOD', label: 'Bán hàng hoá: cửa hàng, nước đóng chai' },
  { accountCode: '711', usaliDept: '', label: 'Thu nhập khác (bồi thường, phí huỷ)' },
  { accountCode: '33311', usaliDept: '', label: 'Thuế GTGT đầu ra' },
  { accountCode: '3388', usaliDept: '', label: 'Phí phục vụ phải trả' },
  { accountCode: '3387', usaliDept: '', label: 'Doanh thu chưa thực hiện (phiếu quà tặng)' },
  { accountCode: '131', usaliDept: '', label: 'Phải thu khách hàng (tiền cọc, công nợ)' },
  { accountCode: '331', usaliDept: '', label: 'Phải trả người bán' },
  { accountCode: '1111', usaliDept: '', label: 'Tiền mặt' },
  { accountCode: '1121', usaliDept: '', label: 'Tiền gửi ngân hàng' },
];

// ------------------------------------------------------------ Phase 92: chấm KPI

export interface KpiMetric {
  key: string;
  label: string;
  value: number | null; // null = tháng này không có dữ liệu, không tính vào điểm
  target: number;
  weight: number;
  unit: '%' | 'VND' | 'phòng' | 'điểm' | 'ca';
  /** true = càng cao càng tốt (mặc định) */
  higherBetter?: boolean;
  score?: number;
}

/** Điểm một chỉ tiêu 0..100: đạt mục tiêu = 100; thấp hơn thì tỉ lệ thuận; chỉ tiêu "càng thấp càng tốt" thì ngược lại. */
export function metricScore(value: number, target: number, higherBetter = true) {
  if (target <= 0) return value > 0 || !higherBetter ? 100 : 0;
  const r = higherBetter ? value / target : value <= target ? 1 : target / value;
  return Math.max(0, Math.min(100, Math.round(r * 100)));
}

/** Điểm tổng có trọng số; chỉ tiêu không có dữ liệu được bỏ qua (trọng số chia lại). */
export function kpiScore(metrics: KpiMetric[]) {
  const used = metrics.filter((m) => m.value !== null);
  const scored = metrics.map((m) => (m.value === null ? { ...m, score: undefined } : { ...m, score: metricScore(m.value, m.target, m.higherBetter ?? true) }));
  const w = used.reduce((a, m) => a + m.weight, 0);
  const total = w ? Math.round(scored.filter((m) => m.score !== undefined).reduce((a, m) => a + (m.score as number) * m.weight, 0) / w) : 0;
  return { metrics: scored, score: total };
}

export const KPI_DEPT_LABEL: Record<'FO' | 'HK' | 'OPS' | 'GM', string> = { FO: 'Lễ tân', HK: 'Buồng phòng', OPS: 'Xưởng / vận hành', GM: 'Quản lý cơ sở' };
