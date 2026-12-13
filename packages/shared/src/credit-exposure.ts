/**
 * Phase 146: dư nợ tín dụng tổng của một đối tác (đại lý / doanh nghiệp) trên mọi cơ sở:
 *   công nợ đã lập hoá đơn chưa thu (trừ tiền đã thu chưa cấn trừ)
 * + số dư folio của khách đang ở thuộc đối tác
 * + đặt phòng trả sau đã xác nhận còn chưa ghi (đêm tương lai, trừ tiền cọc đã thu).
 * Vượt hạn mức thì không nhận đặt phòng trả sau mới, trừ khi thu cọc / thu nợ hoặc quản trị cho vượt có thời hạn.
 */
export interface ExposureParts {
  ar: bigint;
  inHouse: bigint;
  future: bigint;
}
export type ExposureStatus = 'NO_LIMIT' | 'OK' | 'WARN' | 'OVER';
export const EXPOSURE_STATUS_LABEL: Record<ExposureStatus, string> = {
  NO_LIMIT: 'Không đặt hạn mức',
  OK: 'Trong hạn mức',
  WARN: 'Sắp chạm hạn mức',
  OVER: 'Vượt hạn mức',
};

const pos = (v: bigint) => (v > 0n ? v : 0n);

/**
 * Tổng dư nợ, tỉ lệ dùng (phần vạn), còn được nhận, trạng thái. warnBp mặc định 8000 (80%).
 * Công nợ âm (đối tác đã nộp trước, phiếu thu chưa cấn trừ) bù vào phần khách đang ở và đặt phòng sắp tới: đó là "thu cọc trước".
 */
export function evaluateExposure(p: ExposureParts, limit: bigint | null, warnBp = 8000) {
  const total = pos(p.ar + pos(p.inHouse) + pos(p.future));
  if (limit === null) return { total, limit: null, usedBp: null, available: null, status: 'NO_LIMIT' as ExposureStatus };
  const usedBp = limit > 0n ? Number((total * 10000n) / limit) : total > 0n ? 100000 : 0;
  const status: ExposureStatus = total > limit ? 'OVER' : usedBp >= warnBp ? 'WARN' : 'OK';
  return { total, limit, usedBp, available: limit - total, status };
}

/** Đặt thêm `adding` có vượt hạn mức không (dư nợ hiện tại đã gồm hoặc chưa gồm đặt phòng mới tuỳ chỗ gọi) */
export const exceedsLimit = (total: bigint, limit: bigint | null) => limit !== null && total > limit;
