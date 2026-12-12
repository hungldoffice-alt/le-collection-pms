import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ForceMajeureAction, ForceMajeureStatus, Prisma } from '@lc/db';
import { fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import type { Tx } from '../prisma/prisma.service';

/** Lý do thao tác bất khả kháng: tối thiểu 10 ký tự như các thao tác tiền khác */
export const FM_REASON_MIN = 10;

/**
 * Sự kiện bất khả kháng đang hiệu lực tại cơ sở cho một ngày (ngày kinh doanh, hoặc ngày đến của khách).
 * Phải ACTIVE và ngày nằm trong [start_date, end_date].
 */
export async function activeEventTx(tx: Tx, a: { eventId: string; propertyId: string; dates: IsoDate[] }) {
  const ev = await tx.forceMajeureEvent.findUnique({ where: { id: a.eventId } });
  if (!ev || ev.propertyId !== a.propertyId) throw new NotFoundException('Không có sự kiện bất khả kháng này ở cơ sở');
  if (ev.status !== ForceMajeureStatus.ACTIVE) throw new ConflictException('Sự kiện bất khả kháng đã kết thúc');
  const s = fromDbDate(ev.startDate);
  const e = fromDbDate(ev.endDate);
  if (!a.dates.some((d) => d >= s && d <= e)) throw new ConflictException(`Sự kiện "${ev.title}" chỉ áp dụng ${s.split('-').reverse().join('/')}–${e.split('-').reverse().join('/')}`);
  return ev;
}

export function assertFmActor(u: AuthUser | undefined, propertyId: string): asserts u is AuthUser {
  if (!u || !hasPerm(u, 'FO.FM.ACTION', propertyId)) throw new ForbiddenException('Bạn chưa được cấp quyền thao tác theo sự kiện bất khả kháng');
}

export function fmReason(reason: string | undefined) {
  const r = (reason ?? '').trim();
  if (r.length < FM_REASON_MIN) throw new BadRequestException(`Ghi lý do (ít nhất ${FM_REASON_MIN} ký tự), ví dụ số chuyến bay bị huỷ`);
  return r;
}

export function logFmActionTx(tx: Tx, a: { eventId: string; propertyId: string; reservationId: string; action: ForceMajeureAction; amount: bigint; reason: string; actor: string; detail?: Record<string, unknown> }) {
  return tx.forceMajeureActionLog.create({
    data: { eventId: a.eventId, propertyId: a.propertyId, reservationId: a.reservationId, action: a.action, amount: a.amount < 0n ? 0n : a.amount, reason: a.reason, actor: a.actor, detail: (a.detail ?? {}) as Prisma.InputJsonValue },
  });
}

export const dayIso = (d: Date) => fromDbDate(d);
export const dbDay = (d: IsoDate) => toDbDate(d);
