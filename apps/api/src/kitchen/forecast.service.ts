import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma, PropertyKind, PropertyStatus, ReservationStatus } from '@lc/db';
import { addDays, BREAKFAST_FORECAST_DEFAULT_AT, breakfastForecast, breakfastForecastDue, forecastAccuracyPct, fromDbDate, toDbDate, type ForecastStay, type IsoDate } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

const at = () => process.env.BREAKFAST_FORECAST_AT || BREAKFAST_FORECAST_DEFAULT_AT;
const webhook = () => process.env.BREAKFAST_FORECAST_WEBHOOK_URL || null;

/**
 * Phase 126: dự báo suất ăn sáng ngày mai cho bếp, mặc định 18:00 giờ Việt Nam (BREAKFAST_FORECAST_AT).
 * Tính mọi đặt phòng ngủ đêm trước ngày phục vụ với gói bữa có ăn sáng (BB, HB, FB): khách đang ở (ở tiếp hoặc trả phòng sáng đó)
 * và khách dự kiến đến chưa nhận phòng. Chia người lớn / trẻ em, gói bữa, quốc tịch khách đứng tên. Chỉ số lượng, không tên khách.
 * Lưu một bản chụp mỗi cơ sở mỗi ngày phục vụ (tính lại thì tăng số lần), gửi realtime cho bếp và webhook nếu có.
 */
@Injectable()
export class BreakfastForecastService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('BreakfastForecast');
  private timer?: NodeJS.Timeout;
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.runDue().catch((e) => this.log.error(e)), 5 * 60_000);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Đến giờ thì lập dự báo cho mọi cơ sở lưu trú đang hoạt động chưa có bản chụp của ngày mai */
  async runDue(now = Date.now()) {
    const d = breakfastForecastDue(now, at());
    if (!d.due) return { generated: 0 };
    const props = await this.prisma.property.findMany({ where: { status: PropertyStatus.ACTIVE, kind: { not: PropertyKind.SPA } }, select: { id: true } });
    const have = new Set((await this.prisma.breakfastForecast.findMany({ where: { serviceDate: toDbDate(d.serviceDate) }, select: { propertyId: true } })).map((x) => x.propertyId));
    let generated = 0;
    for (const p of props) {
      if (have.has(p.id)) continue;
      await this.generate(p.id, d.serviceDate, 'system');
      generated++;
    }
    return { generated };
  }

  /** Ngày phục vụ mặc định: ngày sau ngày kinh doanh hiện tại của cơ sở */
  private async defaultDate(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở này');
    return { serviceDate: addDays(fromDbDate(p.businessDate), 1), businessDate: fromDbDate(p.businessDate) };
  }

  /** Tính dự báo tại thời điểm gọi (chưa lưu) */
  async compute(propertyId: string, serviceDate: IsoDate) {
    const { businessDate } = await this.defaultDate(propertyId);
    const night = addDays(serviceDate, -1);
    const rs = await this.prisma.reservation.findMany({
      where: {
        propertyId, checkIn: { lte: toDbDate(night) }, checkOut: { gt: toDbDate(night) },
        OR: [{ status: ReservationStatus.CHECKED_IN }, { status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.TENTATIVE] }, checkIn: { gte: toDbDate(businessDate) } }],
      },
      select: { status: true, mealPlan: true, adults: true, children: true, guest: { select: { nationality: true } }, _count: { select: { rooms: true } } },
    });
    const stays: ForecastStay[] = rs.map((r) => ({ kind: r.status === ReservationStatus.CHECKED_IN ? 'IN_HOUSE' : 'ARRIVAL', mealPlan: r.mealPlan, adults: r.adults, children: r.children, nationality: r.guest.nationality, rooms: r._count.rooms || 1 }));
    return breakfastForecast(stays);
  }

  async generate(propertyId: string, serviceDate: IsoDate, actor: string) {
    const f = await this.compute(propertyId, serviceDate);
    const json = (x: unknown) => x as Prisma.InputJsonValue;
    const data = { rooms: f.rooms, adults: f.adults, children: f.children, inHouse: json(f.inHouse), arrivals: json(f.arrivals), byMealPlan: json(f.byMealPlan), byNationality: json(f.byNationality), generatedBy: actor, generatedAt: new Date() };
    const saved = await this.prisma.$transaction(async (tx) => {
      const prev = await tx.breakfastForecast.findUnique({ where: { propertyId_serviceDate: { propertyId, serviceDate: toDbDate(serviceDate) } } });
      const row = prev
        ? await tx.breakfastForecast.update({ where: { id: prev.id }, data: { ...data, revision: prev.revision + 1 } })
        : await tx.breakfastForecast.create({ data: { propertyId, serviceDate: toDbDate(serviceDate), ...data } });
      await this.audit.log(tx, { actor, propertyId, action: 'breakfast.forecast', entity: 'breakfast_forecast', entityId: row.id, before: prev ? { adults: prev.adults, children: prev.children, revision: prev.revision } : undefined, after: { serviceDate, rooms: f.rooms, adults: f.adults, children: f.children, revision: row.revision } });
      return row;
    });
    const payload = { propertyId, serviceDate, rooms: f.rooms, adults: f.adults, children: f.children, inHouse: f.inHouse, arrivals: f.arrivals, byMealPlan: f.byMealPlan, byNationality: f.byNationality, revision: saved.revision };
    this.rt?.emit([`property:${propertyId}`], 'breakfast.forecast', payload);
    const url = webhook();
    if (url) void this.hooks?.enqueue('breakfast.forecast', url, payload).catch((e) => this.log.warn(`Xếp dự báo ăn sáng vào hàng đợi webhook lỗi: ${(e as Error).message}`));
    return this.view(saved);
  }

  private view(r: { id: string; propertyId: string; serviceDate: Date; rooms: number; adults: number; children: number; inHouse: unknown; arrivals: unknown; byMealPlan: unknown; byNationality: unknown; revision: number; generatedBy: string; generatedAt: Date }) {
    return { ...r, serviceDate: fromDbDate(r.serviceDate) };
  }

  /** Số đã phục vụ thực tế (phiếu ăn sáng đã soát): trong tiêu chuẩn và suất thêm */
  private async actual(propertyId: string, date: IsoDate) {
    const a = await this.prisma.breakfastCheck.aggregate({ where: { propertyId, date: toDbDate(date) }, _sum: { adults: true, children: true, extraAdults: true, extraChildren: true } });
    const total = (a._sum.adults ?? 0) + (a._sum.children ?? 0);
    const extra = (a._sum.extraAdults ?? 0) + (a._sum.extraChildren ?? 0);
    return { served: total, entitledServed: total - extra, extra };
  }

  /** Bản chụp đã lưu (nếu có), số tính lại lúc này và số đã phục vụ của một ngày */
  async get(propertyId: string, dateIn?: string) {
    const serviceDate = (dateIn ?? (await this.defaultDate(propertyId)).serviceDate) as IsoDate;
    const [snap, live, actual] = await Promise.all([
      this.prisma.breakfastForecast.findUnique({ where: { propertyId_serviceDate: { propertyId, serviceDate: toDbDate(serviceDate) } } }),
      this.compute(propertyId, serviceDate),
      this.actual(propertyId, serviceDate),
    ]);
    const covers = snap ? snap.adults + snap.children : null;
    return {
      propertyId, serviceDate, at: at(),
      snapshot: snap ? this.view(snap) : null,
      live,
      changedSinceSnapshot: snap ? live.adults + live.children - (covers ?? 0) : null,
      actual: { ...actual, accuracyPct: covers !== null && actual.served > 0 ? forecastAccuracyPct(covers, actual.entitledServed) : null },
    };
  }

  /** Lập / tính lại dự báo bằng tay (trước ngày phục vụ) */
  async run(propertyId: string, dateIn: string | undefined, actor: string) {
    const { serviceDate, businessDate } = await this.defaultDate(propertyId);
    const d = (dateIn ?? serviceDate) as IsoDate;
    if (d <= businessDate) throw new ConflictException('Chỉ lập dự báo cho ngày phục vụ sau ngày kinh doanh hiện tại');
    if (d > addDays(businessDate, 14)) throw new BadRequestException('Dự báo tối đa 14 ngày tới');
    return this.generate(propertyId, d, actor);
  }

  /** Lịch sử dự báo so với thực tế phục vụ */
  async history(propertyId: string, from: string, to: string) {
    if (to < from) throw new BadRequestException('Đến ngày phải sau từ ngày');
    const rows = await this.prisma.breakfastForecast.findMany({ where: { propertyId, serviceDate: { gte: toDbDate(from as IsoDate), lte: toDbDate(to as IsoDate) } }, orderBy: { serviceDate: 'desc' }, take: 120 });
    const checks = await this.prisma.breakfastCheck.groupBy({ by: ['date'], where: { propertyId, date: { gte: toDbDate(from as IsoDate), lte: toDbDate(to as IsoDate) } }, _sum: { adults: true, children: true, extraAdults: true, extraChildren: true } });
    const byDate = new Map(checks.map((c) => [fromDbDate(c.date), c._sum]));
    return rows.map((r) => {
      const d = fromDbDate(r.serviceDate);
      const c = byDate.get(d);
      const served = (c?.adults ?? 0) + (c?.children ?? 0);
      const extra = (c?.extraAdults ?? 0) + (c?.extraChildren ?? 0);
      return { serviceDate: d, rooms: r.rooms, adults: r.adults, children: r.children, covers: r.adults + r.children, revision: r.revision, generatedBy: r.generatedBy, generatedAt: r.generatedAt, served, extra, accuracyPct: served > 0 ? forecastAccuracyPct(r.adults + r.children, served - extra) : null };
    });
  }
}
