import { ConflictException } from '@nestjs/common';
import { CapexRoomImpact, CapexStatus } from '@lc/db';
import { fromDbDate, needsQuietRoom, toDbDate, type IsoDate } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 85: chặn xếp phòng trong vùng thi công. Gọi trong InventoryService.hold (mọi đường xếp phòng đều qua đây).
 * - Phòng WORK_ZONE của dự án PLANNED / ACTIVE trùng kỳ lưu trú: không xếp khách nào.
 * - Phòng NOISE_BUFFER: không xếp khách VIP hoặc khách cần yên tĩnh (thẻ, sở thích, yêu cầu đặc biệt).
 */
export async function assertConstructionClear(tx: Tx, a: { roomIds: string[]; reservationRoomId: string; checkIn: IsoDate; checkOut: IsoDate }) {
  const hits = await tx.capexRoom.findMany({
    where: { roomId: { in: a.roomIds }, project: { status: { in: [CapexStatus.PLANNED, CapexStatus.ACTIVE] }, startDate: { lt: toDbDate(a.checkOut) }, endDate: { gte: toDbDate(a.checkIn) } } },
    select: { impact: true, project: { select: { code: true, name: true, startDate: true, endDate: true } } },
  });
  if (!hits.length) return;
  const span = (p: { startDate: Date; endDate: Date }) => `${fromDbDate(p.startDate)} – ${fromDbDate(p.endDate)}`;
  const work = hits.find((h) => h.impact === CapexRoomImpact.WORK_ZONE);
  if (work) throw new ConflictException(`Phòng đang trong vùng thi công dự án ${work.project.code} (${work.project.name}, ${span(work.project)}): chọn phòng khác`);
  const rr = await tx.reservationRoom.findUnique({ where: { id: a.reservationRoomId }, select: { reservation: { select: { specialRequest: true, guest: { select: { vip: true, tags: true, preferences: true } } } } } });
  if (!rr) return;
  const q = needsQuietRoom(rr.reservation.guest, rr.reservation.specialRequest);
  if (q.quiet) {
    const n = hits[0];
    throw new ConflictException(`Phòng sát công trình dự án ${n.project.code} (${span(n.project)}): không xếp ${q.reason}. Chọn phòng xa khu thi công.`);
  }
}
