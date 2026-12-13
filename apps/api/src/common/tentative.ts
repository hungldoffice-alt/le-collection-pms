import type { AuditService } from './audit.service';
import type { Tx } from '../prisma/prisma.service';

/**
 * Đặt phòng "Chờ xác nhận" (TENTATIVE do nhân viên tạo, có optionUntil, không có holdExpiresAt của giữ phòng online / chờ cọc 15 phút).
 * Giữ phòng thật (room_nights) đến hạn giữ chỗ. Xác nhận tay hoặc nhận cọc (tự xác nhận). Quá hạn: mặc định chỉ cảnh báo; TENTATIVE_AUTO_RELEASE=true thì tự huỷ, trả phòng.
 */
export const DEFAULT_TENTATIVE_REASON = 'Chờ khách xác nhận';
const VN_OFFSET = 7 * 3_600_000;

export function tentativeOptionHours(env = process.env.TENTATIVE_OPTION_HOURS): number {
  const n = Number(env ?? 24);
  return Number.isFinite(n) && n >= 1 && n <= 24 * 30 ? n : 24;
}

/** Quá hạn giữ chỗ có tự huỷ không. Mặc định KHÔNG (HungLD chọn 13/12/2026: chỉ cảnh báo, lễ tân tự xác nhận hoặc huỷ). */
export function tentativeAutoRelease(env = process.env.TENTATIVE_AUTO_RELEASE): boolean {
  return /^(1|true|yes|on)$/i.test((env ?? 'false').trim());
}

/** Giờ Việt Nam hh:mm của ngày đến, dạng Date UTC */
function vnTime(isoDate: string, hh: number, mm = 0) {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) - VN_OFFSET + (hh * 60 + mm) * 60_000);
}

/** Hạn giữ chỗ muộn nhất: 23:59 ngày đến (giờ Việt Nam) */
export function latestOption(checkIn: string) {
  return vnTime(checkIn, 23, 59);
}

/**
 * Hạn giữ chỗ mặc định: bây giờ + TENTATIVE_OPTION_HOURS, không muộn hơn 18:00 ngày đến.
 * Khách đến hôm nay mà đã quá 17:00 thì giữ đến 23:59 hôm nay.
 */
export function defaultOptionUntil(checkIn: string, now = new Date(), hours = tentativeOptionHours()) {
  let cap = vnTime(checkIn, 18);
  if (cap.getTime() - now.getTime() < 3_600_000) cap = latestOption(checkIn);
  const want = new Date(now.getTime() + hours * 3_600_000);
  return want < cap ? want : cap;
}

/** Là đặt phòng chờ xác nhận do nhân viên tạo (không phải giữ phòng online / chờ cọc 15 phút) */
export function isStaffTentative(r: { status: string; holdExpiresAt: Date | null; optionUntil: Date | null }) {
  return r.status === 'TENTATIVE' && !r.holdExpiresAt && !!r.optionUntil;
}

/**
 * Gọi trong giao dịch ghi tiền (folio.payTx): đặt phòng chờ xác nhận nhận được tiền (cọc, chuyển khoản VietQR) thì tự xác nhận.
 */
export async function confirmTentativeOnPaymentTx(tx: Tx, reservationId: string, audit: Pick<AuditService, 'log'>, actor = 'system', paymentId?: string): Promise<boolean> {
  const r = await tx.reservation.findUnique({ where: { id: reservationId }, select: { id: true, status: true, propertyId: true, holdExpiresAt: true, optionUntil: true, tentativeReason: true } });
  if (!r || !isStaffTentative(r)) return false;
  // cập nhật có điều kiện: chỉ một giao dịch đổi được trạng thái (bộ quét quá hạn cũng chỉ huỷ khi còn TENTATIVE)
  const now = new Date();
  const { count } = await tx.reservation.updateMany({ where: { id: r.id, status: 'TENTATIVE', holdExpiresAt: null, optionUntil: { not: null } }, data: { status: 'CONFIRMED', optionUntil: null, confirmedAt: now, confirmedBy: actor } });
  if (!count) return false;
  await audit.log(tx, { actor, propertyId: r.propertyId, action: 'reservation.confirm', entity: 'reservation', entityId: r.id, before: { status: 'TENTATIVE', optionUntil: r.optionUntil, reason: r.tentativeReason }, after: { status: 'CONFIRMED', via: 'payment', paymentId } });
  return true;
}
