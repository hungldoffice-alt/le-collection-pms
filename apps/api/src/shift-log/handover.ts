import { ConflictException } from '@nestjs/common';
import { ShiftLogPriority } from '@lc/db';
import type { Tx } from '../prisma/prisma.service';

export const ACK_PRIORITIES: ShiftLogPriority[] = [ShiftLogPriority.HIGH, ShiftLogPriority.URGENT];

/** Việc bàn giao ưu tiên cao / khẩn chưa xử lý của cơ sở (người nhận ca phải xác nhận đã đọc) */
export function pendingHandover(tx: Tx, propertyId: string) {
  return tx.shiftLogEntry.findMany({ where: { propertyId, resolvedAt: null, priority: { in: ACK_PRIORITIES } }, orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }] });
}

/**
 * Phase 87: mở ca lễ tân phải xác nhận mọi việc HIGH / URGENT đang mở. Thiếu => 409 HANDOVER_ACK_REQUIRED kèm danh sách.
 * Ghi shift_log_acks (ai, ca nào, lúc nào) trong cùng transaction mở ca.
 */
export async function ackHandover(tx: Tx, propertyId: string, shiftId: string, username: string, ackIds: string[] | undefined) {
  const pending = await pendingHandover(tx, propertyId);
  if (!pending.length) return [];
  const given = new Set(ackIds ?? []);
  const missing = pending.filter((e) => !given.has(e.id));
  if (missing.length) {
    throw new ConflictException({
      code: 'HANDOVER_ACK_REQUIRED',
      message: `Xác nhận đã đọc ${missing.length} việc bàn giao quan trọng trước khi nhận ca`,
      entries: missing.map((e) => ({ id: e.id, category: e.category, priority: e.priority, title: e.title, body: e.body, roomNumber: e.roomNumber, createdBy: e.createdBy, createdAt: e.createdAt })),
    });
  }
  await tx.shiftLogAck.createMany({ data: pending.map((e) => ({ entryId: e.id, shiftId, username })), skipDuplicates: true });
  return pending.map((e) => e.id);
}
