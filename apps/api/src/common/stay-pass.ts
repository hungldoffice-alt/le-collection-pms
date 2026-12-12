import { ReservationStatus } from '@lc/db';
import { randomBytes } from 'crypto';
import type { AuditService } from './audit.service';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 116: QR dịch vụ phòng theo lượt ở. Mỗi phòng của đặt phòng đang ở có một mã 32 ký tự hex,
 * cấp khi nhận phòng / đổi sang phòng mới / mở lại trả phòng; thu hồi khi đổi phòng (phòng cũ), trả phòng, huỷ, không đến.
 * Chạy cùng giao dịch với nghiệp vụ (gọi từ vòng đời thẻ phòng), nên không có QR "mồ côi".
 */
export const STAY_PASS_REVOKE_REASONS = ['move_room', 'check_out', 'cancel', 'no_show'] as const;

export async function issueStayPassesTx(tx: Tx, reservationId: string, actor: string | undefined, audit: Pick<AuditService, 'log'>) {
  const res = await tx.reservation.findUniqueOrThrow({ where: { id: reservationId }, select: { status: true, propertyId: true, code: true, rooms: { select: { roomId: true, room: { select: { number: true } } } } } });
  if (res.status !== ReservationStatus.CHECKED_IN) return [];
  const active = await tx.stayPass.findMany({ where: { reservationId, revokedAt: null }, select: { roomId: true } });
  const out = [];
  for (const rr of res.rooms) {
    if (active.some((a) => a.roomId === rr.roomId)) continue;
    const p = await tx.stayPass.create({ data: { propertyId: res.propertyId, reservationId, roomId: rr.roomId, token: randomBytes(16).toString('hex'), issuedBy: actor ?? null } });
    await audit.log(tx, { actor, propertyId: res.propertyId, action: 'stay_pass.issue', entity: 'stay_pass', entityId: p.id, after: { reservation: res.code, room: rr.room.number } });
    out.push(p);
  }
  return out;
}

/** Thu hồi QR còn hiệu lực (một phòng hoặc cả lượt ở); trả về các mã đã thu hồi để ngắt kết nối trang khách */
export async function revokeStayPassesTx(tx: Tx, reservationId: string, actor: string | undefined, reason: string, audit: Pick<AuditService, 'log'>, roomId?: string) {
  const passes = await tx.stayPass.findMany({ where: { reservationId, revokedAt: null, ...(roomId ? { roomId } : {}) } });
  const now = new Date();
  for (const p of passes) {
    await tx.stayPass.update({ where: { id: p.id }, data: { revokedAt: now, revokedBy: actor ?? null, revokeReason: reason } });
    await audit.log(tx, { actor, propertyId: p.propertyId, action: 'stay_pass.revoke', entity: 'stay_pass', entityId: p.id, after: { reason } });
  }
  return passes.map((p) => p.token);
}
