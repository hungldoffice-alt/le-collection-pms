/**
 * Phase 117: đóng / hạn chế kênh OTA hoa hồng cao khi đêm lưu trú có công suất cao, giữ phòng cuối cho kênh hoa hồng thấp và web trực tiếp.
 * PMS không đẩy lệnh đóng lên kênh (OneCMS chỉ đọc): PMS tính kênh nào cần đóng đêm nào, người phụ trách áp trên kênh rồi đánh dấu.
 */
export const THROTTLE_ACTIONS = ['CLOSE', 'MIN_STAY'] as const;
export type ThrottleActionCode = (typeof THROTTLE_ACTIONS)[number];
export const THROTTLE_ACTION_LABEL: Record<ThrottleActionCode, string> = { CLOSE: 'Ngừng bán', MIN_STAY: 'Chỉ nhận từ số đêm tối thiểu' };

export type CommissionTier = 'DIRECT' | 'LOW' | 'MEDIUM' | 'HIGH';
export const COMMISSION_TIER_LABEL: Record<CommissionTier, string> = { DIRECT: 'Trực tiếp (0%)', LOW: 'Hoa hồng thấp', MEDIUM: 'Hoa hồng vừa', HIGH: 'Hoa hồng cao' };

/** Bậc hoa hồng của kênh: chưa khai hoặc 0 = trực tiếp; dưới 10% thấp; dưới 15% vừa; từ 15% cao (phần vạn) */
export function commissionTier(bp: number | null | undefined, cuts: { medium: number; high: number } = { medium: 1000, high: 1500 }): CommissionTier {
  if (!bp || bp <= 0) return 'DIRECT';
  if (bp >= cuts.high) return 'HIGH';
  if (bp >= cuts.medium) return 'MEDIUM';
  return 'LOW';
}

/** Công suất (%, làm tròn xuống) = phòng đã bán / phòng bán được */
export const occupancyPct = (sold: number, rooms: number) => (rooms > 0 ? Math.floor((sold * 100) / rooms) : 0);

export interface ThrottleRuleLite {
  id: string;
  occupancyPct: number;
  minCommissionBp: number;
  action: ThrottleActionCode;
  minStay: number | null;
}
export interface ChannelLite {
  name: string;
  kind: string;
  commissionBp: number | null;
  isActive?: boolean;
}
export interface ThrottleDecision {
  channel: string;
  ruleId: string;
  action: ThrottleActionCode;
  minStay: number | null;
  commissionBp: number;
  thresholdPct: number;
}

/**
 * Kênh cần đóng / hạn chế cho một đêm có công suất occ.
 * Chỉ kênh OTA, AGENT có khai hoa hồng; web trực tiếp, lễ tân, khách vãng lai không bao giờ bị đóng.
 * Một kênh trúng nhiều quy tắc: ngừng bán thắng hạn chế số đêm; cùng loại thì lấy số đêm lớn nhất, rồi ngưỡng thấp nhất.
 */
export function throttleDecisions(rules: ThrottleRuleLite[], channels: ChannelLite[], occ: number): ThrottleDecision[] {
  const out = new Map<string, ThrottleDecision>();
  const hit = rules.filter((r) => occ >= r.occupancyPct);
  for (const c of channels) {
    if (c.isActive === false || (c.kind !== 'OTA' && c.kind !== 'AGENT') || !c.commissionBp || c.commissionBp <= 0) continue;
    for (const r of hit) {
      if (c.commissionBp < r.minCommissionBp) continue;
      const d: ThrottleDecision = { channel: c.name, ruleId: r.id, action: r.action, minStay: r.action === 'MIN_STAY' ? r.minStay : null, commissionBp: c.commissionBp, thresholdPct: r.occupancyPct };
      const prev = out.get(c.name);
      if (!prev || stronger(d, prev)) out.set(c.name, d);
    }
  }
  return [...out.values()].sort((a, b) => a.channel.localeCompare(b.channel));
}

function stronger(a: ThrottleDecision, b: ThrottleDecision) {
  if (a.action !== b.action) return a.action === 'CLOSE';
  if (a.action === 'MIN_STAY' && (a.minStay ?? 0) !== (b.minStay ?? 0)) return (a.minStay ?? 0) > (b.minStay ?? 0);
  return a.thresholdPct < b.thresholdPct;
}

/** Mở lại kênh khi công suất xuống dưới ngưỡng đóng trừ khoảng đệm (tránh đóng / mở liên tục) */
export const shouldLift = (occ: number, thresholdPct: number, hysteresisPct: number) => occ < thresholdPct - Math.max(0, hysteresisPct);

/** Đặt phòng mới từ kênh có bị chặn bởi các đêm đang đóng / hạn chế không (nights = số đêm của đặt phòng) */
export function closureViolations<T extends { stayDate: string; action: ThrottleActionCode; minStay: number | null }>(closures: T[], nights: number): T[] {
  return closures.filter((c) => c.action === 'CLOSE' || (c.minStay !== null && nights < c.minStay));
}
