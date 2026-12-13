import { classifyChannel, type MixInput } from './channel-mix';

/**
 * Phase 148: lợi nhuận góp theo phân khúc khách. Doanh thu phòng (chưa VAT, phí phục vụ) theo giá gốc trừ khuyến mãi,
 * hoa hồng kênh và chi phí biến đổi mỗi đêm phòng có khách (vật tư phòng, giặt là nội bộ, điện nước phần phòng).
 */
export const SEGMENTS = ['DIRECT', 'OTA_RETAIL', 'CORPORATE', 'MICE_GROUP', 'WHOLESALE', 'LONG_STAY'] as const;
export type Segment = (typeof SEGMENTS)[number];
export const SEGMENT_LABEL: Record<Segment, string> = {
  DIRECT: 'Khách trực tiếp',
  OTA_RETAIL: 'OTA bán lẻ',
  CORPORATE: 'Doanh nghiệp',
  MICE_GROUP: 'Đoàn, hội nghị (MICE)',
  WHOLESALE: 'Đại lý, lữ hành (bán buôn)',
  LONG_STAY: 'Lưu trú dài ngày',
};

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const GROUP_RE = /(^|[^a-z])(mice|group|groups|doan|hoi nghi|su kien|event|wedding|tiec cuoi|incentive)([^a-z]|$)/;

export interface SegmentInput extends MixInput {
  nights: number;
  eventId: string | null;
  longStayNights: number;
}

/** Phân khúc của một đặt phòng: dài ngày → đoàn / sự kiện → theo đại lý / nguồn (như tỉ trọng kênh) */
export function segmentOf(i: SegmentInput): Segment {
  if (i.nights >= i.longStayNights) return 'LONG_STAY';
  if (i.eventId || (i.segment && GROUP_RE.test(strip(i.segment)))) return 'MICE_GROUP';
  if (i.segment && /wholesale|ban buon/.test(strip(i.segment))) return 'WHOLESALE';
  const g = classifyChannel(i).group;
  if (g === 'OTA') return 'OTA_RETAIL';
  if (g === 'CORPORATE') return 'CORPORATE';
  if (g === 'AGENT') return 'WHOLESALE';
  return 'DIRECT';
}

/** Phần của một khoản theo số đêm trong kỳ / tổng số đêm của đặt phòng (làm tròn xuống, đồng) */
export function prorate(amount: bigint, part: number, whole: number) {
  if (whole <= 0 || part <= 0) return 0n;
  if (part >= whole) return amount;
  return (amount * BigInt(part)) / BigInt(whole);
}

export interface SegmentAcc {
  segment: Segment;
  bookings: number;
  roomNights: number;
  compNights: number;
  netRevenue: bigint;
  promo: bigint;
  commission: bigint;
}

/** Chi phí biến đổi mỗi đêm phòng có khách (đồng): tổng chi phí biến đổi / số đêm có khách */
export const cporOf = (variableCost: bigint, occupiedNights: number) => (occupiedNights > 0 ? variableCost / BigInt(occupiedNights) : 0n);

/** Dòng kết quả: giá gốc = doanh thu + khuyến mãi; lợi nhuận góp = giá gốc − khuyến mãi − hoa hồng − chi phí biến đổi */
export function contributionRow(a: SegmentAcc, cpor: bigint) {
  const gross = a.netRevenue + a.promo;
  const variableCost = cpor * BigInt(a.roomNights);
  const compCost = cpor * BigInt(a.compNights);
  const contribution = gross - a.promo - a.commission - variableCost;
  const paid = a.roomNights - a.compNights;
  return {
    ...a,
    gross,
    variableCost,
    compCost,
    contribution,
    adr: paid > 0 ? a.netRevenue / BigInt(paid) : 0n,
    contributionPerNight: a.roomNights > 0 ? contribution / BigInt(a.roomNights) : 0n,
    marginBp: gross > 0n ? Number((contribution * 10000n) / gross) : null,
  };
}
