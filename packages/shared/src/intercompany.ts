/**
 * Phase 109: hoá đơn nội bộ giữa cơ sở có xưởng (nước đóng bình, giặt là) và các cơ sở chị em trong cùng pháp nhân.
 * Không có VAT (luân chuyển nội bộ cùng doanh nghiệp, không phải bán hàng); P&L từng cơ sở thấy doanh thu / chi phí nội bộ,
 * P&L toàn chuỗi loại trừ toàn bộ (cả chứng từ gốc và chứng từ đảo của nó).
 */

export const IC_SERVICES = ['WATER_20L', 'LAUNDRY_PIECE'] as const;
export type IcService = (typeof IC_SERVICES)[number];
export const IC_SERVICE_LABEL: Record<IcService, string> = { WATER_20L: 'Nước bình 20L', LAUNDRY_PIECE: 'Giặt đồ vải' };
export const IC_SERVICE_UNIT: Record<IcService, string> = { WATER_20L: 'bình', LAUNDRY_PIECE: 'món' };
/** Bộ phận ghi chi phí mặc định của bên nhận */
export const IC_DEFAULT_RECEIVER_DEPT: Record<IcService, string> = { WATER_20L: 'FB', LAUNDRY_PIECE: 'ROOMS' };
export const IC_RECEIVER_DEPTS = ['ROOMS', 'FB', 'SPA', 'MINIBAR', 'OOD', 'AG', 'SM', 'POM', 'EWW'] as const;

/** Nguồn INTERCOMPANY: chứng từ nội bộ và chứng từ đảo của nó đều là nội bộ */
export const IC_SOURCE = 'INTERCOMPANY';
export const isInterCompanyEntry = (e: { source: string; reversalOf?: { source: string } | null }) => e.source === IC_SOURCE || e.reversalOf?.source === IC_SOURCE;

export interface IcRate { service: string; itemKey: string; unitPrice: bigint; receiverDept: string; effectiveFrom: string }

/** Giá áp cho (dịch vụ, loại) tại một ngày: giá riêng của loại trước, rồi giá chung '*'; lấy ngày hiệu lực gần nhất không sau ngày đó */
export function icRateAt(rates: IcRate[], service: string, itemKey: string, on: string): IcRate | null {
  const pick = (key: string) => rates.filter((r) => r.service === service && r.itemKey === key && r.effectiveFrom <= on).sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0] ?? null;
  return pick(itemKey) ?? (itemKey !== '*' ? pick('*') : null);
}

/** Số hoá đơn nội bộ: NB-<bên giao>-<bên nhận>-<yyyymm>-<n> */
export const icInvoiceNo = (from: string, to: string, periodTo: string, n: number) => `NB-${from}-${to}-${periodTo.slice(0, 7).replace('-', '')}-${n}`;

/**
 * Đối chiếu nội bộ: tổng doanh thu nội bộ của các bên giao phải bằng tổng chi phí nội bộ của các bên nhận.
 * Lệch nghĩa là có chứng từ nội bộ ghi một chiều (vd ghi tay sai tài khoản), cần kế toán xem.
 */
export const icImbalance = (icRevenue: bigint, icCost: bigint) => icRevenue - icCost;
