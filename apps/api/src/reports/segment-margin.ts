import { BadRequestException, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Query, Res } from '@nestjs/common';
import { IsDateString, IsIn, IsOptional } from 'class-validator';
import type { Response } from 'express';
import { ReservationStatus, Role, RoomKind, StockDocStatus, StockDocType } from '@lc/db';
import {
  addDays, contributionRow, cporOf, fmtDate, fromDbDate, hasRooms, IC_SOURCE, nightsBetween, prorate, segmentOf, SEGMENT_LABEL, SEGMENTS, toDbDate,
  type IsoDate, type Segment, type SegmentAcc,
} from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ExportService } from '../common/export.service';
import { PrismaService } from '../prisma/prisma.service';

export class SegmentQuery {
  @IsDateString() from!: string;
  @IsDateString() to!: string;
  @IsOptional() @IsIn(['xlsx', 'csv']) format?: string;
}

const SOLD = [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT];
const MAX_DAYS = 366;
/** Phần điện nước tính cho khối phòng (còn lại là nhà hàng, spa, khu chung) */
export const utilityRoomsPct = () => Math.min(100, Math.max(0, Number(process.env.SEGMENT_UTILITY_ROOMS_PCT ?? 60) || 0));
/** Từ số đêm này trở lên là lưu trú dài ngày */
export const longStayNights = () => Math.max(2, Number(process.env.SEGMENT_LONG_STAY_NIGHTS ?? 14) || 14);

type Row = ReturnType<typeof contributionRow>;
type CommissionBasis = 'ACCRUED' | 'CONTRACT' | 'CHANNEL' | 'NONE';

export interface VariableCost {
  supplies: bigint;
  laundry: bigint;
  utilities: bigint;
  utilityPct: number;
  total: bigint;
  occupiedNights: number;
  cpor: bigint;
}

const empty = (segment: Segment): SegmentAcc => ({ segment, bookings: 0, roomNights: 0, compNights: 0, netRevenue: 0n, promo: 0n, commission: 0n });

/** Cộng nhiều dòng (nhiều cơ sở, mỗi cơ sở một CPOR riêng) rồi tính lại các chỉ số tỷ lệ */
export function sumRows(rows: Row[], segment: Segment): Row {
  const a = empty(segment);
  let variableCost = 0n;
  let compCost = 0n;
  for (const r of rows) {
    a.bookings += r.bookings; a.roomNights += r.roomNights; a.compNights += r.compNights;
    a.netRevenue += r.netRevenue; a.promo += r.promo; a.commission += r.commission;
    variableCost += r.variableCost; compCost += r.compCost;
  }
  const gross = a.netRevenue + a.promo;
  const contribution = gross - a.promo - a.commission - variableCost;
  const paid = a.roomNights - a.compNights;
  return {
    ...a, gross, variableCost, compCost, contribution,
    adr: paid > 0 ? a.netRevenue / BigInt(paid) : 0n,
    contributionPerNight: a.roomNights > 0 ? contribution / BigInt(a.roomNights) : 0n,
    marginBp: gross > 0n ? Number((contribution * 10000n) / gross) : null,
  };
}

/**
 * Phase 148: lợi nhuận góp theo phân khúc khách của một cơ sở trong kỳ.
 * - Doanh thu: dòng tiền phòng đã ghi folio (net, chưa phí phục vụ / VAT) theo ngày kinh doanh trong kỳ.
 * - Khuyến mãi: phần giá gốc bị giảm khi áp mã (nhật ký reservation.promo) và đêm miễn phí của đoàn (FOC), quy về net, chia theo đêm trong kỳ.
 * - Hoa hồng: hoa hồng đại lý đã ghi nhận (chia theo đêm), chưa có thì theo hợp đồng giá, không có thì theo % hoa hồng khai cho kênh (Phase 117).
 * - Chi phí biến đổi mỗi đêm phòng (CPOR): vật tư xuất kho cho khối phòng + giặt là / nước nội bộ (632 ROOMS) + điện nước × tỷ lệ khối phòng,
 *   chia cho số đêm phòng có khách (kể cả nội bộ / khách mời vì vẫn tốn vật tư).
 */
@Injectable()
export class SegmentMarginService {
  constructor(private readonly prisma: PrismaService) {}

  private range(q: SegmentQuery): { from: IsoDate; to: IsoDate } {
    const from = q.from.slice(0, 10) as IsoDate;
    const to = q.to.slice(0, 10) as IsoDate;
    if (to < from) throw new BadRequestException('Ngày cuối kỳ phải sau ngày đầu kỳ');
    if (nightsBetween(from, addDays(to, 1)).length > MAX_DAYS) throw new BadRequestException(`Kỳ báo cáo tối đa ${MAX_DAYS} ngày`);
    return { from, to };
  }

  async variableCost(pid: string, from: IsoDate, to: IsoDate): Promise<VariableCost> {
    const d0 = toDbDate(from);
    const d1 = toDbDate(to);
    const [occupiedNights, supplies, ic, util] = await Promise.all([
      this.prisma.roomNight.count({ where: { propertyId: pid, kind: 'OCCUPIED', night: { gte: d0, lte: d1 }, room: { kind: { not: RoomKind.WHOLE_VILLA } } } }),
      this.prisma.stockDocLine.aggregate({ where: { doc: { propertyId: pid, type: StockDocType.ISSUE, status: StockDocStatus.POSTED, usaliDept: 'ROOMS', docDate: { gte: d0, lte: d1 } } }, _sum: { amount: true } }),
      this.prisma.glLine.aggregate({
        where: { propertyId: pid, usaliDept: 'ROOMS', accountCode: { startsWith: '632' }, postingDate: { gte: d0, lte: d1 }, entry: { OR: [{ source: IC_SOURCE }, { reversalOf: { source: IC_SOURCE } }] } },
        _sum: { debit: true, credit: true },
      }),
      this.prisma.utilityReading.aggregate({ where: { propertyId: pid, readingDate: { gte: d0, lte: d1 } }, _sum: { amount: true } }),
    ]);
    const pct = utilityRoomsPct();
    const s = supplies._sum.amount ?? 0n;
    const laundry = (ic._sum.debit ?? 0n) - (ic._sum.credit ?? 0n);
    const utilities = ((util._sum.amount ?? 0n) * BigInt(pct)) / 100n;
    const total = s + laundry + utilities;
    return { supplies: s, laundry, utilities, utilityPct: pct, total, occupiedNights, cpor: cporOf(total, occupiedNights) };
  }

  /** Tính cho một cơ sở (không kiểm quyền) */
  async compute(pid: string, from: IsoDate, to: IsoDate) {
    const d0 = toDbDate(from);
    const d1 = toDbDate(to);
    const longStay = longStayNights();
    const [nights, lines, sources, cost] = await Promise.all([
      this.prisma.roomNight.findMany({
        where: { propertyId: pid, kind: 'OCCUPIED', night: { gte: d0, lte: d1 }, room: { kind: { not: RoomKind.WHOLE_VILLA } }, reservationRoom: { reservation: { houseUse: false, status: { in: SOLD } } } },
        select: {
          night: true,
          reservationRoomId: true,
          reservationRoom: {
            select: {
              ratePerNight: true, reservationId: true,
              nightRates: { where: { night: { gte: d0, lte: d1 } }, select: { night: true, rate: true } },
              focGrants: { where: { night: { gte: d0, lte: d1 } }, select: { night: true, originalRate: true } },
            },
          },
        },
      }),
      this.prisma.folioLine.findMany({
        where: { propertyId: pid, department: 'ROOM', businessDate: { gte: d0, lte: d1 }, folio: { reservationId: { not: null } } },
        select: { net: true, gross: true, folio: { select: { reservationId: true } } },
      }),
      this.prisma.bookingSource.findMany({ where: { propertyId: pid }, select: { name: true, kind: true, commissionBp: true } }),
      this.variableCost(pid, from, to),
    ]);
    const srcOf = new Map(sources.map((s) => [s.name, s]));

    // đêm trong kỳ, đêm miễn phí, giá gốc của đêm FOC theo đặt phòng
    const per = new Map<string, { nights: number; comp: number; focGross: bigint; net: bigint; gross: bigint }>();
    const slot = (id: string) => {
      let v = per.get(id);
      if (!v) per.set(id, (v = { nights: 0, comp: 0, focGross: 0n, net: 0n, gross: 0n }));
      return v;
    };
    for (const n of nights) {
      const rr = n.reservationRoom;
      if (!rr) continue;
      const d = fromDbDate(n.night);
      const v = slot(rr.reservationId);
      v.nights += 1;
      const foc = rr.focGrants.find((g) => fromDbDate(g.night) === d);
      const rate = rr.nightRates.find((x) => fromDbDate(x.night) === d)?.rate ?? rr.ratePerNight;
      if (foc) { v.comp += 1; v.focGross += foc.originalRate; }
      else if (rate === 0n) v.comp += 1;
    }
    let propNet = 0n;
    let propGross = 0n;
    for (const l of lines) {
      const id = l.folio.reservationId!;
      const v = slot(id);
      v.net += l.net; v.gross += l.gross;
      propNet += l.net; propGross += l.gross;
    }
    const ids = [...per.keys()];
    if (!ids.length) {
      const rows = SEGMENTS.map((s) => contributionRow(empty(s), cost.cpor));
      return { propertyId: pid, from, to, cost, rows, totals: sumRows(rows, 'DIRECT'), longStayNights: longStay, commissionBasis: { ACCRUED: 0, CONTRACT: 0, CHANNEL: 0, NONE: 0 } };
    }
    const [resv, rooms, commissions, promoLogs] = await Promise.all([
      this.prisma.reservation.findMany({
        where: { id: { in: ids } },
        select: { id: true, channel: true, segment: true, eventId: true, houseUse: true, status: true, checkIn: true, checkOut: true, agent: { select: { kind: true, name: true } }, contractId: true },
      }),
      this.prisma.reservationRoom.findMany({ where: { reservationId: { in: ids } }, select: { id: true, reservationId: true } }),
      this.prisma.commission.findMany({ where: { reservationId: { in: ids } }, select: { reservationId: true, amount: true } }),
      this.prisma.auditLog.findMany({ where: { action: 'reservation.promo', entity: 'reservation', entityId: { in: ids } }, select: { entityId: true, after: true } }),
    ]);
    const contractIds = [...new Set(resv.map((r) => r.contractId).filter((c): c is string => !!c))];
    const contracts = contractIds.length ? await this.prisma.salesContract.findMany({ where: { id: { in: contractIds } }, select: { id: true, commissionBp: true } }) : [];
    const contractBp = new Map(contracts.map((c) => [c.id, c.commissionBp]));
    const totalNightsRows = rooms.length
      ? await this.prisma.roomNight.groupBy({ by: ['reservationRoomId'], where: { reservationRoomId: { in: rooms.map((r) => r.id) }, kind: 'OCCUPIED' }, _count: { _all: true } })
      : [];
    const rrRes = new Map(rooms.map((r) => [r.id, r.reservationId]));
    const totalNights = new Map<string, number>();
    for (const g of totalNightsRows) {
      const rid = rrRes.get(g.reservationRoomId!);
      if (rid) totalNights.set(rid, (totalNights.get(rid) ?? 0) + g._count._all);
    }
    const commissionOf = new Map(commissions.map((c) => [c.reservationId, c.amount]));
    const promoGross = new Map<string, bigint>();
    for (const p of promoLogs) {
      const rooms = ((p.after as { rooms?: { base?: string; rate?: string }[] } | null)?.rooms ?? []);
      let disc = 0n;
      for (const r of rooms) {
        try { disc += BigInt(r.base ?? '0') - BigInt(r.rate ?? '0'); } catch { /* nhật ký cũ thiếu số: bỏ qua */ }
      }
      if (disc > 0n && p.entityId) promoGross.set(p.entityId, (promoGross.get(p.entityId) ?? 0n) + disc);
    }
    const toNet = (gross: bigint, v: { net: bigint; gross: bigint }) => {
      if (v.gross > 0n) return (gross * v.net) / v.gross;
      if (propGross > 0n) return (gross * propNet) / propGross;
      return gross;
    };

    const acc = new Map<Segment, SegmentAcc>(SEGMENTS.map((s) => [s, empty(s)]));
    const basis: Record<CommissionBasis, number> = { ACCRUED: 0, CONTRACT: 0, CHANNEL: 0, NONE: 0 };
    for (const r of resv) {
      if (r.houseUse || !SOLD.includes(r.status as (typeof SOLD)[number])) continue;
      const v = per.get(r.id)!;
      const stay = nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut)).length;
      const src = srcOf.get(r.channel);
      const seg = segmentOf({ channel: r.channel, sourceKind: src?.kind ?? null, agentKind: r.agent?.kind ?? null, agentName: r.agent?.name ?? null, segment: r.segment, nights: stay, eventId: r.eventId, longStayNights: longStay });
      const a = acc.get(seg)!;
      const whole = totalNights.get(r.id) ?? 0;
      a.bookings += 1;
      a.roomNights += v.nights;
      a.compNights += v.comp;
      a.netRevenue += v.net;
      const promo = prorate(toNet(promoGross.get(r.id) ?? 0n, v), v.nights, whole) + toNet(v.focGross, v);
      a.promo += promo;
      let commission = 0n;
      const accrued = commissionOf.get(r.id);
      if (accrued !== undefined) { commission = prorate(accrued, v.nights, whole); basis.ACCRUED += 1; }
      else if (r.contractId && (contractBp.get(r.contractId) ?? 0) > 0) { commission = (v.net * BigInt(contractBp.get(r.contractId)!)) / 10000n; basis.CONTRACT += 1; }
      else if (src?.commissionBp) { commission = (v.net * BigInt(src.commissionBp)) / 10000n; basis.CHANNEL += 1; }
      else basis.NONE += 1;
      a.commission += commission > 0n ? commission : 0n;
    }
    const rows = SEGMENTS.map((s) => contributionRow(acc.get(s)!, cost.cpor));
    return { propertyId: pid, from, to, cost, rows, totals: sumRows(rows, 'DIRECT'), longStayNights: longStay, commissionBasis: basis };
  }

  async property(pid: string, q: SegmentQuery, u: AuthUser) {
    if (!hasPerm(u, 'RM.SEGMENT', pid)) throw new ForbiddenException(`Bạn chưa được xem lợi nhuận theo phân khúc tại ${pid} (RM.SEGMENT)`);
    const p = await this.prisma.property.findUnique({ where: { id: pid }, select: { id: true, name: true, kind: true } });
    if (!p || !hasRooms(p.kind)) throw new NotFoundException('Không có cơ sở lưu trú');
    const { from, to } = this.range(q);
    return { property: { id: p.id, name: p.name }, ...(await this.compute(pid, from, to)) };
  }

  /** Toàn chuỗi: các cơ sở lưu trú người dùng được xem; mỗi cơ sở dùng CPOR của chính nó */
  async chain(q: SegmentQuery, u: AuthUser) {
    const { from, to } = this.range(q);
    const props = (await this.prisma.property.findMany({ select: { id: true, name: true, kind: true }, orderBy: { id: 'asc' } })).filter((p) => hasRooms(p.kind) && hasPerm(u, 'RM.SEGMENT', p.id));
    if (!props.length) throw new ForbiddenException('Bạn chưa được xem lợi nhuận theo phân khúc ở cơ sở nào (RM.SEGMENT)');
    const each: ({ property: { id: string; name: string } } & Awaited<ReturnType<SegmentMarginService['compute']>>)[] = [];
    for (const p of props) each.push({ property: { id: p.id, name: p.name }, ...(await this.compute(p.id, from, to)) });
    const rows = SEGMENTS.map((s) => sumRows(each.map((e) => e.rows.find((r) => r.segment === s)!), s));
    return {
      from, to, rows, totals: sumRows(rows, 'DIRECT'),
      properties: each.map((e) => ({ ...e.property, cpor: e.cost.cpor, occupiedNights: e.cost.occupiedNights, variableCost: e.cost.total, contribution: e.totals.contribution, gross: e.totals.gross, marginBp: e.totals.marginBp })),
      longStayNights: longStayNights(), utilityPct: utilityRoomsPct(),
    };
  }

  /** Bảng tải về: một dòng mỗi phân khúc + dòng tổng */
  table(title: string, subtitle: string, rows: Row[], totals: Row) {
    const line = (r: Row, label: string) => ({
      segment: label, bookings: r.bookings, roomNights: r.roomNights, compNights: r.compNights, gross: r.gross, promo: r.promo, netRevenue: r.netRevenue,
      commission: r.commission, variableCost: r.variableCost, contribution: r.contribution, adr: r.adr, contributionPerNight: r.contributionPerNight,
      margin: r.marginBp === null ? null : r.marginBp / 100,
    });
    return {
      title, subtitle,
      columns: [
        { key: 'segment', label: 'Phân khúc' }, { key: 'bookings', label: 'Số đặt phòng', type: 'int' as const }, { key: 'roomNights', label: 'Đêm phòng', type: 'int' as const },
        { key: 'compNights', label: 'Đêm miễn phí', type: 'int' as const }, { key: 'gross', label: 'Doanh thu theo giá gốc', type: 'money' as const }, { key: 'promo', label: 'Khuyến mãi, miễn phí', type: 'money' as const },
        { key: 'netRevenue', label: 'Doanh thu phòng (net)', type: 'money' as const }, { key: 'commission', label: 'Hoa hồng kênh', type: 'money' as const },
        { key: 'variableCost', label: 'Chi phí biến đổi (CPOR × đêm)', type: 'money' as const }, { key: 'contribution', label: 'Lợi nhuận góp', type: 'money' as const },
        { key: 'adr', label: 'Giá bình quân (net)', type: 'money' as const }, { key: 'contributionPerNight', label: 'Lợi nhuận góp mỗi đêm', type: 'money' as const }, { key: 'margin', label: 'Biên lợi nhuận góp', type: 'percent' as const },
      ],
      rows: rows.map((r) => line(r, SEGMENT_LABEL[r.segment])),
      totals: line(totals, 'Tổng'),
    };
  }
}

const VIEW: Role[] = [Role.MANAGER, Role.ACCOUNTANT, Role.SALES];

@Controller()
export class SegmentMarginController {
  constructor(private readonly svc: SegmentMarginService, private readonly ex: ExportService) {}

  @Allow(VIEW, 'any') @Perm('RM.SEGMENT') @Get('segment-margin')
  chain(@Query() q: SegmentQuery, @CurrentUser() u: AuthUser) {
    return this.svc.chain(q, u);
  }

  @Allow(VIEW, 'any') @Perm('RM.SEGMENT') @Get('segment-margin/export')
  async chainExport(@Query() q: SegmentQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const r = await this.svc.chain(q, u);
    const subtitle = `Toàn chuỗi (${r.properties.length} cơ sở) · ${fmtDate(r.from)} – ${fmtDate(r.to)} · điện nước tính ${r.utilityPct}% cho khối phòng`;
    return this.ex.send(res, u, q.format, { module: 'LOI_NHUAN_PHAN_KHUC', propertyId: null, title: 'Lợi nhuận góp theo phân khúc khách', subtitle, date: r.to, table: this.svc.table('Lợi nhuận góp theo phân khúc khách', subtitle, r.rows, r.totals) });
  }

  @Allow(VIEW, 'any') @Perm('RM.SEGMENT') @Get('properties/:pid/segment-margin')
  property(@Param('pid') pid: string, @Query() q: SegmentQuery, @CurrentUser() u: AuthUser) {
    return this.svc.property(pid, q, u);
  }

  @Allow(VIEW, 'any') @Perm('RM.SEGMENT') @Get('properties/:pid/segment-margin/export')
  async propertyExport(@Param('pid') pid: string, @Query() q: SegmentQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const r = await this.svc.property(pid, q, u);
    const subtitle = `${r.property.name} · ${fmtDate(r.from)} – ${fmtDate(r.to)} · CPOR ${r.cost.cpor.toLocaleString('vi-VN')} đ/đêm (${r.cost.occupiedNights} đêm có khách)`;
    return this.ex.send(res, u, q.format, { module: 'LOI_NHUAN_PHAN_KHUC', propertyId: pid, title: 'Lợi nhuận góp theo phân khúc khách', subtitle, date: r.to, table: this.svc.table('Lợi nhuận góp theo phân khúc khách', subtitle, r.rows, r.totals) });
  }
}
