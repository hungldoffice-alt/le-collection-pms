import { Controller, Get, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional, Query } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { delayHours, shipmentEta, fromDbDate, IN_TRANSIT_STATUSES, isDelayed, type ShipmentStatus } from '@lc/shared';
import { can, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { big, delayGraceHours, FREIGHT_VIEW, GIT, packagingCreditDays, scanIntervalMs, transitLeadDays, type Db } from './common';

export class TransitQuery {
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string;
}

const IN_TRANSIT = IN_TRANSIT_STATUSES as ShipmentStatus[];

/** Số lô đang đi đường quá giờ đến (đã được lượt quét báo) có hàng của cơ sở: dùng cho chuông việc cần làm */
export async function delayedShipmentCount(db: Db, propertyId: string) {
  return db.freightShipment.count({ where: { status: 'DEPARTED', delayAlertedAt: { not: null }, OR: [{ propertyId }, { lines: { some: { propertyId } } }] } });
}

/**
 * Phase 174: sổ hàng đi đường. Giá trị từng dòng chưa dỡ (hàng + cước phân bổ) theo cơ sở, đối chiếu số dư TK 151 trên sổ cái;
 * lượt quét báo lô quá giờ đến dự kiến (giờ đã khai, không có thì ngày tàu chạy + ISLAND_TRANSIT_LEAD_DAYS) + FREIGHT_DELAY_GRACE_HOURS.
 */
@Injectable()
export class FreightTransitService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('FreightTransit');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = scanIntervalMs();
    if (every > 0) {
      this.timer = setInterval(() => void this.scan().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async ledger(u: AuthUser, q: TransitQuery, now = new Date()) {
    const lines = await this.prisma.freightShipmentLine.findMany({
      where: { unloadedAt: null, shipment: { status: { in: IN_TRANSIT } }, ...(q.propertyId ? { propertyId: q.propertyId } : {}) },
      include: { shipment: { select: { id: true, code: true, status: true, originHub: true, mode: true, departedOn: true, etaAt: true, arrivedAt: true, etaRevisions: true, carrier: { select: { name: true } } } }, item: { select: { code: true, name: true, unit: true } }, order: { select: { orderNo: true, supplier: { select: { name: true } } } } },
      orderBy: [{ propertyId: 'asc' }],
    });
    const mine = lines.filter((l) => can(u, FREIGHT_VIEW, l.propertyId));
    const lead = transitLeadDays();
    const grace = delayGraceHours();
    const props = [...new Set(mine.map((l) => l.propertyId))];
    if (q.propertyId && !props.includes(q.propertyId) && can(u, FREIGHT_VIEW, q.propertyId)) props.push(q.propertyId);
    const gl = await this.glBalance(props);
    const byProp = props.sort().map((pid) => {
      const ls = mine.filter((l) => l.propertyId === pid);
      const shipments = [...new Map(ls.map((l) => [l.shipment.id, l.shipment])).values()].map((s) => {
        const sl = ls.filter((l) => l.shipmentId === s.id);
        const eta = shipmentEta(s.etaAt, s.departedOn ? fromDbDate(s.departedOn) : null, lead);
        const departed = s.departedOn ? fromDbDate(s.departedOn) : null;
        return {
          id: s.id, code: s.code, status: s.status, originHub: s.originHub, mode: s.mode, carrier: s.carrier?.name ?? null, departedOn: departed, eta: eta?.toISOString() ?? null, arrivedAt: s.arrivedAt?.toISOString() ?? null,
          etaRevisions: s.etaRevisions, ageDays: departed ? Math.max(0, Math.floor((now.getTime() - new Date(`${departed}T00:00:00+07:00`).getTime()) / 86_400_000)) : 0,
          delayed: s.status === 'DEPARTED' && isDelayed(eta, s.arrivedAt, now, grace), delayHours: delayHours(eta, s.arrivedAt, now),
          goods: big(sl.reduce((a, l) => a + l.goodsValue, 0n)), freight: big(sl.reduce((a, l) => a + l.freightAlloc, 0n)),
          lines: sl.map((l) => ({ id: l.id, orderNo: l.order.orderNo, supplier: l.order.supplier.name, item: `${l.item.code} ${l.item.name}`, unit: l.item.unit, qty: l.loadedQty.toString(), goods: big(l.goodsValue), freight: big(l.freightAlloc) })),
        };
      });
      const subledger = ls.reduce((a, l) => a + l.goodsValue + l.freightAlloc, 0n);
      const ledger = gl.get(pid) ?? 0n;
      return { propertyId: pid, subledger: big(subledger), gl151: big(ledger), difference: big(ledger - subledger), shipments };
    });
    return { asOf: now.toISOString(), graceHours: grace, leadDays: lead, properties: byProp, total: big(byProp.reduce((a, p) => a + BigInt(p.subledger), 0n)) };
  }

  /** Số dư Nợ TK 151 theo cơ sở trên sổ cái (mọi chứng từ đã ghi) */
  private async glBalance(props: string[]): Promise<Map<string, bigint>> {
    if (!props.length) return new Map();
    const rows = await this.prisma.glLine.groupBy({ by: ['propertyId'], where: { accountCode: { startsWith: GIT }, propertyId: { in: props } }, _sum: { debit: true, credit: true } });
    return new Map(rows.map((r) => [r.propertyId ?? '', (r._sum.debit ?? 0n) - (r._sum.credit ?? 0n)]));
  }

  /** Báo một lần cho mỗi lần trễ (dời giờ đến thì báo lại); trả số lô vừa báo */
  async scan(now = new Date()) {
    const lead = transitLeadDays();
    const grace = delayGraceHours();
    const rows = await this.prisma.freightShipment.findMany({ where: { status: 'DEPARTED', delayAlertedAt: null }, include: { lines: { select: { propertyId: true } } } });
    let n = 0;
    for (const s of rows) {
      const eta = shipmentEta(s.etaAt, s.departedOn ? fromDbDate(s.departedOn) : null, lead);
      if (!isDelayed(eta, s.arrivedAt, now, grace)) continue;
      const done = await this.prisma.freightShipment.updateMany({ where: { id: s.id, delayAlertedAt: null, status: 'DEPARTED' }, data: { delayAlertedAt: now } });
      if (!done.count) continue;
      n++;
      const hours = delayHours(eta, null, now);
      const pids = [...new Set([s.propertyId, ...s.lines.map((l) => l.propertyId)])];
      await this.audit.log(this.prisma, { actor: 'system', propertyId: s.propertyId, action: 'freight.delayed', entity: 'freight_shipment', entityId: s.id, after: { code: s.code, eta: eta?.toISOString() ?? null, hours } });
      this.rt?.emit(pids.map((p) => `property:${p}`), 'freight.delayed', { kind: 'freight.delayed', shipmentId: s.id, code: s.code, hours, severity: hours >= 24 ? 'HIGH' : 'MEDIUM', title: `Lô hàng ${s.code} trễ ${hours} giờ so với giờ đến dự kiến` });
    }
    // Phase 176: chuyến gửi trả vỏ quá PACKAGING_CREDIT_DAYS ngày chưa được hoàn ký quỹ
    const cutoff = new Date(now.getTime() - packagingCreditDays() * 86_400_000);
    const overdue = await this.prisma.packagingReturn.findMany({ where: { status: 'DISPATCHED', overdueAlertedAt: null, dispatchedOn: { lt: cutoff } }, include: { supplier: { select: { name: true } } } });
    for (const r of overdue) {
      const done = await this.prisma.packagingReturn.updateMany({ where: { id: r.id, overdueAlertedAt: null, status: 'DISPATCHED' }, data: { overdueAlertedAt: now } });
      if (!done.count) continue;
      this.rt?.emit([`property:${r.propertyId}`], 'packaging.overdue', { kind: 'packaging.overdue', returnId: r.id, severity: 'MEDIUM', title: `${r.returnNo}: ${r.supplier.name} chưa hoàn ký quỹ ${r.qty} vỏ` });
    }
    return { delayed: n, packagingOverdue: overdue.length };
  }
}

@Controller()
export class FreightTransitController {
  constructor(private readonly svc: FreightTransitService) {}

  @Allow(FREIGHT_VIEW, 'any') @Get('freight/in-transit')
  ledger(@Query() q: TransitQuery, @CurrentUser() u: AuthUser) {
    return this.svc.ledger(u, q);
  }
}
