import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ForceMajeureAction, Prisma, ReservationStatus } from '@lc/db';
import { addDays, DISRUPTION_KIND_LABEL, fmtDate, fmtDateTime, fromDbDate, hoursBetween, nightsBetween, surgeCost, toDbDate, type DisruptionKindCode, type IsoDate } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AdvisoryDto, AdvisoryLinkDto, LossReportQuery } from './dto';

const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) && v > 0 ? v : d;
};
/** Kỳ gốc để so chi phí điện / nước / dầu máy phát (mặc định 28 ngày ngay trước kỳ gián đoạn) */
export const biBaselineDays = () => Math.min(365, Math.floor(envNum('BI_BASELINE_DAYS', 28)));
/** Đầu ngày theo giờ Việt Nam */
const vnStart = (d: IsoDate) => new Date(`${d}T00:00:00+07:00`);
const ACTION_VI: Record<ForceMajeureAction, string> = { WAIVE_FEE: 'Miễn phí huỷ / không đến', DEFER_DEPOSIT: 'Giữ cọc làm tín dụng', DISTRESS_RATE: 'Gia hạn giá hỗ trợ' };
const METER_VI: Record<string, string> = { ELECTRIC: 'Điện', WATER: 'Nước', GAS: 'Gas', FUEL: 'Dầu máy phát' };

/**
 * Phase 120: bản tin thời tiết / giao thông / mất điện (có nguồn, số hiệu, giờ bắt đầu / kết thúc) theo cơ sở, người khác người
 * ghi xác minh; gắn vào sự kiện bất khả kháng. Báo cáo thiệt hại gián đoạn kinh doanh tự gom theo kỳ hoặc theo sự kiện:
 * huỷ / không đến được miễn phí do bất khả kháng (doanh thu phòng mất), gia hạn giá hỗ trợ (phần giảm), cọc giữ làm tín dụng,
 * chi phí điện / nước / dầu máy phát tăng so với kỳ gốc, giờ mất điện. Sự kiện có ít nhất một bản tin đã xác minh mới tính
 * "đã có chứng cứ"; phần còn lại tách riêng. Không tự lấy tin thời tiết từ internet: người phụ trách nhập từ bản tin chính thức.
 */
@Injectable()
export class DisruptionService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private assertPerm(u: AuthUser, code: string, propertyId: string) {
    if (!hasPerm(u, code, propertyId)) throw new ForbiddenException(`Bạn chưa được cấp quyền ${code} tại ${propertyId}`);
  }

  private view(a: Prisma.DisruptionAdvisoryGetPayload<object>, fm?: Map<string, string>) {
    const hours = a.outageHours !== null ? Number(a.outageHours) : a.kind === 'GRID_OUTAGE' ? hoursBetween(a.startsAt, a.endsAt) : null;
    return {
      id: a.id, kind: a.kind, kindLabel: DISRUPTION_KIND_LABEL[a.kind as DisruptionKindCode], title: a.title, level: a.level, source: a.source, reference: a.reference,
      startsAt: a.startsAt, endsAt: a.endsAt, outageHours: hours, forceMajeureEventId: a.forceMajeureEventId, forceMajeureTitle: a.forceMajeureEventId ? fm?.get(a.forceMajeureEventId) ?? null : null,
      recordedBy: a.recordedBy, recordedAt: a.recordedAt, verifiedBy: a.verifiedBy, verifiedAt: a.verifiedAt, voidedBy: a.voidedBy, voidedAt: a.voidedAt, voidReason: a.voidReason,
    };
  }

  async list(propertyId: string, from?: string, to?: string) {
    const rows = await this.prisma.disruptionAdvisory.findMany({
      where: { propertyId, ...(from ? { OR: [{ endsAt: null }, { endsAt: { gte: vnStart(from) } }] } : {}), ...(to ? { startsAt: { lt: vnStart(addDays(to, 1)) } } : {}) },
      orderBy: { startsAt: 'desc' },
      take: 300,
    });
    const events = await this.prisma.forceMajeureEvent.findMany({ where: { propertyId }, select: { id: true, title: true, startDate: true, endDate: true, status: true }, orderBy: { startDate: 'desc' }, take: 50 });
    const fm = new Map(events.map((e) => [e.id, e.title]));
    return { propertyId, advisories: rows.map((a) => this.view(a, fm)), events: events.map((e) => ({ id: e.id, title: e.title, startDate: fromDbDate(e.startDate), endDate: fromDbDate(e.endDate), status: e.status })) };
  }

  private async event(propertyId: string, id: string) {
    const e = await this.prisma.forceMajeureEvent.findUnique({ where: { id }, select: { id: true, propertyId: true } });
    if (!e || e.propertyId !== propertyId) throw new BadRequestException('Sự kiện bất khả kháng không thuộc cơ sở này');
    return e;
  }

  async record(propertyId: string, dto: AdvisoryDto, u: AuthUser) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true } });
    if (!p) throw new NotFoundException('Không có cơ sở ' + propertyId);
    const startsAt = new Date(dto.startsAt);
    const endsAt = dto.endsAt ? new Date(dto.endsAt) : null;
    if (endsAt && endsAt < startsAt) throw new BadRequestException('Giờ kết thúc phải sau giờ bắt đầu');
    if (startsAt.getTime() > Date.now() + 7 * 86_400_000) throw new BadRequestException('Bản tin bắt đầu quá 7 ngày tới: chỉ ghi bản tin đã phát');
    if (dto.outageHours && dto.kind !== 'GRID_OUTAGE') throw new BadRequestException('Số giờ mất điện chỉ ghi cho bản tin mất điện lưới');
    if (dto.forceMajeureEventId) await this.event(propertyId, dto.forceMajeureEventId);
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.disruptionAdvisory.create({
        data: { propertyId, kind: dto.kind, title: dto.title.trim(), level: dto.level?.trim() || null, source: dto.source.trim(), reference: dto.reference.trim(), startsAt, endsAt, outageHours: dto.outageHours ? new Prisma.Decimal(dto.outageHours) : null, forceMajeureEventId: dto.forceMajeureEventId ?? null, recordedBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'bi.disruption_record', entity: 'disruption_advisory', entityId: a.id, after: { kind: a.kind, title: a.title, source: a.source, reference: a.reference, startsAt: a.startsAt, endsAt: a.endsAt, outageHours: dto.outageHours ?? null } });
      return this.view(a);
    });
  }

  private async load(id: string) {
    const a = await this.prisma.disruptionAdvisory.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không có bản tin');
    return a;
  }

  /** Gắn / gỡ sự kiện bất khả kháng: chỉ khi bản tin chưa xác minh, chưa huỷ */
  async link(id: string, dto: AdvisoryLinkDto, u: AuthUser) {
    const a = await this.load(id);
    this.assertPerm(u, 'BI.DISRUPTION', a.propertyId);
    if (a.voidedAt) throw new ConflictException('Bản tin đã huỷ');
    if (a.verifiedAt) throw new ConflictException({ statusCode: 409, code: 'DISRUPTION_VERIFIED', message: 'Bản tin đã xác minh: không đổi sự kiện, huỷ rồi ghi lại nếu sai' });
    if (dto.forceMajeureEventId) await this.event(a.propertyId, dto.forceMajeureEventId);
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.disruptionAdvisory.update({ where: { id }, data: { forceMajeureEventId: dto.forceMajeureEventId } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'bi.disruption_link', entity: 'disruption_advisory', entityId: id, before: { forceMajeureEventId: a.forceMajeureEventId }, after: { forceMajeureEventId: dto.forceMajeureEventId } });
      return this.view(out);
    });
  }

  /** Xác minh: người khác người ghi, đối chiếu với bản tin gốc; xác minh xong không sửa, chỉ huỷ */
  async verify(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'disruption:' + id}))`;
      const a = await tx.disruptionAdvisory.findUnique({ where: { id } });
      if (!a) throw new NotFoundException('Không có bản tin');
      this.assertPerm(u, 'BI.DISRUPTION.VERIFY', a.propertyId);
      if (a.voidedAt) throw new ConflictException('Bản tin đã huỷ');
      if (a.verifiedAt) throw new ConflictException('Bản tin đã xác minh');
      if (a.recordedBy === u.username) throw new ConflictException({ statusCode: 409, code: 'DISRUPTION_SELF_VERIFY', message: 'Người ghi không tự xác minh bản tin của mình' });
      const out = await tx.disruptionAdvisory.update({ where: { id }, data: { verifiedBy: u.username, verifiedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'bi.disruption_verify', entity: 'disruption_advisory', entityId: id, after: { title: a.title, reference: a.reference, recordedBy: a.recordedBy } });
      return this.view(out);
    });
  }

  /** Huỷ (ghi nhầm, bản tin bị đính chính): bản đã xác minh cần quyền xác minh */
  async void(id: string, reason: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'disruption:' + id}))`;
      const a = await tx.disruptionAdvisory.findUnique({ where: { id } });
      if (!a) throw new NotFoundException('Không có bản tin');
      this.assertPerm(u, a.verifiedAt ? 'BI.DISRUPTION.VERIFY' : 'BI.DISRUPTION', a.propertyId);
      if (a.voidedAt) throw new ConflictException('Bản tin đã huỷ');
      const out = await tx.disruptionAdvisory.update({ where: { id }, data: { voidedBy: u.username, voidedAt: new Date(), voidReason: reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'bi.disruption_void', entity: 'disruption_advisory', entityId: id, before: { verified: !!a.verifiedAt }, after: { reason: reason.trim() } });
      return this.view(out);
    });
  }

  // ------------------------------------------------------------ báo cáo thiệt hại

  async report(propertyId: string, q: LossReportQuery) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true, name: true } });
    if (!prop) throw new NotFoundException('Không có cơ sở ' + propertyId);
    let from: IsoDate;
    let to: IsoDate;
    if (q.eventId) {
      const e = await this.prisma.forceMajeureEvent.findUnique({ where: { id: q.eventId } });
      if (!e || e.propertyId !== propertyId) throw new NotFoundException('Không có sự kiện bất khả kháng này ở cơ sở');
      from = fromDbDate(e.startDate);
      to = fromDbDate(e.endDate);
    } else {
      if (!q.from || !q.to) throw new BadRequestException('Chọn sự kiện hoặc khoảng ngày');
      from = q.from;
      to = q.to;
    }
    if (to < from) throw new BadRequestException('Ngày kết thúc phải từ ngày bắt đầu');
    const days = nightsBetween(from, addDays(to, 1)).length;
    if (days > 92) throw new BadRequestException('Tối đa 92 ngày');

    const advisories = await this.prisma.disruptionAdvisory.findMany({
      where: { propertyId, voidedAt: null, startsAt: { lt: vnStart(addDays(to, 1)) }, OR: [{ endsAt: null }, { endsAt: { gte: vnStart(from) } }] },
      orderBy: { startsAt: 'asc' },
    });
    const events = await this.prisma.forceMajeureEvent.findMany({
      where: { propertyId, ...(q.eventId ? { id: q.eventId } : { startDate: { lte: toDbDate(to) }, endDate: { gte: toDbDate(from) } }) },
      orderBy: { startDate: 'asc' },
    });
    const evIds = events.map((e) => e.id);
    const verifiedEv = new Set(
      (await this.prisma.disruptionAdvisory.findMany({ where: { forceMajeureEventId: { in: evIds }, verifiedAt: { not: null }, voidedAt: null }, select: { forceMajeureEventId: true } })).map((a) => a.forceMajeureEventId!),
    );
    const actions = await this.prisma.forceMajeureActionLog.findMany({
      where: { eventId: { in: evIds } },
      include: { reservation: { select: { code: true, status: true, checkIn: true, checkOut: true, overbooked: true, overbookRate: true, waitlistRooms: true, rooms: { select: { ratePerNight: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    const evTitle = new Map(events.map((e) => [e.id, e.title]));

    // doanh thu phòng mất: đặt phòng huỷ / không đến được miễn phí do bất khả kháng (giá phòng × số đêm, mỗi đặt phòng một lần)
    const lostSeen = new Set<string>();
    const lines = actions.map((a) => {
      const r = a.reservation;
      let lost = 0n;
      if (a.action === ForceMajeureAction.WAIVE_FEE && (r.status === ReservationStatus.CANCELLED || r.status === ReservationStatus.NO_SHOW) && !lostSeen.has(a.reservationId)) {
        lostSeen.add(a.reservationId);
        const n = BigInt(nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut)).length);
        lost = r.rooms.length ? r.rooms.reduce((x, rr) => x + rr.ratePerNight * n, 0n) : (r.overbookRate ?? 0n) * n * BigInt(r.waitlistRooms ?? 1);
      }
      return { eventId: a.eventId, event: evTitle.get(a.eventId) ?? '', verified: verifiedEv.has(a.eventId), reservation: r.code, status: r.status, action: a.action, actionLabel: ACTION_VI[a.action], amount: a.amount, lostRoomRevenue: lost, reason: a.reason, actor: a.actor, at: a.createdAt };
    });

    // điện / nước / dầu máy phát: chi phí trong kỳ so với bình quân ngày của kỳ gốc ngay trước
    const base = biBaselineDays();
    const [cur, prev] = await Promise.all([
      this.prisma.utilityReading.groupBy({ by: ['meter', 'meterCode'], where: { propertyId, readingDate: { gte: toDbDate(from), lte: toDbDate(to) } }, _sum: { amount: true } }),
      this.prisma.utilityReading.groupBy({ by: ['meter', 'meterCode'], where: { propertyId, readingDate: { gte: toDbDate(addDays(from, -base)), lt: toDbDate(from) } }, _sum: { amount: true }, _count: { _all: true } }),
    ]);
    const prevMap = new Map(prev.map((p) => [`${p.meter}|${p.meterCode}`, p]));
    const utilities = cur.map((c) => {
      const p = prevMap.get(`${c.meter}|${c.meterCode}`);
      const s = surgeCost(c._sum.amount ?? 0n, p?._sum.amount ?? 0n, p ? base : 0, days);
      return { meter: c.meter, meterLabel: METER_VI[c.meter] ?? c.meter, meterCode: c.meterCode, actual: c._sum.amount ?? 0n, baseline: s.baseline, surge: s.surge, baselineReadings: p?._count._all ?? 0 };
    }).sort((a, b) => a.meter.localeCompare(b.meter) || a.meterCode.localeCompare(b.meterCode));

    const sum = (f: (l: (typeof lines)[number]) => bigint, verified: boolean) => lines.filter((l) => l.verified === verified).reduce((a, l) => a + f(l), 0n);
    const totals = (verified: boolean) => ({
      waivedFees: sum((l) => (l.action === ForceMajeureAction.WAIVE_FEE ? l.amount : 0n), verified),
      lostRoomRevenue: sum((l) => l.lostRoomRevenue, verified),
      distressDiscount: sum((l) => (l.action === ForceMajeureAction.DISTRESS_RATE ? l.amount : 0n), verified),
      deferredDeposits: sum((l) => (l.action === ForceMajeureAction.DEFER_DEPOSIT ? l.amount : 0n), verified),
      reservations: new Set(lines.filter((l) => l.verified === verified).map((l) => l.reservation)).size,
    });
    const outage = advisories.filter((a) => a.kind === 'GRID_OUTAGE').reduce((x, a) => x + (a.outageHours !== null ? Number(a.outageHours) : hoursBetween(a.startsAt, a.endsAt) ?? 0), 0);
    return {
      property: { id: prop.id, name: prop.name }, from, to, days, baselineDays: base, eventId: q.eventId ?? null,
      advisories: advisories.map((a) => this.view(a, evTitle)),
      events: events.map((e) => ({ id: e.id, kind: e.kind, title: e.title, startDate: fromDbDate(e.startDate), endDate: fromDbDate(e.endDate), status: e.status, reason: e.reason, verified: verifiedEv.has(e.id), declaredBy: e.declaredBy })),
      lines,
      utilities,
      outageHours: Math.round(outage * 100) / 100,
      verified: totals(true),
      unverified: totals(false),
      utilitySurge: utilities.reduce((a, u) => a + u.surge, 0n),
      unverifiedAdvisories: advisories.filter((a) => !a.verifiedAt).length,
    };
  }

  /** Bảng xuất (xlsx / csv) của báo cáo thiệt hại */
  async reportGrid(propertyId: string, q: LossReportQuery) {
    const r = await this.report(propertyId, q);
    const s = (v: bigint) => v.toString();
    const g: (string | number | null)[][] = [];
    g.push(['Báo cáo thiệt hại gián đoạn kinh doanh', r.property.name, `${fmtDate(r.from)} - ${fmtDate(r.to)}`]);
    g.push([]);
    g.push(['BẢN TIN', 'Loại', 'Nội dung', 'Nguồn', 'Số hiệu', 'Bắt đầu', 'Kết thúc', 'Giờ mất điện', 'Sự kiện BKK', 'Xác minh']);
    for (const a of r.advisories) g.push(['', a.kindLabel, a.title, a.source, a.reference, fmtDateTime(a.startsAt), a.endsAt ? fmtDateTime(a.endsAt) : '', a.outageHours, a.forceMajeureTitle ?? '', a.verifiedAt ? `${a.verifiedBy} ${fmtDateTime(a.verifiedAt)}` : 'Chưa']);
    g.push([]);
    g.push(['SỰ KIỆN BẤT KHẢ KHÁNG', 'Loại', 'Tên', 'Từ', 'Đến', 'Có bản tin xác minh']);
    for (const e of r.events) g.push(['', e.kind, e.title, fmtDate(e.startDate), fmtDate(e.endDate), e.verified ? 'Có' : 'Chưa']);
    g.push([]);
    g.push(['THAO TÁC', 'Sự kiện', 'Đặt phòng', 'Trạng thái', 'Thao tác', 'Số tiền', 'Doanh thu phòng mất', 'Lý do', 'Người làm', 'Lúc', 'Có chứng cứ']);
    for (const l of r.lines) g.push(['', l.event, l.reservation, l.status, l.actionLabel, s(l.amount), s(l.lostRoomRevenue), l.reason, l.actor, fmtDateTime(l.at), l.verified ? 'Có' : 'Chưa']);
    g.push([]);
    g.push(['ĐIỆN / NƯỚC / DẦU', 'Loại', 'Công tơ', 'Thực tế trong kỳ', `Mức bình thường (${r.baselineDays} ngày trước)`, 'Phần tăng']);
    for (const u of r.utilities) g.push(['', u.meterLabel, u.meterCode, s(u.actual), s(u.baseline), s(u.surge)]);
    g.push([]);
    g.push(['TỔNG', '', 'Có bản tin xác minh', 'Chưa xác minh']);
    g.push(['', 'Phí huỷ / không đến được miễn', s(r.verified.waivedFees), s(r.unverified.waivedFees)]);
    g.push(['', 'Doanh thu phòng mất', s(r.verified.lostRoomRevenue), s(r.unverified.lostRoomRevenue)]);
    g.push(['', 'Giảm giá gia hạn hỗ trợ', s(r.verified.distressDiscount), s(r.unverified.distressDiscount)]);
    g.push(['', 'Cọc giữ làm tín dụng', s(r.verified.deferredDeposits), s(r.unverified.deferredDeposits)]);
    g.push(['', 'Chi phí điện / nước / dầu tăng', s(r.utilitySurge), '']);
    g.push(['', 'Giờ mất điện lưới', r.outageHours, '']);
    return { grid: g, filename: `THIET_HAI_GIAN_DOAN_${propertyId}_${r.from}_${r.to}.csv`, from: r.from, to: r.to };
  }
}
