import { BadRequestException, ConflictException } from '@nestjs/common';
import { ChannelClosureStatus } from '@lc/db';
import { closureViolations, fromDbDate, nightsBetween, toDbDate, type IsoDate } from '@lc/shared';
import type { Tx } from '../prisma/prisma.service';

/**
 * Phase 117: kênh đang bị đóng / hạn chế (theo quy tắc công suất) trong các đêm của đặt phòng mới.
 * OTA có thể đã bán trước khi người phụ trách kịp đóng trên kênh, nên PMS không từ chối hẳn: người nhập phải ghi lý do
 * (ít nhất 5 ký tự), đặt phòng được đánh dấu "lọt kênh đóng" (channel_leak) để đối chiếu và nhắc đóng kịp thời.
 */
export async function channelClosureCheckTx(tx: Tx, a: { propertyId: string; channel: string; checkIn: IsoDate; checkOut: IsoDate; reason?: string | null }) {
  const nights = nightsBetween(a.checkIn, a.checkOut).length;
  const rows = await tx.channelClosure.findMany({
    where: { propertyId: a.propertyId, channel: a.channel, status: ChannelClosureStatus.OPEN, stayDate: { gte: toDbDate(a.checkIn), lt: toDbDate(a.checkOut) } },
    select: { id: true, stayDate: true, action: true, minStay: true },
    orderBy: { stayDate: 'asc' },
  });
  const hits = closureViolations(rows.map((r) => ({ ...r, stayDate: fromDbDate(r.stayDate) })), nights);
  if (!hits.length) return { leak: false, closures: [] as string[] };
  const list = hits.map((h) => `${h.stayDate.split('-').reverse().join('/')}${h.action === 'MIN_STAY' ? ` (từ ${h.minStay} đêm)` : ''}`).join(', ');
  const reason = (a.reason ?? '').trim();
  if (!reason) throw new ConflictException({ statusCode: 409, code: 'CHANNEL_CLOSED', message: `Kênh ${a.channel} đang đóng / hạn chế các đêm ${list} vì công suất cao. Nếu kênh đã bán trước khi đóng, ghi lý do để nhận.` });
  if (reason.length < 5) throw new BadRequestException('Lý do nhận đặt phòng từ kênh đang đóng tối thiểu 5 ký tự');
  return { leak: true, closures: hits.map((h) => h.id), reason, list };
}
