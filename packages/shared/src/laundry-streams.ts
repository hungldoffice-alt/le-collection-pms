/**
 * Phase 154: xưởng giặt nhận đồ theo ba luồng tách biệt, không trộn trong cùng một mẻ giặt:
 * - CHAIN_INTERNAL_LINEN: đồ vải của các cơ sở trong chuỗi (theo phiếu giao nhận đồ vải Phase 25 / 109).
 * - GUEST_VALET_ITEMIZED: đồ giặt của khách lưu trú: từng món có thẻ, ghi tình trạng trước giặt, hạn trả trong ngày.
 * - EXTERNAL_B2B_CLIENT: khách sỉ bên ngoài: phiếu giao có ký nhận, theo dõi khiếu nại hư hỏng.
 */
export const LAUNDRY_STREAMS = ['CHAIN_INTERNAL_LINEN', 'GUEST_VALET_ITEMIZED', 'EXTERNAL_B2B_CLIENT'] as const;
export type LaundryStream = (typeof LAUNDRY_STREAMS)[number];
export const LAUNDRY_STREAM_LABEL: Record<LaundryStream, string> = {
  CHAIN_INTERNAL_LINEN: 'Đồ vải nội bộ chuỗi',
  GUEST_VALET_ITEMIZED: 'Đồ giặt của khách (từng món)',
  EXTERNAL_B2B_CLIENT: 'Khách sỉ bên ngoài',
};

export const LAUNDRY_ORDER_STATUS_LABEL: Record<string, string> = {
  RECEIVED: 'Đã nhận',
  PROCESSING: 'Đang giặt',
  READY: 'Xong, chờ giao',
  DELIVERED: 'Đã giao',
  CANCELLED: 'Đã huỷ',
};

export const VALET_SERVICES = ['WASH', 'DRY_CLEAN', 'PRESS'] as const;
export const VALET_SERVICE_LABEL: Record<(typeof VALET_SERVICES)[number], string> = { WASH: 'Giặt nước', DRY_CLEAN: 'Giặt khô', PRESS: 'Chỉ là / ủi' };
export const VALET_CONDITIONS = ['GOOD', 'STAIN', 'DAMAGE', 'FADED', 'MISSING_PART'] as const;
export const VALET_CONDITION_LABEL: Record<(typeof VALET_CONDITIONS)[number], string> = {
  GOOD: 'Bình thường',
  STAIN: 'Có vết bẩn khó giặt',
  DAMAGE: 'Rách, sờn, hỏng sẵn',
  FADED: 'Phai màu',
  MISSING_PART: 'Thiếu cúc / phụ kiện',
};
/** Tình trạng có sẵn vấn đề: bắt buộc ảnh trước giặt và ghi chú */
export const valetNeedsPhoto = (condition: string) => condition !== 'GOOD';

export const CLAIM_STATUS_LABEL: Record<string, string> = { OPEN: 'Đang xem xét', ACCEPTED: 'Chấp nhận bồi thường', REJECTED: 'Từ chối', SETTLED: 'Đã bồi thường' };

export interface ValetSla {
  /** nhận trước giờ này thì trả trong ngày */
  cutoff: string;
  /** giờ trả trong ngày */
  dueTime: string;
  /** giờ làm dịch vụ nhanh */
  expressHours: number;
}
export const VALET_SLA_DEFAULT: ValetSla = { cutoff: '10:00', dueTime: '18:00', expressHours: 4 };

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** Giờ Việt Nam của một thời điểm, dạng { date, minutes } */
function vn(d: Date) {
  const x = new Date(d.getTime() + 7 * 3600_000);
  return { date: x.toISOString().slice(0, 10), minutes: x.getUTCHours() * 60 + x.getUTCMinutes() };
}
const atVn = (date: string, minutes: number) => new Date(Date.parse(`${date}T00:00:00Z`) - 7 * 3600_000 + minutes * 60_000);

/** Hạn trả đồ khách: nhanh = nhận + expressHours; thường = trong ngày nếu nhận trước cutoff, không thì giờ trả ngày hôm sau */
export function valetDueAt(receivedAt: Date, express: boolean, sla: ValetSla = VALET_SLA_DEFAULT): Date {
  if (express) return new Date(receivedAt.getTime() + sla.expressHours * 3600_000);
  const t = vn(receivedAt);
  if (t.minutes <= toMin(sla.cutoff)) return atVn(t.date, toMin(sla.dueTime));
  const next = new Date(Date.parse(`${t.date}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);
  return atVn(next, toMin(sla.dueTime));
}

/** Số phút còn lại (âm = trễ) */
export const slaMinutesLeft = (dueAt: Date, now: Date) => Math.round((dueAt.getTime() - now.getTime()) / 60_000);

export function parseHhmm(s: string | undefined, fallback: string): string {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s ?? '') ? (s as string) : fallback;
}

/** Thẻ đồ khách: <số phiếu>-<thứ tự 2 chữ số> (VD VL2612-0007-03) */
export const valetTag = (orderNo: string, seq: number) => `${orderNo}-${String(seq).padStart(2, '0')}`;

/** Đối chiếu số lượng giao cho khách sỉ: thiếu = nhận − giao − hỏng; không âm */
export function b2bLineCheck(l: { receivedQty: number; deliveredQty: number; damagedQty: number }): { shortQty: number; error: string | null } {
  if (l.deliveredQty < 0 || l.damagedQty < 0) return { shortQty: 0, error: 'Số lượng không được âm' };
  if (l.deliveredQty + l.damagedQty > l.receivedQty) return { shortQty: 0, error: 'Giao + hỏng vượt số đã nhận' };
  return { shortQty: l.receivedQty - l.deliveredQty - l.damagedQty, error: null };
}
