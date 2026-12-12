import { ConflictException } from '@nestjs/common';
import { FolioStatus } from '@lc/db';
import type { Tx } from '../prisma/prisma.service';

/**
 * Hạn mức ghi nợ vào phòng (F&B, spa): tổng số dư các folio đang mở của đặt phòng cộng khoản mới
 * không được vượt roomChargeLimit (null = không giới hạn). Gọi sau khi đã kiểm CHECKED_IN và No-Post.
 */
export async function assertRoomChargeLimitTx(tx: Tx, r: { id: string; roomChargeLimit: bigint | null }, amount: bigint) {
  if (r.roomChargeLimit === null) return;
  const folios = await tx.folio.findMany({ where: { reservationId: r.id, status: FolioStatus.OPEN }, select: { id: true } });
  const ids = folios.map((f) => f.id);
  const [l, p] = await Promise.all([
    tx.folioLine.aggregate({ where: { folioId: { in: ids } }, _sum: { gross: true } }),
    tx.payment.aggregate({ where: { folioId: { in: ids } }, _sum: { amount: true } }),
  ]);
  const balance = (l._sum.gross ?? 0n) - (p._sum.amount ?? 0n);
  if (balance + amount > r.roomChargeLimit) {
    const left = r.roomChargeLimit - balance;
    throw new ConflictException(`Vượt hạn mức ghi nợ vào phòng (${r.roomChargeLimit.toLocaleString('vi-VN')}đ, còn ${(left > 0n ? left : 0n).toLocaleString('vi-VN')}đ): thu tiền ngay hoặc nhờ lễ tân nhận thêm cọc`);
  }
}
