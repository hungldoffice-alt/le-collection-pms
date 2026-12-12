/**
 * Phase 120: bản tin thời tiết / giao thông / mất điện có ngày giờ và nguồn, và số liệu thiệt hại gián đoạn kinh doanh
 * (phục vụ hồ sơ bảo hiểm, giải trình thuế).
 */
export const DISRUPTION_KINDS = ['TYPHOON_ALERT', 'FERRY_SUSPENSION', 'FLIGHT_SUSPENSION', 'GRID_OUTAGE', 'OTHER'] as const;
export type DisruptionKindCode = (typeof DISRUPTION_KINDS)[number];
export const DISRUPTION_KIND_LABEL: Record<DisruptionKindCode, string> = {
  TYPHOON_ALERT: 'Tin bão, áp thấp',
  FERRY_SUSPENSION: 'Dừng tàu, phà',
  FLIGHT_SUSPENSION: 'Huỷ / dừng chuyến bay',
  GRID_OUTAGE: 'Mất điện lưới',
  OTHER: 'Khác',
};

/** Số giờ giữa hai mốc (làm tròn 2 chữ số), null nếu chưa có giờ kết thúc */
export function hoursBetween(start: Date | string, end: Date | string | null | undefined): number | null {
  if (!end) return null;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return ms >= 0 ? Math.round((ms / 3_600_000) * 100) / 100 : null;
}

/**
 * Chi phí tăng thêm trong thời gian gián đoạn so với mức bình thường:
 * phần vượt = thực tế trong kỳ − bình quân ngày của kỳ gốc × số ngày (không âm).
 */
export function surgeCost(actual: bigint, baselineTotal: bigint, baselineDays: number, windowDays: number): { baseline: bigint; surge: bigint } {
  const baseline = baselineDays > 0 ? (baselineTotal * BigInt(windowDays)) / BigInt(baselineDays) : 0n;
  const surge = actual > baseline ? actual - baseline : 0n;
  return { baseline, surge };
}
