/**
 * Phase 140: tỉ trọng doanh thu phòng theo kênh, cảnh báo phụ thuộc OTA.
 *
 * Doanh thu phòng = giá đêm (đã gồm phí phục vụ, VAT) của các đêm phòng có khách, không tính phòng nội bộ, đặt huỷ / không
 * đến. Hai cửa sổ: 30 ngày đã qua (thực tế) và 60 ngày tới (đã đặt, on-the-books).
 * - Một kênh OTA vượt 40% tổng doanh thu phòng → cảnh báo.
 * - Trực tiếp (đặt trực tiếp, khách vãng lai) + doanh nghiệp dưới 25% → cảnh báo.
 * Cửa sổ ít hơn số đêm tối thiểu thì không xét (số liệu quá mỏng).
 */

export const MIX_GROUPS = ['OTA', 'DIRECT', 'CORPORATE', 'AGENT', 'OTHER'] as const;
export type MixGroup = (typeof MIX_GROUPS)[number];
export const MIX_GROUP_LABEL: Record<MixGroup, string> = { OTA: 'OTA', DIRECT: 'Trực tiếp', CORPORATE: 'Doanh nghiệp', AGENT: 'Đại lý, lữ hành', OTHER: 'Khác' };
export const MIX_WINDOWS = ['TRAILING_30', 'FORWARD_60'] as const;
export type MixWindow = (typeof MIX_WINDOWS)[number];
export const MIX_WINDOW_LABEL: Record<MixWindow, string> = { TRAILING_30: '30 ngày đã qua', FORWARD_60: '60 ngày tới (đã đặt)' };
export const MIX_BREACHES = ['OTA_CONCENTRATION', 'DIRECT_LOW'] as const;
export type MixBreach = (typeof MIX_BREACHES)[number];
export const MIX_BREACH_LABEL: Record<MixBreach, string> = { OTA_CONCENTRATION: 'Một kênh OTA chiếm quá ngưỡng', DIRECT_LOW: 'Trực tiếp + doanh nghiệp dưới ngưỡng' };

export interface MixInput {
  /** reservations.channel (tên nguồn đặt) */
  channel: string;
  /** loại nguồn của cơ sở (booking_sources.kind): DIRECT, WALK_IN, OTA, AGENT, OTHER; null = không có trong danh mục */
  sourceKind: string | null;
  agentKind: string | null;
  agentName: string | null;
  /** phân khúc thị trường của đặt phòng (market_segments): 'Corporate', 'Corporate group' → doanh nghiệp nếu không qua OTA */
  segment?: string | null;
}
const isCorporateSegment = (s?: string | null) => !!s && /^corporate/i.test(s.trim());
/** Xếp một đặt phòng vào nhóm kênh và tên kênh để cộng doanh thu */
export function classifyChannel(i: MixInput): { group: MixGroup; channel: string } {
  if (i.agentKind === 'OTA') return { group: 'OTA', channel: i.agentName ?? i.channel };
  if (i.agentKind === 'CORPORATE') return { group: 'CORPORATE', channel: i.agentName ?? 'Doanh nghiệp' };
  if (i.agentKind === 'TA' || i.agentKind === 'TO') return { group: 'AGENT', channel: i.agentName ?? i.channel };
  if (i.sourceKind === 'OTA') return { group: 'OTA', channel: i.channel };
  if (isCorporateSegment(i.segment) || i.channel === 'CORPORATE') return { group: 'CORPORATE', channel: i.agentName ?? 'Doanh nghiệp' };
  if (i.sourceKind === 'DIRECT' || i.sourceKind === 'WALK_IN') return { group: 'DIRECT', channel: i.channel };
  if (i.sourceKind === 'AGENT') return { group: 'AGENT', channel: i.channel };
  if (i.sourceKind === null && i.channel === 'DIRECT') return { group: 'DIRECT', channel: 'Trực tiếp' };
  return { group: 'OTHER', channel: i.channel };
}

export interface MixRow {
  channel: string;
  group: MixGroup;
  revenue: bigint;
  roomNights: number;
}
export interface MixResult {
  total: bigint;
  roomNights: number;
  rows: (MixRow & { bp: number })[];
  directBp: number;
  topOta: { channel: string; bp: number } | null;
  breaches: { kind: MixBreach; channel: string | null; bp: number; thresholdBp: number }[];
  evaluated: boolean;
}

const bpOf = (part: bigint, total: bigint) => (total > 0n ? Number((part * 10000n) / total) : 0);

/** Tỉ trọng (phần vạn) và các vi phạm ngưỡng. otaMaxBp mặc định 4000 (40%), directMinBp 2500 (25%). */
export function evaluateMix(rows: MixRow[], opts: { otaMaxBp?: number; directMinBp?: number; minRoomNights?: number } = {}): MixResult {
  const otaMax = opts.otaMaxBp ?? 4000;
  const directMin = opts.directMinBp ?? 2500;
  const total = rows.reduce((a, r) => a + r.revenue, 0n);
  const roomNights = rows.reduce((a, r) => a + r.roomNights, 0);
  const out = rows.map((r) => ({ ...r, bp: bpOf(r.revenue, total) })).sort((a, b) => (b.revenue > a.revenue ? 1 : b.revenue < a.revenue ? -1 : a.channel.localeCompare(b.channel)));
  const direct = rows.filter((r) => r.group === 'DIRECT' || r.group === 'CORPORATE').reduce((a, r) => a + r.revenue, 0n);
  const directBp = bpOf(direct, total);
  const ota = out.filter((r) => r.group === 'OTA');
  const topOta = ota.length ? { channel: ota[0].channel, bp: ota[0].bp } : null;
  const evaluated = total > 0n && roomNights >= (opts.minRoomNights ?? 30);
  const breaches: MixResult['breaches'] = [];
  if (evaluated) {
    for (const r of ota) if (r.bp > otaMax) breaches.push({ kind: 'OTA_CONCENTRATION', channel: r.channel, bp: r.bp, thresholdBp: otaMax });
    if (directBp < directMin) breaches.push({ kind: 'DIRECT_LOW', channel: null, bp: directBp, thresholdBp: directMin });
  }
  return { total, roomNights, rows: out, directBp, topOta, breaches, evaluated };
}

/** Khoá so sánh vi phạm giữa hai lần quét: cùng loại + cùng kênh + cùng cửa sổ thì là một cảnh báo đang mở */
export const breachKey = (window: MixWindow, kind: MixBreach, channel: string | null) => `${window}:${kind}:${channel ?? '-'}`;
