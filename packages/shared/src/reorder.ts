/**
 * Phase 73: điểm đặt hàng động cho cơ sở trên đảo.
 * Nhu cầu mỗi ngày trong thời gian chờ hàng (đi đường + an toàn) nhân hệ số đệm theo mùa của ngày đó.
 * - Có định mức / phòng có khách (par): nhu cầu ngày = par × số phòng có khách đã đặt (OTB) của ngày đó.
 * - Chưa có định mức: dùng bình quân xuất kho / ngày 30 ngày gần nhất.
 * Điểm đặt hàng (ROP) = tổng nhu cầu trong cửa sổ đã nhân đệm. Đề xuất đặt = ROP + nhu cầu một chu kỳ − tồn − đang về, không âm.
 */
export interface ReorderDay {
  date: string;
  /** số phòng có khách đã đặt (on the books) */
  occRooms: number;
  /** hệ số đệm phần vạn (10000 = không đệm) */
  bufferBp: number;
}

export interface ReorderInput {
  onHand: number;
  onOrder: number;
  /** định mức / phòng có khách; null = dùng bình quân lịch sử */
  par: number | null;
  /** bình quân xuất / ngày (30 ngày) */
  avgDailyIssue: number;
  /** ngày hàng đi đường + ngày an toàn, theo thứ tự */
  window: ReorderDay[];
  /** số ngày một chu kỳ đặt hàng (để đề xuất đủ dùng tới chuyến sau) */
  cycleDays: number;
  /** ngưỡng đặt tối thiểu khai báo tay (reorder_level), nếu có */
  staticLevel: number | null;
}

export interface ReorderResult {
  demandBase: number;
  demandBuffered: number;
  reorderPoint: number;
  suggestedQty: number;
  belowPoint: boolean;
  basis: 'PAR_OTB' | 'HISTORY';
  peakBufferBp: number;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function dynamicReorder(i: ReorderInput): ReorderResult {
  const basis = i.par !== null && i.par > 0 ? 'PAR_OTB' : 'HISTORY';
  let base = 0;
  let buffered = 0;
  let peak = 10000;
  for (const d of i.window) {
    const day = basis === 'PAR_OTB' ? (i.par as number) * Math.max(0, d.occRooms) : Math.max(0, i.avgDailyIssue);
    const bp = Math.max(0, d.bufferBp || 10000);
    peak = Math.max(peak, bp);
    base += day;
    buffered += (day * bp) / 10000;
  }
  const rop = Math.max(buffered, i.staticLevel ?? 0);
  const perDay = i.window.length ? buffered / i.window.length : 0;
  const available = i.onHand + i.onOrder;
  const suggested = available < rop ? Math.max(0, Math.ceil(rop + perDay * Math.max(0, i.cycleDays) - available)) : 0;
  return { demandBase: r3(base), demandBuffered: r3(buffered), reorderPoint: r3(rop), suggestedQty: suggested, belowPoint: available < rop, basis, peakBufferBp: peak };
}

/** Hệ số đệm của một ngày: lấy hệ số lớn nhất trong các mùa phủ ngày đó */
export function bufferFor(date: string, seasons: { startDate: string; endDate: string; multiplierBp: number }[]): number {
  let bp = 10000;
  for (const s of seasons) if (s.startDate <= date && date <= s.endDate) bp = Math.max(bp, s.multiplierBp);
  return bp;
}

/**
 * Phase 74: giá hợp đồng từng đêm: mùa có hiệu lực thì dùng giá mùa (mùa bắt đầu muộn hơn thắng khi chồng nhau),
 * không thì giá phẳng của hợp đồng.
 */
export function contractNightly(nights: string[], flat: bigint, seasons: { startDate: string; endDate: string; rate: bigint }[]): { night: string; rate: bigint; season: boolean }[] {
  const sorted = [...seasons].sort((a, b) => (a.startDate < b.startDate ? 1 : a.startDate > b.startDate ? -1 : 0));
  return nights.map((night) => {
    const s = sorted.find((x) => x.startDate <= night && night <= x.endDate);
    return { night, rate: s ? s.rate : flat, season: !!s };
  });
}

/** Phase 75: chỉ số trên mỗi đêm khách, làm tròn 3 số lẻ; không có đêm khách thì null */
export function perGuestNight(total: number, guestNights: number): number | null {
  if (!guestNights) return null;
  return Math.round((total / guestNights) * 1000) / 1000;
}
