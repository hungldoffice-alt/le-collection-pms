import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma, VehicleTripPurpose } from '@lc/db';
import { addDays, fuelL100, fuelSegments, fuelVariancePct } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import type { FleetRouteDto, FuelLogDto, TripDto, VoidDto } from './dto';
import { fleetConfig, recordTripTx } from './fleet';

const vnStart = (d: string) => new Date(`${d}T00:00:00+07:00`);

/**
 * Phase 114: tuyến chuẩn, chuyến xe có công tơ mét (đưa đón tự ghi khi hoàn tất chuyến), nhật ký đổ nhiên liệu,
 * tiêu hao lít / 100 km theo đầy bình đến đầy bình và cảnh báo vượt định mức (mặc định +12%).
 */
@Injectable()
export class FleetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  private need(u: AuthUser, codes: string[], propertyId: string, what: string) {
    if (!codes.some((c) => hasPerm(u, c, propertyId))) throw new ForbiddenException(`Bạn không có quyền ${what} tại ${propertyId}`);
  }

  private async vehicleAt(vehicleId: string, propertyId: string) {
    const v = await this.prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!v || v.propertyId !== propertyId) throw new BadRequestException('Xe không thuộc cơ sở này');
    return v;
  }

  // ------------------------------------------------------------ tuyến chuẩn

  routes(propertyId: string) {
    return this.prisma.fleetRoute.findMany({ where: { propertyId }, orderBy: [{ isActive: 'desc' }, { code: 'asc' }] });
  }

  async saveRoute(propertyId: string, dto: FleetRouteDto, u: AuthUser) {
    this.need(u, ['FO.TRANSFER.CONFIG'], propertyId, 'sửa tuyến chuẩn');
    const key = { propertyId_code: { propertyId, code: dto.code } };
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.fleetRoute.findUnique({ where: key });
      const row = before
        ? await tx.fleetRoute.update({ where: { id: before.id }, data: { name: dto.name.trim(), expectedKm: new Prisma.Decimal(dto.expectedKm), isActive: dto.isActive ?? true } })
        : await tx.fleetRoute.create({ data: { propertyId, code: dto.code, name: dto.name.trim(), expectedKm: new Prisma.Decimal(dto.expectedKm), isActive: dto.isActive ?? true, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: before ? 'fleet.route.update' : 'fleet.route.create', entity: 'fleet_route', entityId: row.id, before: before ? { expectedKm: before.expectedKm.toString(), isActive: before.isActive } : undefined, after: { code: dto.code, expectedKm: dto.expectedKm, isActive: dto.isActive ?? true } });
      return row;
    });
  }

  // ------------------------------------------------------------ chuyến xe

  async trips(propertyId: string, from: string, to: string, vehicleId?: string) {
    if (from > to) throw new BadRequestException('Khoảng ngày không hợp lệ');
    return this.prisma.vehicleTrip.findMany({
      where: { propertyId, startedAt: { gte: vnStart(from), lt: vnStart(addDays(to, 1)) }, ...(vehicleId ? { vehicleId } : {}) },
      include: { vehicle: { select: { code: true, name: true } }, route: { select: { code: true, name: true } }, transferJob: { select: { guestName: true, direction: true } } },
      orderBy: [{ startedAt: 'desc' }],
      take: 500,
    });
  }

  async addTrip(propertyId: string, dto: TripDto, u: AuthUser) {
    this.need(u, ['FLEET.TRIP'], propertyId, 'ghi chuyến xe');
    await this.vehicleAt(dto.vehicleId, propertyId);
    if (dto.purpose === 'TRANSFER') throw new BadRequestException('Chuyến đưa đón khách ghi công tơ khi bấm hoàn tất chuyến');
    return this.prisma.$transaction(async (tx) => {
      const r = await recordTripTx(tx, { vehicleId: dto.vehicleId, purpose: dto.purpose as VehicleTripPurpose, routeId: dto.routeId ?? null, stops: dto.stops, driverName: dto.driverName, startedAt: dto.startedAt ? new Date(dto.startedAt) : new Date(), odometerStart: dto.odometerStart, odometerEnd: dto.odometerEnd, note: dto.note }, u.username, this.audit);
      return { ...r.trip, check: r.check };
    });
  }

  async voidTrip(id: string, dto: VoidDto, u: AuthUser) {
    const t = await this.prisma.vehicleTrip.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không có chuyến');
    this.need(u, ['FO.TRANSFER.CONFIG'], t.propertyId, 'huỷ chuyến xe');
    if (t.voidedAt) throw new ConflictException('Chuyến đã huỷ');
    // chỉ huỷ được chuyến cuối cùng của xe: huỷ chuyến giữa làm đứt chuỗi công tơ
    const later = await this.prisma.vehicleTrip.count({ where: { vehicleId: t.vehicleId, voidedAt: null, odometerEnd: { gt: t.odometerEnd } } });
    if (later) throw new ConflictException('Chỉ huỷ được chuyến gần nhất của xe; huỷ lần lượt từ chuyến mới nhất');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.vehicleTrip.update({ where: { id }, data: { voidedAt: new Date(), voidedBy: u.username, voidReason: dto.reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: t.propertyId, action: 'fleet.trip_void', entity: 'vehicle_trip', entityId: id, before: { odometerStart: t.odometerStart, odometerEnd: t.odometerEnd }, after: { reason: dto.reason.trim() }, sensitive: true });
      return out;
    });
  }

  // ------------------------------------------------------------ nhiên liệu

  async fuelLogs(propertyId: string, from: string, to: string, vehicleId?: string) {
    if (from > to) throw new BadRequestException('Khoảng ngày không hợp lệ');
    const rows = await this.prisma.vehicleFuelLog.findMany({
      where: { propertyId, filledAt: { gte: vnStart(from), lt: vnStart(addDays(to, 1)) }, ...(vehicleId ? { vehicleId } : {}) },
      include: { vehicle: { select: { code: true, name: true } } },
      orderBy: [{ filledAt: 'desc' }],
      take: 500,
    });
    return rows.map((r) => ({ ...r, liters: r.liters.toString(), amount: r.amount.toString() }));
  }

  private async segmentsOf(vehicleId: string) {
    const fills = await this.prisma.vehicleFuelLog.findMany({ where: { vehicleId, voidedAt: null }, orderBy: { odometer: 'asc' }, select: { id: true, odometer: true, liters: true, fullTank: true, filledAt: true } });
    return fuelSegments(fills.map((f) => ({ id: f.id, odometer: f.odometer, liters: Number(f.liters), fullTank: f.fullTank, filledAt: f.filledAt.toISOString() })));
  }

  async addFuel(propertyId: string, dto: FuelLogDto, u: AuthUser) {
    this.need(u, ['FLEET.FUEL'], propertyId, 'ghi đổ nhiên liệu');
    const v = await this.vehicleAt(dto.vehicleId, propertyId);
    const log = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM vehicles WHERE id = ${v.id}::uuid FOR UPDATE`;
      const last = await tx.vehicleFuelLog.findFirst({ where: { vehicleId: v.id, voidedAt: null }, orderBy: { odometer: 'desc' }, select: { odometer: true } });
      if (last && dto.odometer < last.odometer) throw new ConflictException({ statusCode: 409, code: 'ODOMETER_BACKWARDS', message: `Công tơ ${dto.odometer} nhỏ hơn lần đổ trước ${last.odometer}: kiểm tra lại số, hoặc huỷ dòng ghi sai` });
      const row = await tx.vehicleFuelLog.create({
        data: { propertyId, vehicleId: v.id, filledAt: dto.filledAt ? new Date(dto.filledAt) : new Date(), odometer: dto.odometer, liters: new Prisma.Decimal(dto.liters), amount: BigInt(dto.amount), fullTank: dto.fullTank ?? true, station: dto.station?.trim() || null, receiptNo: dto.receiptNo?.trim() || null, createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'fleet.fuel', entity: 'vehicle_fuel_log', entityId: row.id, after: { vehicle: v.code, odometer: dto.odometer, liters: dto.liters, amount: dto.amount, fullTank: dto.fullTank ?? true } });
      return row;
    });
    // đoạn đầy bình vừa khép lại (nếu có) so với định mức của xe
    const seg = (await this.segmentsOf(v.id)).find((s) => s.toFillId === log.id) ?? null;
    const baseline = v.fuelBaselineL100 ? Number(v.fuelBaselineL100) : null;
    const variancePct = seg ? fuelVariancePct(seg.l100, baseline) : null;
    const flagged = variancePct !== null && variancePct > fleetConfig().fuelVariancePct;
    if (flagged && seg) {
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, propertyId, action: 'fleet.fuel_variance', entity: 'vehicle_fuel_log', entityId: log.id, after: { vehicle: v.code, l100: seg.l100, baseline, variancePct, km: seg.km, liters: seg.liters } }));
      await this.hooks?.enqueue('fleet.fuel_variance', process.env.FLEET_WEBHOOK_URL, { propertyId, vehicle: v.code, l100: seg.l100, baseline, variancePct, km: seg.km, liters: seg.liters }).catch(() => undefined);
    }
    return { ...log, liters: log.liters.toString(), amount: log.amount.toString(), segment: seg, baseline, variancePct, flagged };
  }

  async voidFuel(id: string, dto: VoidDto, u: AuthUser) {
    const f = await this.prisma.vehicleFuelLog.findUnique({ where: { id } });
    if (!f) throw new NotFoundException('Không có dòng đổ nhiên liệu');
    this.need(u, ['FO.TRANSFER.CONFIG'], f.propertyId, 'huỷ dòng đổ nhiên liệu');
    if (f.voidedAt) throw new ConflictException('Dòng đã huỷ');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.vehicleFuelLog.update({ where: { id }, data: { voidedAt: new Date(), voidedBy: u.username, voidReason: dto.reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: f.propertyId, action: 'fleet.fuel_void', entity: 'vehicle_fuel_log', entityId: id, before: { odometer: f.odometer, liters: f.liters.toString(), amount: f.amount.toString() }, after: { reason: dto.reason.trim() }, sensitive: true });
      return { ...out, liters: out.liters.toString(), amount: out.amount.toString() };
    });
  }

  // ------------------------------------------------------------ báo cáo

  /** Mỗi xe trong kỳ: km theo chuyến, km không có chuyến, chuyến vượt tuyến chuẩn, lít, tiền, L/100km so với định mức */
  async report(propertyId: string, from: string, to: string) {
    if (from > to) throw new BadRequestException('Khoảng ngày không hợp lệ');
    const cfg = fleetConfig();
    const [vehicles, trips, fuel] = await Promise.all([
      this.prisma.vehicle.findMany({ where: { propertyId }, orderBy: { code: 'asc' } }),
      this.prisma.vehicleTrip.findMany({ where: { propertyId, voidedAt: null, startedAt: { gte: vnStart(from), lt: vnStart(addDays(to, 1)) } }, select: { vehicleId: true, distanceKm: true, gapKm: true, overBaseline: true } }),
      this.prisma.vehicleFuelLog.findMany({ where: { propertyId, voidedAt: null, filledAt: { gte: vnStart(from), lt: vnStart(addDays(to, 1)) } }, select: { vehicleId: true, liters: true, amount: true } }),
    ]);
    const lo = vnStart(from).toISOString();
    const hi = vnStart(addDays(to, 1)).toISOString();
    const rows = [];
    for (const v of vehicles) {
      const t = trips.filter((x) => x.vehicleId === v.id);
      const f = fuel.filter((x) => x.vehicleId === v.id);
      const segs = (await this.segmentsOf(v.id)).filter((s) => s.filledAt >= lo && s.filledAt < hi);
      const l100 = fuelL100(segs);
      const baseline = v.fuelBaselineL100 ? Number(v.fuelBaselineL100) : null;
      const variancePct = fuelVariancePct(l100, baseline);
      const lastTrip = await this.prisma.vehicleTrip.findFirst({ where: { vehicleId: v.id, voidedAt: null }, orderBy: { odometerEnd: 'desc' }, select: { odometerEnd: true } });
      rows.push({
        vehicleId: v.id, code: v.code, name: v.name, plate: v.plate, isActive: v.isActive, trackOdometer: v.trackOdometer, baseline, lastOdometer: lastTrip?.odometerEnd ?? null,
        trips: t.length, km: t.reduce((a, x) => a + x.distanceKm, 0), gapKm: t.reduce((a, x) => a + x.gapKm, 0), gapTrips: t.filter((x) => x.gapKm > cfg.gapToleranceKm).length, overBaselineTrips: t.filter((x) => x.overBaseline).length,
        fills: f.length, liters: Math.round(f.reduce((a, x) => a + Number(x.liters), 0) * 100) / 100, amount: f.reduce((a, x) => a + x.amount, 0n).toString(),
        segments: segs.length, l100, variancePct, flagged: variancePct !== null && variancePct > cfg.fuelVariancePct,
        flaggedSegments: segs.filter((s) => { const p = fuelVariancePct(s.l100, baseline); return p !== null && p > cfg.fuelVariancePct; }).length,
      });
    }
    return { propertyId, from, to, config: cfg, rows };
  }
}
