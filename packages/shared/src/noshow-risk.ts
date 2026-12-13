/**
 * Phase 118: chấm rủi ro không đến (LOW / MEDIUM / HIGH) cho khách sắp đến, chỉ từ dữ liệu có trong PMS và tính lại được:
 * bảo đảm thanh toán (trả trước, cọc, công nợ đại lý, không có gì), loại kênh, thời gian đặt trước, số lần không đến trước đây,
 * và đã xác nhận lại hay chưa. Không dùng mô hình học máy: cùng đầu vào luôn ra cùng điểm.
 */
export type GuaranteeKind = 'PREPAID' | 'DEPOSIT' | 'CREDIT' | 'NONE';
export type ChannelKindCode = 'WALK_IN' | 'DIRECT' | 'WEB' | 'AGENT' | 'OTA' | 'OTHER';
export type NoShowTierCode = 'LOW' | 'MEDIUM' | 'HIGH';

export const NOSHOW_TIER_LABEL: Record<NoShowTierCode, string> = { LOW: 'Thấp', MEDIUM: 'Vừa', HIGH: 'Cao' };
export const GUARANTEE_LABEL: Record<GuaranteeKind, string> = { PREPAID: 'Đã trả đủ tiền phòng', DEPOSIT: 'Có tiền cọc', CREDIT: 'Công nợ đại lý / công ty', NONE: 'Chưa có bảo đảm' };

export const NOSHOW_POINTS = {
  guarantee: { PREPAID: 0, DEPOSIT: 5, CREDIT: 10, NONE: 35 } as Record<GuaranteeKind, number>,
  channel: { WALK_IN: 0, AGENT: 5, DIRECT: 5, WEB: 15, OTA: 20, OTHER: 15 } as Record<ChannelKindCode, number>,
  /** đặt trước: ≤ 2 ngày, 3–14, 15–60, > 60 ngày */
  lead: [0, 5, 10, 15] as const,
  priorNoShow: 20,
  priorNoShowMax: 40,
  reconfirmed: -30,
};

export interface NoShowInput {
  guarantee: GuaranteeKind;
  channelKind: ChannelKindCode;
  leadDays: number;
  priorNoShows: number;
  reconfirmed: boolean;
}
export interface NoShowFactor { key: string; label: string; points: number }
export interface NoShowResult { score: number; tier: NoShowTierCode; factors: NoShowFactor[] }

export const leadPoints = (days: number) => (days <= 2 ? NOSHOW_POINTS.lead[0] : days <= 14 ? NOSHOW_POINTS.lead[1] : days <= 60 ? NOSHOW_POINTS.lead[2] : NOSHOW_POINTS.lead[3]);

const CHANNEL_LABEL: Record<ChannelKindCode, string> = { WALK_IN: 'khách vãng lai', DIRECT: 'đặt trực tiếp', WEB: 'web đặt phòng', AGENT: 'đại lý / công ty', OTA: 'OTA', OTHER: 'nguồn khác' };

export function noShowRisk(i: NoShowInput, cuts: { medium: number; high: number } = { medium: 25, high: 50 }): NoShowResult {
  const factors: NoShowFactor[] = [
    { key: 'guarantee', label: GUARANTEE_LABEL[i.guarantee], points: NOSHOW_POINTS.guarantee[i.guarantee] },
    { key: 'channel', label: `Kênh: ${CHANNEL_LABEL[i.channelKind]}`, points: NOSHOW_POINTS.channel[i.channelKind] },
    { key: 'lead', label: `Đặt trước ${Math.max(0, i.leadDays)} ngày`, points: leadPoints(i.leadDays) },
  ];
  if (i.priorNoShows > 0) factors.push({ key: 'history', label: `Đã không đến ${i.priorNoShows} lần`, points: Math.min(NOSHOW_POINTS.priorNoShowMax, i.priorNoShows * NOSHOW_POINTS.priorNoShow) });
  if (i.reconfirmed) factors.push({ key: 'reconfirmed', label: 'Khách đã xác nhận lại', points: NOSHOW_POINTS.reconfirmed });
  const score = Math.max(0, factors.reduce((a, f) => a + f.points, 0));
  const tier: NoShowTierCode = score >= cuts.high ? 'HIGH' : score >= cuts.medium ? 'MEDIUM' : 'LOW';
  return { score, tier, factors };
}

/** Bảo đảm thanh toán: OTA thu hộ hoặc đã trả ≥ tiền phòng = trả trước; có trả một phần = cọc; trả sau qua đại lý = công nợ */
export function guaranteeOf(a: { otaCollect: boolean; paid: bigint; roomTotal: bigint; agentCredit: boolean }): GuaranteeKind {
  if (a.otaCollect || (a.roomTotal > 0n && a.paid >= a.roomTotal)) return 'PREPAID';
  if (a.paid > 0n) return 'DEPOSIT';
  if (a.agentCredit) return 'CREDIT';
  return 'NONE';
}

/** Loại kênh từ tên nguồn đặt và loại nguồn trong danh mục */
export function channelKindOf(channel: string, sourceKind: string | null | undefined): ChannelKindCode {
  if (channel === 'WEB') return 'WEB';
  if (channel === 'WALK_IN' || sourceKind === 'WALK_IN') return 'WALK_IN';
  if (channel === 'DIRECT' || sourceKind === 'DIRECT') return 'DIRECT';
  if (sourceKind === 'OTA') return 'OTA';
  if (sourceKind === 'AGENT') return 'AGENT';
  return 'OTHER';
}

/** Xác suất không đến theo bậc (%), dùng để ước số phòng trống thêm do khách không đến */
export interface NoShowProb { LOW: number; MEDIUM: number; HIGH: number }
export const DEFAULT_NOSHOW_PROB: NoShowProb = { LOW: 2, MEDIUM: 10, HIGH: 30 };

/** Số phòng dự kiến khách không đến (làm tròn xuống): giới hạn bán vượt không được vượt số này */
export function noShowCushion(tiers: { tier: NoShowTierCode; rooms: number }[], prob: NoShowProb = DEFAULT_NOSHOW_PROB): { expected: number; cushion: number } {
  const exp = tiers.reduce((a, t) => a + (prob[t.tier] * Math.max(0, t.rooms)) / 100, 0);
  const expected = Math.round(exp * 100) / 100;
  return { expected, cushion: Math.floor(expected + 1e-9) };
}
