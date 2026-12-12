/**
 * Phase 119: kiểm định chất lượng thương hiệu theo khu vực (có trọng số) và phiếu khắc phục / phòng ngừa (CAPA) có hạn.
 */
export const QA_ZONES = ['LOBBY', 'GUESTROOM', 'LANDSCAPE', 'SPA', 'FNB', 'LAUNDRY', 'OTHER'] as const;
export type QaZone = (typeof QA_ZONES)[number];
export const QA_ZONE_LABEL: Record<QaZone, string> = {
  LOBBY: 'Sảnh, lễ tân',
  GUESTROOM: 'Phòng khách (đồ vải, đồ dùng)',
  LANDSCAPE: 'Cảnh quan, hồ bơi',
  SPA: 'Spa',
  FNB: 'Nhà hàng, bếp',
  LAUNDRY: 'Xưởng giặt',
  OTHER: 'Khu vực khác',
};
export const isQaZone = (z: string): z is QaZone => (QA_ZONES as readonly string[]).includes(z);

export type CapaSeverityCode = 'CRITICAL' | 'MAJOR' | 'MINOR';
export const CAPA_SEVERITY_LABEL: Record<CapaSeverityCode, string> = { CRITICAL: 'Nghiêm trọng', MAJOR: 'Lớn', MINOR: 'Nhỏ' };
export type CapaStatusCode = 'OPEN' | 'RESOLVED' | 'VERIFIED';
export const CAPA_STATUS_LABEL: Record<CapaStatusCode, string> = { OPEN: 'Đang khắc phục', RESOLVED: 'Chờ kiểm lại', VERIFIED: 'Đã kiểm lại đạt' };

export interface QaItemScore { zone: string; weight: number; score: number | null; notApplicable?: boolean }

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Điểm có trọng số 0–100 của cả lượt và từng khu; tiêu chí không áp dụng hoặc chưa chấm thì bỏ ra (trọng số chia lại) */
export function qaScore(items: QaItemScore[]): { score: number | null; zones: { zone: string; score: number | null; weight: number }[] } {
  const used = items.filter((i) => !i.notApplicable && i.score !== null);
  const w = used.reduce((a, i) => a + i.weight, 0);
  const score = w ? round1(used.reduce((a, i) => a + (i.score as number) * i.weight, 0) / w) : null;
  const zones = [...new Set(items.map((i) => i.zone))].map((zone) => {
    const z = used.filter((i) => i.zone === zone);
    const zw = z.reduce((a, i) => a + i.weight, 0);
    return { zone, weight: zw, score: zw ? round1(z.reduce((a, i) => a + (i.score as number) * i.weight, 0) / zw) : null };
  });
  return { score, zones };
}

/** Mức độ của tiêu chí dưới ngưỡng: dưới 50 nghiêm trọng, dưới 70 lớn, dưới ngưỡng (85) nhỏ; đạt ngưỡng thì không cần CAPA */
export function capaSeverity(score: number, threshold = 85): CapaSeverityCode | null {
  if (score >= threshold) return null;
  if (score < 50) return 'CRITICAL';
  if (score < 70) return 'MAJOR';
  return 'MINOR';
}

/** Số ngày được khắc phục theo mức độ */
export const CAPA_DUE_DAYS: Record<CapaSeverityCode, number> = { CRITICAL: 2, MAJOR: 7, MINOR: 14 };
