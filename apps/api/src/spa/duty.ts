import { RosterKind, SpaAppointmentStatus as S } from '@lc/db';
import { toDbDate, type IsoDate } from '@lc/shared';
import type { PrismaService, Tx } from '../prisma/prisma.service';

const TZ = '+07:00';
/** Lịch còn giữ kỹ thuật viên / phòng (tính tua, chống trùng) */
export const SPA_HOLDING: S[] = [S.BOOKED, S.CHECKED_IN, S.IN_PROGRESS, S.COMPLETED];

/**
 * Phase 125: kỹ thuật viên trong ca ngày `date` theo lịch phân ca (SHIFT) của hồ sơ nhân sự gắn tài khoản kỹ thuật viên.
 * Chưa xếp ca cho kỹ thuật viên nào trong ngày thì coi mọi người đang làm (như trước). Kỹ thuật viên chưa gắn hồ sơ nhân sự coi là trong ca.
 */
export async function spaOnDuty(db: PrismaService | Tx, date: IsoDate, therapists: { id: string; userId: string | null }[]) {
  const userIds = therapists.map((t) => t.userId).filter((x): x is string => !!x);
  const emps = userIds.length ? await db.employee.findMany({ where: { userId: { in: userIds } }, select: { id: true, userId: true } }) : [];
  const roster = emps.length ? await db.rosterEntry.findMany({ where: { employeeId: { in: emps.map((e) => e.id) }, date: toDbDate(date) }, select: { employeeId: true, kind: true } }) : [];
  const rosterMissing = roster.length === 0;
  const empOf = new Map(emps.map((e) => [e.userId!, e.id]));
  const shift = new Set(roster.filter((r) => r.kind === RosterKind.SHIFT).map((r) => r.employeeId));
  const onDuty = new Set(therapists.filter((t) => rosterMissing || !t.userId || !empOf.has(t.userId) || shift.has(empOf.get(t.userId)!)).map((t) => t.id));
  return { rosterMissing, onDuty };
}

/** Dịch vụ từng kỹ thuật viên được làm (không có dòng = làm mọi dịch vụ) */
export async function spaSkillMap(db: PrismaService | Tx, therapistIds: string[]) {
  const rows = therapistIds.length ? await db.spaTherapistSkill.findMany({ where: { therapistId: { in: therapistIds } }, select: { therapistId: true, serviceId: true } }) : [];
  const m = new Map<string, Set<string>>();
  for (const r of rows) (m.get(r.therapistId) ?? m.set(r.therapistId, new Set()).get(r.therapistId)!).add(r.serviceId);
  return m;
}

/** Lịch trong ngày (giờ Việt Nam) để tính tua: lịch còn hiệu lực, có cờ khách yêu cầu và số phút dịch vụ */
export async function spaTurnsOn(db: PrismaService | Tx, propertyId: string, date: IsoDate) {
  const from = new Date(`${date}T00:00:00${TZ}`);
  const rows = await db.spaAppointment.findMany({
    where: { propertyId, status: { in: SPA_HOLDING }, startsAt: { gte: from, lt: new Date(from.getTime() + 86_400_000) } },
    select: { therapistId: true, startsAt: true, endsAt: true, requested: true },
  });
  return rows.map((r) => ({ therapistId: r.therapistId, startsAt: r.startsAt, minutes: Math.round((r.endsAt.getTime() - r.startsAt.getTime()) / 60_000), requested: r.requested }));
}
