/** Phase 67: luật quét ngoại lệ kiểm soát nội bộ sau Night Audit (hàm thuần, có test) */

export const EXCEPTION_RULE_VI: Record<string, string> = {
  ZERO_RATE_OCCUPIED: 'Phòng có khách giá 0 không gắn Nội bộ / chủ ở / bất khả kháng',
  OPEN_BALANCE_AFTER_CHECKOUT: 'Trả phòng quá 24 giờ còn số dư folio chưa chuyển công nợ',
  SPLIT_ACTION: 'Chia nhỏ giảm trừ / hoàn tiền dưới ngưỡng duyệt',
  SPLIT_DISCOUNT: 'Nhiều bill giảm giá sát mức tối đa của nhân viên',
};

/** Ngưỡng một thao tác giảm trừ / hoàn cần quản lý để ý (SPLIT_ACTION_THRESHOLD_VND, mặc định 1.000.000 ₫) */
export const splitThreshold = () => BigInt(Math.max(Number(process.env.SPLIT_ACTION_THRESHOLD_VND ?? 1_000_000) || 1_000_000, 1));

export interface MoneyAction { actor: string; action: string; amount: bigint; ref: string; at: Date }

/**
 * Cùng một người, trong cùng ngày kinh doanh, có từ 2 thao tác giảm trừ / hoàn / đảo thu trở lên, mỗi thao tác dưới ngưỡng
 * nhưng tổng từ ngưỡng trở lên: dấu hiệu chia nhỏ để né duyệt.
 */
export function detectSplits(rows: MoneyAction[], threshold = splitThreshold()) {
  const by = new Map<string, MoneyAction[]>();
  for (const r of rows) {
    const a = r.amount < 0n ? -r.amount : r.amount;
    if (a === 0n || a >= threshold) continue;
    by.set(r.actor, [...(by.get(r.actor) ?? []), { ...r, amount: a }]);
  }
  const out: { actor: string; count: number; total: bigint; items: MoneyAction[] }[] = [];
  for (const [actor, items] of by) {
    const total = items.reduce((s, x) => s + x.amount, 0n);
    if (items.length >= 2 && total >= threshold) out.push({ actor, count: items.length, total, items });
  }
  return out;
}

/** Giảm giá bill F&B: từ 3 bill trở lên của cùng một người ở mức sát trần (trong 5 điểm %) */
export function detectNearCapDiscounts(rows: { actor: string; bp: number; ref: string }[], capPct: number, minCount = 3) {
  const lo = (capPct - 5) * 100;
  const by = new Map<string, string[]>();
  for (const r of rows) if (r.bp >= lo && r.bp <= capPct * 100) by.set(r.actor, [...(by.get(r.actor) ?? []), r.ref]);
  return [...by].filter(([, refs]) => new Set(refs).size >= minCount).map(([actor, refs]) => ({ actor, refs: [...new Set(refs)] }));
}

export const absAmount = (v: unknown): bigint => {
  try {
    const b = BigInt(String(v ?? '0'));
    return b < 0n ? -b : b;
  } catch {
    return 0n;
  }
};
