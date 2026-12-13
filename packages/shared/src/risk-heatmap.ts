/**
 * Phase 160: sổ rủi ro doanh nghiệp và bản đồ nhiệt (khả năng × mức độ ảnh hưởng, thang 1–5).
 * Chỉ báo sống lấy từ các bộ quét / sổ kiểm soát có sẵn; rủi ro nhập tay có người chịu trách nhiệm, biện pháp và hạn rà soát.
 */
export const RISK_DOMAINS = ['FINANCIAL_TAX', 'LEGAL_STATUTORY', 'OPERATIONAL_QA', 'CYBER_PII', 'SUPPLY_PLANT'] as const;
export type RiskDomain = (typeof RISK_DOMAINS)[number];
export const RISK_DOMAIN_LABEL: Record<RiskDomain, string> = {
  FINANCIAL_TAX: 'Tài chính, thuế',
  LEGAL_STATUTORY: 'Pháp lý, hồ sơ bắt buộc',
  OPERATIONAL_QA: 'Vận hành, chất lượng',
  CYBER_PII: 'An ninh mạng, dữ liệu cá nhân',
  SUPPLY_PLANT: 'Cung ứng, xưởng sản xuất',
};
export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export const RISK_LEVEL_LABEL: Record<RiskLevel, string> = { LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao', CRITICAL: 'Nghiêm trọng' };
const clamp = (n: number) => Math.min(5, Math.max(1, Math.round(n)));
export const riskScore = (likelihood: number, impact: number) => clamp(likelihood) * clamp(impact);
/** 1–4 thấp, 5–9 trung bình, 10–16 cao, 20–25 nghiêm trọng */
export function riskLevel(score: number): RiskLevel {
  if (score >= 20) return 'CRITICAL';
  if (score >= 10) return 'HIGH';
  if (score >= 5) return 'MEDIUM';
  return 'LOW';
}
/** Khả năng theo số việc đang mở: 0 → 0 (không có rủi ro), sau đó bậc theo ngưỡng [2, 3, 4, 5] tăng dần */
export function likelihoodFromCount(n: number, steps: readonly [number, number, number, number] = [2, 4, 8, 15]): number {
  if (n <= 0) return 0;
  let l = 1;
  for (const s of steps) if (n >= s) l++;
  return l;
}
export interface RiskCell {
  likelihood: number;
  impact: number;
}
/** Lưới 5×5: grid[impact-1][likelihood-1] = số rủi ro */
export function heatGrid(items: readonly RiskCell[]): number[][] {
  const g = Array.from({ length: 5 }, () => Array<number>(5).fill(0));
  for (const i of items) if (i.likelihood >= 1 && i.impact >= 1) g[clamp(i.impact) - 1][clamp(i.likelihood) - 1]++;
  return g;
}
export const RISK_ENTRY_STATUSES = ['OPEN', 'MITIGATING', 'ACCEPTED', 'CLOSED'] as const;
export type RiskEntryStatus = (typeof RISK_ENTRY_STATUSES)[number];
export const RISK_ENTRY_STATUS_LABEL: Record<RiskEntryStatus, string> = { OPEN: 'Đang mở', MITIGATING: 'Đang xử lý', ACCEPTED: 'Chấp nhận rủi ro', CLOSED: 'Đã đóng' };
