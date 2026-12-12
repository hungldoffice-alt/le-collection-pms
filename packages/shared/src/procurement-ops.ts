/**
 * Phase 113: ngân sách mua hàng theo bộ phận, kiểm trước khi chi.
 * Phase 115: chấm điểm nhà cung cấp (0-100) và quy tắc 3 báo giá.
 * Hàm thuần: API dùng để kiểm, web dùng để xem trước. Tiền là bigint (đồng), tỷ lệ là số.
 */

/** Bộ phận lập yêu cầu mua và nhận ngân sách. Mã USALI dùng chung với sổ cái; LAUNDRY, WATER là xưởng giặt, xưởng nước. */
export const BUDGET_DEPTS = ['ROOMS', 'FB', 'SPA', 'MINIBAR', 'POM', 'EWW', 'AG', 'SM', 'LAUNDRY', 'WATER'] as const;
export type BudgetDept = (typeof BUDGET_DEPTS)[number];
export const BUDGET_DEPT_LABEL: Record<BudgetDept, string> = {
  ROOMS: 'Buồng phòng',
  FB: 'Nhà hàng, bếp (F&B)',
  SPA: 'Spa',
  MINIBAR: 'Minibar',
  POM: 'Kỹ thuật, bảo trì',
  EWW: 'Điện nước',
  AG: 'Hành chính',
  SM: 'Kinh doanh',
  LAUNDRY: 'Xưởng giặt',
  WATER: 'Xưởng nước',
};
export const isBudgetDept = (d: string): d is BudgetDept => (BUDGET_DEPTS as readonly string[]).includes(d);

export type BudgetPeriodKind = 'MONTH' | 'QUARTER';
export const BUDGET_PERIOD_LABEL: Record<BudgetPeriodKind, string> = { MONTH: 'Tháng', QUARTER: 'Quý' };

/** Kỳ chứa ngày (yyyy-mm-dd): ngày đầu kỳ và ngày đầu kỳ sau */
export function budgetPeriod(date: string, kind: BudgetPeriodKind): { start: string; end: string } {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const sm = kind === 'MONTH' ? m : Math.floor((m - 1) / 3) * 3 + 1;
  const em = sm + (kind === 'MONTH' ? 1 : 3);
  const pad = (n: number) => String(n).padStart(2, '0');
  const start = `${y}-${pad(sm)}-01`;
  const end = em > 12 ? `${y + 1}-${pad(em - 12)}-01` : `${y}-${pad(em)}-01`;
  return { start, end };
}

/** Nhãn kỳ: "12/2026" hoặc "Q4/2026" */
export const budgetPeriodLabel = (start: string, kind: BudgetPeriodKind) =>
  kind === 'MONTH' ? `${start.slice(5, 7)}/${start.slice(0, 4)}` : `Q${Math.floor((Number(start.slice(5, 7)) - 1) / 3) + 1}/${start.slice(0, 4)}`;

export interface BudgetPosition {
  envelopeId: string;
  periodKind: BudgetPeriodKind;
  periodStart: string;
  amount: bigint;
  /** đã ghi sổ trong kỳ: phiếu nhập mua, hoá đơn mua không qua kho */
  actual: bigint;
  /** đơn mua còn mở (phần chưa nhận) + yêu cầu đã duyệt chưa lên đơn */
  committed: bigint;
}

/** Còn được dùng = ngân sách − đã ghi sổ − đã cam kết (có thể âm khi đã vượt) */
export const budgetAvailable = (p: Pick<BudgetPosition, 'amount' | 'actual' | 'committed'>) => p.amount - p.actual - p.committed;

export interface BudgetVerdict {
  /** không có ngân sách nào cho bộ phận / kỳ: không kiểm */
  configured: boolean;
  ok: boolean;
  needed: bigint;
  /** kỳ chặt nhất (còn ít nhất) */
  tightest: (BudgetPosition & { available: bigint }) | null;
  positions: (BudgetPosition & { available: bigint; over: boolean })[];
}

/** Kiểm khoản chi mới với mọi ngân sách bao ngày đó (tháng và quý); vượt bất kỳ kỳ nào là vượt */
export function budgetVerdict(needed: bigint, positions: BudgetPosition[]): BudgetVerdict {
  const rows = positions.map((p) => {
    const available = budgetAvailable(p);
    return { ...p, available, over: needed > available };
  });
  const tightest = rows.reduce<(typeof rows)[number] | null>((a, r) => (!a || r.available < a.available ? r : a), null);
  return { configured: rows.length > 0, ok: rows.every((r) => !r.over), needed, tightest, positions: rows };
}

/** Phần trăm đã dùng (đã ghi sổ + cam kết) trên ngân sách, làm tròn 1 chữ số */
export const budgetUsedPct = (p: Pick<BudgetPosition, 'amount' | 'actual' | 'committed'>) =>
  p.amount > 0n ? Number(((p.actual + p.committed) * 1000n) / p.amount) / 10 : null;

// ------------------------------------------------------------ Phase 115: chấm điểm nhà cung cấp

export interface VendorStats {
  /** số lần giao có hẹn ngày / số lần giao đúng hoặc trước hẹn */
  deliveries: number;
  onTime: number;
  /** số lần nhận hàng / số lần không phải trả lại hàng lỗi */
  receipts: number;
  qualityPass: number;
  /** hoá đơn có đơn mua / hoá đơn khớp giá, số lượng (không lệch) */
  invoices: number;
  priceMatched: number;
}

export interface VendorWeights { onTime: number; quality: number; price: number }
export const DEFAULT_VENDOR_WEIGHTS: VendorWeights = { onTime: 40, quality: 35, price: 25 };

/** "40:35:25" (biến VENDOR_SCORE_WEIGHTS); sai định dạng thì dùng mặc định */
export function parseVendorWeights(raw: string | undefined | null): VendorWeights {
  const m = /^\s*(\d{1,3})\s*:\s*(\d{1,3})\s*:\s*(\d{1,3})\s*$/.exec(raw ?? '');
  if (!m) return DEFAULT_VENDOR_WEIGHTS;
  const w = { onTime: Number(m[1]), quality: Number(m[2]), price: Number(m[3]) };
  return w.onTime + w.quality + w.price > 0 ? w : DEFAULT_VENDOR_WEIGHTS;
}

export interface VendorScore {
  /** null: chưa đủ dữ liệu (ít hơn minReceipts lần nhận hàng) */
  score: number | null;
  onTimePct: number | null;
  qualityPct: number | null;
  priceStabilityPct: number | null;
  underperforming: boolean;
  enoughData: boolean;
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

/** Điểm = trung bình có trọng số các tỷ lệ có dữ liệu (tỷ lệ nào chưa có thì chia lại trọng số cho phần còn lại) */
export function vendorScore(s: VendorStats, opt: { weights?: VendorWeights; minReceipts?: number; threshold?: number } = {}): VendorScore {
  const w = opt.weights ?? DEFAULT_VENDOR_WEIGHTS;
  const onTimePct = pct(s.onTime, s.deliveries);
  const qualityPct = pct(s.qualityPass, s.receipts);
  const priceStabilityPct = pct(s.priceMatched, s.invoices);
  const parts: [number | null, number][] = [[onTimePct, w.onTime], [qualityPct, w.quality], [priceStabilityPct, w.price]];
  const used = parts.filter(([v, wt]) => v !== null && wt > 0) as [number, number][];
  const enoughData = s.receipts >= (opt.minReceipts ?? 3) && used.length > 0;
  const totalW = used.reduce((a, [, wt]) => a + wt, 0);
  const score = enoughData && totalW > 0 ? Math.round(used.reduce((a, [v, wt]) => a + v * wt, 0) / totalW) : null;
  return { score, onTimePct, qualityPct, priceStabilityPct, underperforming: score !== null && score < (opt.threshold ?? 70), enoughData };
}

// ------------------------------------------------------------ Phase 115: quy tắc 3 báo giá

export interface QuoteLike { supplierId: string; total: bigint; validUntil: string | null }

export type RfqVerdict =
  | { required: false }
  | { required: true; ok: true; via: 'QUOTES'; quoteCount: number; cheapest: boolean; chosenTotal: bigint; lowestTotal: bigint }
  | { required: true; ok: false; code: 'RFQ_REQUIRED' | 'RFQ_SUPPLIER_NOT_QUOTED' | 'RFQ_ORDER_ABOVE_QUOTE'; quoteCount: number; message: string };

/**
 * Đơn mua (cộng các đơn còn mở cùng nhà cung cấp trong cửa sổ chống chia nhỏ) từ ngưỡng thì phải có đủ báo giá còn hiệu lực
 * của các nhà cung cấp khác nhau, có báo giá của nhà cung cấp được chọn, và giá trị đơn không vượt báo giá đó.
 */
export function rfqVerdict(input: { orderTotal: bigint; windowTotal: bigint; threshold: bigint; minQuotes: number; supplierId: string; quotes: QuoteLike[]; today: string }): RfqVerdict {
  if (input.threshold <= 0n || input.orderTotal + input.windowTotal < input.threshold) return { required: false };
  const valid = input.quotes.filter((q) => !q.validUntil || q.validUntil >= input.today);
  const best = new Map<string, bigint>();
  for (const q of valid) if (!best.has(q.supplierId) || q.total < best.get(q.supplierId)!) best.set(q.supplierId, q.total);
  const quoteCount = best.size;
  if (quoteCount < input.minQuotes) {
    return { required: true, ok: false, code: 'RFQ_REQUIRED', quoteCount, message: `Đơn từ ${input.threshold.toString()} đồng cần ít nhất ${input.minQuotes} báo giá còn hiệu lực của các nhà cung cấp khác nhau (đang có ${quoteCount}), hoặc ngoại lệ một nguồn đã được duyệt` };
  }
  const chosen = best.get(input.supplierId);
  if (chosen === undefined) return { required: true, ok: false, code: 'RFQ_SUPPLIER_NOT_QUOTED', quoteCount, message: 'Nhà cung cấp của đơn không có báo giá còn hiệu lực trong yêu cầu mua' };
  if (input.orderTotal > chosen) return { required: true, ok: false, code: 'RFQ_ORDER_ABOVE_QUOTE', quoteCount, message: `Giá trị đơn ${input.orderTotal.toString()} vượt báo giá của nhà cung cấp ${chosen.toString()}` };
  const lowest = [...best.values()].reduce((a, b) => (b < a ? b : a));
  return { required: true, ok: true, via: 'QUOTES', quoteCount, cheapest: chosen <= lowest, chosenTotal: chosen, lowestTotal: lowest };
}
