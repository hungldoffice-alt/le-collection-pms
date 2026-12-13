import type { AuditService } from '../common/audit.service';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 166: gọi trong giao dịch ghi tiền VietQR (PaymentsService.ingestTx, đã khoá dòng payment_requests): đặt phòng đang giữ chờ cọc
 * nhận được tiền thì chuyển CONFIRMED, bỏ hạn giữ, đánh dấu lượt giữ đã nhận cọc. Chuyển thiếu vẫn xác nhận (lễ tân thấy cảnh báo thiếu tiền).
 * Đặt phòng đã bị nhả (huỷ) thì không mở lại: tiền vẫn ghi vào folio và nhật ký reservation.late_payment để lễ tân xử lý.
 */
export async function convertSoftHoldTx(tx: Tx, reservationId: string, audit: Pick<AuditService, 'log'>, actor = 'bank-webhook'): Promise<string | null> {
  const [h] = await tx.$queryRaw<{ id: string; status: string; property_id: string }[]>`SELECT id, status, property_id FROM soft_holds WHERE reservation_id = ${reservationId}::uuid FOR UPDATE`;
  if (!h || h.status !== 'ACTIVE') return null;
  const r = await tx.reservation.findUnique({ where: { id: reservationId }, select: { status: true, code: true } });
  if (!r || (r.status !== 'TENTATIVE' && r.status !== 'CONFIRMED')) return null;
  if (r.status === 'TENTATIVE') await tx.reservation.update({ where: { id: reservationId }, data: { status: 'CONFIRMED', holdExpiresAt: null } });
  const now = new Date();
  await tx.softHold.update({ where: { id: h.id }, data: { status: 'CONVERTED', convertedAt: now, closedAt: now, closedBy: actor } });
  await audit.log(tx, { actor, propertyId: h.property_id, action: 'soft_hold.converted', entity: 'reservation', entityId: reservationId, after: { code: r.code } });
  return h.id;
}
