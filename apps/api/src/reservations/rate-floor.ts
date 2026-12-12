import { assertSopCert } from '../sop/sop-cert';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import type { AuditService } from '../common/audit.service';
import type { Tx } from '../prisma/prisma.service';

/** Lý do duyệt giá dưới sàn: tối thiểu 10 ký tự như các thao tác tiền khác */
export const FLOOR_REASON_MIN = 10;

/**
 * Giá sàn theo hạng phòng (room_types.min_rate). Giá nhập tay thấp hơn sàn chỉ được khi người thao tác có quyền
 * FO.RES.RATE.FLOOR (quản lý) và ghi lý do; ghi nhật ký reservation.rate_floor_override. Giá 0 của Nội bộ / Khách mời
 * và giá hợp đồng đại lý / sự kiện không đi qua đây.
 */
export async function assertRateFloorTx(
  tx: Tx,
  audit: AuditService,
  a: { propertyId: string; roomTypeId: string; rate: bigint; user?: AuthUser; actor?: string; reason?: string; reservationId?: string; context: string },
) {
  const t = await tx.roomType.findUnique({ where: { id: a.roomTypeId }, select: { code: true, minRate: true } });
  if (!t?.minRate || a.rate >= t.minRate) return false;
  const floor = Number(t.minRate).toLocaleString('vi-VN');
  if (!a.user || !hasPerm(a.user, 'FO.RES.RATE.FLOOR', a.propertyId)) throw new ForbiddenException(`Giá thấp hơn giá sàn hạng ${t.code} (${floor} ₫): cần quản lý duyệt`);
  await assertSopCert(tx, a.user, 'SOP_RATE_OVERRIDE');
  if ((a.reason ?? '').trim().length < FLOOR_REASON_MIN) throw new BadRequestException(`Ghi lý do duyệt giá dưới sàn (ít nhất ${FLOOR_REASON_MIN} ký tự)`);
  await audit.log(tx, { actor: a.actor ?? a.user.username, propertyId: a.propertyId, action: 'reservation.rate_floor_override', entity: 'reservation', entityId: a.reservationId, after: { roomType: t.code, floor: t.minRate.toString(), rate: a.rate.toString(), reason: a.reason, context: a.context }, sensitive: true });
  return true;
}
