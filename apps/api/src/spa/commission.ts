import { SpaAppointmentStatus as S, SpaSettlement } from '@lc/db';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 46: hoa hồng kỹ thuật viên chỉ ghi nhận khi lịch đã HOÀN TẤT và tiền chắc chắn:
 * - ghi vào phòng (ROOM): lúc hoàn tất khách đang lưu trú (đã kiểm khi ghi folio) → ghi nhận ngay;
 * - thu tại spa (SPA): folio spa đã thu đủ (số dư ≤ 0) → ghi nhận.
 * Cơ sở tính = giá đã ghi folio trừ giảm trừ / đảo dòng sau đó. Mỗi lịch ghi nhận một lần.
 * Trả về số tiền đã ghi nhận, hoặc null nếu chưa đủ điều kiện.
 */
export async function accrueCommissionTx(tx: Tx, appointmentId: string, now = new Date()): Promise<bigint | null> {
  await tx.$queryRaw`SELECT id FROM spa_appointments WHERE id = ${appointmentId}::uuid FOR UPDATE`;
  const a = await tx.spaAppointment.findUnique({ where: { id: appointmentId }, include: { therapist: { select: { commissionBp: true } } } });
  if (!a || a.status !== S.COMPLETED || a.commissionAccruedAt || !a.folioLineId || !a.folioId) return null;
  let basis: 'ROOM_IN_HOUSE' | 'PAID';
  if (a.settlement === SpaSettlement.ROOM) basis = 'ROOM_IN_HOUSE';
  else {
    const [l, p] = await Promise.all([
      tx.folioLine.aggregate({ where: { folioId: a.folioId }, _sum: { gross: true } }),
      tx.payment.aggregate({ where: { folioId: a.folioId }, _sum: { amount: true } }),
    ]);
    if ((l._sum.gross ?? 0n) - (p._sum.amount ?? 0n) > 0n) return null; // chưa thu đủ
    basis = 'PAID';
  }
  const lines = await tx.folioLine.aggregate({ where: { OR: [{ id: a.folioLineId }, { reversalOfId: a.folioLineId }] }, _sum: { gross: true } });
  const base = lines._sum.gross ?? 0n;
  const bp = a.therapist.commissionBp;
  const amount = base > 0n ? (base * BigInt(bp) + 5000n) / 10000n : 0n;
  await tx.spaAppointment.update({ where: { id: a.id }, data: { commissionBp: bp, commissionAmount: amount, commissionAccruedAt: now, commissionBasis: basis } });
  return amount;
}
