import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { LinenMoveKind, LinenState, Prisma, PropertyKind, PropertyStatus, RoomKind } from '@lc/db';
import { avgWashCycles, fmtDate, linenLifecycle, linenPar, linenParAlertPct, LINEN_STATES, parLabel, toDbDate, type IsoDate, type LinenStateCode } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { LinenCountDto, LinenStockInDto, LinenWriteOffDto } from './dto';

const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
type Bal = Record<LinenStateCode, number>;
const empty = (): Bal => ({ ON_PROPERTY_CLEAN: 0, IN_TRANSIT: 0, AT_LAUNDRY_PLANT: 0 });

/**
 * Phase 130: đồ vải luân chuyển theo 3 trạng thái (tại cơ sở, đang chuyển, tại xưởng giặt) từ sổ luân chuyển chỉ ghi thêm,
 * định mức theo số phòng (mặc định 3,0 lần), cảnh báo mua hàng khi tồn toàn chuỗi dưới 2,8 lần (LINEN_PAR_ALERT_PCT),
 * vòng đời: số lần giặt, tỷ lệ giặt lại, hỏng / mất tính cho cơ sở gửi và chi phí trên phòng có khách.
 */
@Injectable()
export class LinenStockService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('LinenPar');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = +(process.env.LINEN_PAR_CHECK_INTERVAL_MS ?? 6 * 3600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.runParCheck().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Tồn theo cơ sở sở hữu, loại đồ vải, trạng thái (cộng chiều vào, trừ chiều ra) */
  async balances(propertyIds?: string[]) {
    const map = new Map<string, Bal>();
    if (propertyIds && !propertyIds.length) return map;
    const cond = propertyIds ? Prisma.sql`property_id IN (${Prisma.join(propertyIds)})` : Prisma.sql`TRUE`;
    const rows = await this.prisma.$queryRaw<{ property_id: string; item_id: string; state: LinenStateCode; qty: bigint }[]>`
      SELECT property_id, item_id::text AS item_id, state::text AS state, SUM(q)::bigint AS qty FROM (
        SELECT property_id, item_id, to_state AS state, qty AS q FROM linen_movements WHERE ${cond} AND to_state IS NOT NULL
        UNION ALL
        SELECT property_id, item_id, from_state AS state, -qty AS q FROM linen_movements WHERE ${cond} AND from_state IS NOT NULL
      ) x GROUP BY property_id, item_id, state`;
    for (const r of rows) {
      const k = `${r.property_id}|${r.item_id}`;
      const b = map.get(k) ?? empty();
      b[r.state] = Number(r.qty);
      map.set(k, b);
    }
    return map;
  }

  private async balanceOf(tx: Tx, propertyId: string, itemId: string, state: LinenStateCode) {
    const [r] = await tx.$queryRaw<{ qty: bigint | null }[]>`
      SELECT (COALESCE(SUM(CASE WHEN to_state::text = ${state} THEN qty ELSE 0 END), 0) - COALESCE(SUM(CASE WHEN from_state::text = ${state} THEN qty ELSE 0 END), 0))::bigint AS qty
      FROM linen_movements WHERE property_id = ${propertyId} AND item_id = ${itemId}::uuid`;
    return Number(r?.qty ?? 0);
  }

  /** Số phòng tính định mức: phòng đang dùng của cơ sở lưu trú (không tính phòng cha nguyên căn, spa, nhà hàng) */
  private async roomsByProperty() {
    const rows = await this.prisma.room.groupBy({ by: ['propertyId'], where: { isActive: true, kind: { not: RoomKind.WHOLE_VILLA }, property: { status: { not: PropertyStatus.CLOSED }, kind: { notIn: [PropertyKind.SPA, PropertyKind.RESTAURANT] } } }, _count: { _all: true } });
    return new Map(rows.map((r) => [r.propertyId, r._count._all]));
  }

  /** Tình trạng theo cơ sở được xem và toàn chuỗi (định mức tính trên toàn chuỗi) */
  async overview(propertyIds: string[]) {
    const [items, bal, rooms, props, alerts] = await Promise.all([
      this.prisma.linenItem.findMany({ where: { isActive: true }, orderBy: { code: 'asc' } }),
      this.balances(),
      this.roomsByProperty(),
      this.prisma.property.findMany({ where: { status: { not: PropertyStatus.CLOSED } }, select: { id: true, shortName: true, name: true }, orderBy: { id: 'asc' } }),
      this.prisma.linenParAlert.findMany({ where: { ackAt: null }, orderBy: { alertDate: 'desc' }, take: 50, include: { item: { select: { code: true, name: true } } } }),
    ]);
    const alertPct = linenParAlertPct(process.env.LINEN_PAR_ALERT_PCT);
    const chainRooms = [...rooms.values()].reduce((a, b) => a + b, 0);
    const out = items.map((i) => {
      const chain = empty();
      const byProperty = props.map((p) => {
        const b = bal.get(`${p.id}|${i.id}`) ?? empty();
        for (const s of LINEN_STATES) chain[s] += b[s];
        const usable = LINEN_STATES.reduce((a, s) => a + b[s], 0);
        return { propertyId: p.id, property: p.shortName ?? p.name, rooms: rooms.get(p.id) ?? 0, ...b, usable, par: linenPar({ usable, rooms: rooms.get(p.id) ?? 0, perRoomQty: i.perRoomQty, parPct: i.parPct, alertPct }) };
      });
      const usable = LINEN_STATES.reduce((a, s) => a + chain[s], 0);
      return {
        item: { id: i.id, code: i.code, name: i.name, perRoomQty: i.perRoomQty, parPct: i.parPct, unitCost: i.unitCost, expectedLifeCycles: i.expectedLifeCycles },
        chain: { ...chain, usable, rooms: chainRooms, par: linenPar({ usable, rooms: chainRooms, perRoomQty: i.perRoomQty, parPct: i.parPct, alertPct }) },
        byProperty: byProperty.filter((b) => propertyIds.includes(b.propertyId)),
      };
    });
    return { alertPct, alertLabel: parLabel(alertPct), items: out, alerts };
  }

  /** Kiểm định mức toàn chuỗi: loại đồ vải có định mức mà tồn dùng được dưới ngưỡng thì báo mua hàng (mỗi loại mỗi ngày một lần) */
  async runParCheck(now = new Date()) {
    const day = todayVN(now);
    const { items, alertPct } = await this.overview([]);
    let created = 0;
    for (const x of items) {
      const p = x.chain.par;
      if (p.ratioPct === null || !p.belowAlert) continue;
      const r = await this.prisma.linenParAlert.createMany({ data: [{ itemId: x.item.id, alertDate: toDbDate(day), ratioPct: p.ratioPct, usable: x.chain.usable, target: p.target, shortfall: p.shortfall }], skipDuplicates: true });
      if (!r.count) continue;
      created++;
      const title = `Đồ vải ${x.item.name}: tồn toàn chuỗi ${parLabel(p.ratioPct)} (dưới ${parLabel(alertPct)}), thiếu ${p.shortfall} cái so với định mức ${parLabel(x.item.parPct)}`;
      const payload = { kind: 'linen.par_low', itemId: x.item.id, code: x.item.code, ratioPct: p.ratioPct, usable: x.chain.usable, target: p.target, shortfall: p.shortfall, date: day, severity: 'MEDIUM', title };
      this.rt?.emit(x.byProperty.length ? x.byProperty.map((b) => `property:${b.propertyId}`) : (await this.prisma.property.findMany({ where: { status: { not: PropertyStatus.CLOSED } }, select: { id: true } })).map((pp) => `property:${pp.id}`), 'linen.par_low', payload);
      const url = process.env.LINEN_PAR_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
      const sent = url ? await this.hooks?.enqueue('linen.par_low', url, payload).catch((e) => (this.log.warn(`Không gửi được cảnh báo đồ vải: ${(e as Error).message}`), null)) : null;
      if (sent) await this.prisma.linenParAlert.update({ where: { itemId_alertDate: { itemId: x.item.id, alertDate: toDbDate(day) } }, data: { notifiedAt: new Date() } });
    }
    return { created };
  }

  async ackAlert(id: string, u: AuthUser) {
    const a = await this.prisma.linenParAlert.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không có cảnh báo');
    return this.prisma.linenParAlert.update({ where: { id }, data: { ackAt: new Date(), ackBy: u.username } });
  }

  private async item(itemId: string) {
    const i = await this.prisma.linenItem.findUnique({ where: { id: itemId } });
    if (!i) throw new BadRequestException('Không có loại đồ vải này');
    return i;
  }

  /** Nhập kho: kiểm đếm đầu kỳ hoặc mua mới → tại cơ sở */
  async stockIn(propertyId: string, dto: LinenStockInDto, u: AuthUser) {
    const i = await this.item(dto.itemId);
    if (!i.isActive) throw new BadRequestException('Loại đồ vải đã ngừng dùng');
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.linenMovement.create({ data: { propertyId, itemId: i.id, kind: dto.kind as LinenMoveKind, fromState: null, toState: LinenState.ON_PROPERTY_CLEAN, qty: dto.qty, unitCost: i.unitCost, reason: dto.reason?.trim() || null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'linen.stock_in', entity: 'linen_movement', entityId: m.id, after: { item: i.code, qty: dto.qty, kind: dto.kind } });
      return m;
    });
  }

  /** Ghi hỏng / mất (quản lý, có lý do); không ghi quá số đang có ở trạng thái đó */
  async writeOff(propertyId: string, dto: LinenWriteOffDto, u: AuthUser) {
    const i = await this.item(dto.itemId);
    return this.prisma.serializable(async (tx) => {
      const have = await this.balanceOf(tx, propertyId, i.id, dto.state);
      if (dto.qty > have) throw new BadRequestException(`Chỉ còn ${have} cái ${i.name} ở trạng thái này`);
      const m = await tx.linenMovement.create({ data: { propertyId, itemId: i.id, kind: dto.kind as LinenMoveKind, fromState: dto.state as LinenState, toState: null, qty: dto.qty, unitCost: i.unitCost, reason: dto.reason.trim(), createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'linen.write_off', entity: 'linen_movement', entityId: m.id, after: { item: i.code, qty: dto.qty, kind: dto.kind, state: dto.state, reason: dto.reason.trim(), value: i.unitCost ? (i.unitCost * BigInt(dto.qty)).toString() : null } });
      return m;
    });
  }

  /** Kiểm đếm tại cơ sở: ghi chênh lệch so với sổ (có lý do) */
  async count(propertyId: string, dto: LinenCountDto, u: AuthUser) {
    const i = await this.item(dto.itemId);
    return this.prisma.serializable(async (tx) => {
      const have = await this.balanceOf(tx, propertyId, i.id, 'ON_PROPERTY_CLEAN');
      const diff = dto.counted - have;
      if (diff === 0) return { diff: 0, balance: have };
      const m = await tx.linenMovement.create({ data: { propertyId, itemId: i.id, kind: LinenMoveKind.COUNT_ADJUST, fromState: diff < 0 ? LinenState.ON_PROPERTY_CLEAN : null, toState: diff > 0 ? LinenState.ON_PROPERTY_CLEAN : null, qty: Math.abs(diff), unitCost: i.unitCost, reason: dto.reason.trim(), createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'linen.count', entity: 'linen_movement', entityId: m.id, after: { item: i.code, book: have, counted: dto.counted, diff, reason: dto.reason.trim() } });
      return { diff, balance: dto.counted };
    });
  }

  /** Sổ luân chuyển gần nhất của cơ sở */
  movements(propertyId: string) {
    return this.prisma.linenMovement.findMany({ where: { propertyId }, orderBy: { createdAt: 'desc' }, take: 200, include: { item: { select: { code: true, name: true } }, manifest: { select: { manifestNo: true } } } });
  }

  /**
   * Vòng đời theo cơ sở gửi trong kỳ: số gửi, nhận về sạch, giặt lại, hỏng, mất, giá trị hao hụt, chi phí trên phòng có khách;
   * số lần giặt bình quân mỗi cái từ đầu (tổng lượt nhận về sạch / số cái đã đưa vào dùng).
   */
  async lifecycle(propertyId: string, from: IsoDate, to: IsoDate) {
    if (from > to) throw new BadRequestException('Từ ngày phải trước đến ngày');
    const start = new Date(from + 'T00:00:00+07:00');
    const end = new Date(to + 'T23:59:59.999+07:00');
    const [items, lines, moves, allTime, occ] = await Promise.all([
      this.prisma.linenItem.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.linenManifestLine.groupBy({ by: ['itemId'], where: { manifest: { propertyId, dispatchedAt: { gte: start, lte: end }, status: { not: 'CANCELLED' } } }, _sum: { sentQty: true, rewashQty: true } }),
      this.prisma.linenMovement.groupBy({ by: ['itemId', 'kind'], where: { propertyId, createdAt: { gte: start, lte: end }, kind: { in: [LinenMoveKind.RETURN_CLEAN, LinenMoveKind.DISCARD, LinenMoveKind.LOST] } }, _sum: { qty: true } }),
      this.prisma.linenMovement.groupBy({ by: ['itemId', 'kind'], where: { propertyId, kind: { in: [LinenMoveKind.RETURN_CLEAN, LinenMoveKind.OPENING, LinenMoveKind.PURCHASE] } }, _sum: { qty: true } }),
      this.prisma.roomNight.count({ where: { propertyId, kind: 'OCCUPIED', night: { gte: toDbDate(from), lte: toDbDate(to) }, room: { kind: { not: RoomKind.WHOLE_VILLA } } } }),
    ]);
    // giá trị hao hụt theo đơn giá lúc ghi
    const loss = await this.prisma.linenMovement.findMany({ where: { propertyId, createdAt: { gte: start, lte: end }, kind: { in: [LinenMoveKind.DISCARD, LinenMoveKind.LOST] } }, select: { itemId: true, qty: true, unitCost: true } });
    const sum = (arr: { itemId: string; kind: LinenMoveKind; _sum: { qty: number | null } }[], itemId: string, kind: LinenMoveKind) => arr.find((m) => m.itemId === itemId && m.kind === kind)?._sum.qty ?? 0;
    let totalLoss = 0n;
    const rows = items
      .map((i) => {
        const l = lines.find((x) => x.itemId === i.id);
        const sent = l?._sum.sentQty ?? 0;
        const rewash = l?._sum.rewashQty ?? 0;
        const clean = sum(moves, i.id, LinenMoveKind.RETURN_CLEAN);
        const discarded = sum(moves, i.id, LinenMoveKind.DISCARD);
        const lost = sum(moves, i.id, LinenMoveKind.LOST);
        const value = loss.filter((x) => x.itemId === i.id).reduce((a, x) => a + (x.unitCost ?? i.unitCost ?? 0n) * BigInt(x.qty), 0n);
        totalLoss += value;
        const lc = linenLifecycle({ sent, cleanReturned: clean, rewash, discarded, lost, unitCost: null, occupiedRooms: occ });
        const washes = sum(allTime, i.id, LinenMoveKind.RETURN_CLEAN);
        const pieces = sum(allTime, i.id, LinenMoveKind.OPENING) + sum(allTime, i.id, LinenMoveKind.PURCHASE);
        const cycles = avgWashCycles(washes, pieces);
        return { itemId: i.id, code: i.code, name: i.name, sent, cleanReturned: clean, rewash, rewashBp: lc.rewashBp, discarded, lost, lossBp: lc.lossBp, writeOffValue: value, costPerOccupiedRoom: occ > 0 ? value / BigInt(occ) : null, washCycles: washes, pieces, avgCycles: cycles, expectedLifeCycles: i.expectedLifeCycles, nearEndOfLife: !!(cycles && i.expectedLifeCycles && cycles >= i.expectedLifeCycles * 0.8) };
      })
      .filter((r) => r.sent || r.cleanReturned || r.discarded || r.lost || r.pieces);
    return { propertyId, from, to, occupiedRooms: occ, totalWriteOff: totalLoss, costPerOccupiedRoom: occ > 0 ? totalLoss / BigInt(occ) : null, rows, subtitle: `${fmtDate(from)} – ${fmtDate(to)}` };
  }
}
