import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@lc/db';
import { addDays, bufferFor, dynamicReorder, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { SeasonBufferDto } from './dto';

const int = (v: string | undefined, d: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.floor(n) : d;
};
export const reorderCfg = () => ({
  transitDays: int(process.env.ISLAND_TRANSIT_LEAD_DAYS, 3, 0, 60),
  safetyDays: int(process.env.REORDER_SAFETY_DAYS, 2, 0, 30),
  cycleDays: int(process.env.REORDER_CYCLE_DAYS, 7, 0, 60),
});

/**
 * Phase 73: điểm đặt hàng động (cơ sở trên đảo, hàng đi tàu).
 * Theo mặt hàng trên toàn cơ sở (hoặc một kho): tồn hiện tại, hàng đang về (PO chưa nhận đủ), nhu cầu trong thời gian
 * chờ hàng = (ngày đi đường + ngày an toàn) × (định mức × phòng có khách đã đặt, hoặc bình quân xuất 30 ngày) × hệ số mùa.
 * Chỉ đề xuất, không tự lập đơn mua.
 */
@Injectable()
export class ReorderService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private async businessDate(propertyId: string): Promise<IsoDate> {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    return fromDbDate(p.businessDate);
  }

  buffers(propertyId: string) {
    return this.prisma.stockSeasonBuffer.findMany({ where: { propertyId }, orderBy: { startDate: 'asc' } }).then((r) => r.map((b) => ({ ...b, startDate: fromDbDate(b.startDate), endDate: fromDbDate(b.endDate) })));
  }

  async addBuffer(propertyId: string, dto: SeasonBufferDto, u: AuthUser) {
    if (dto.endDate < dto.startDate) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    return this.prisma.$transaction(async (tx) => {
      const b = await tx.stockSeasonBuffer.create({ data: { propertyId, name: dto.name, startDate: toDbDate(dto.startDate as IsoDate), endDate: toDbDate(dto.endDate as IsoDate), multiplierBp: dto.multiplierBp, reason: dto.reason, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'stock.season_buffer.create', entity: 'stock_season_buffer', entityId: b.id, after: dto });
      return b;
    });
  }

  async removeBuffer(propertyId: string, id: string, u: AuthUser) {
    const b = await this.prisma.stockSeasonBuffer.findFirst({ where: { id, propertyId } });
    if (!b) throw new NotFoundException('Không có mùa đệm này');
    await this.prisma.$transaction(async (tx) => {
      await tx.stockSeasonBuffer.delete({ where: { id } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'stock.season_buffer.delete', entity: 'stock_season_buffer', entityId: id, before: { name: b.name, startDate: fromDbDate(b.startDate), endDate: fromDbDate(b.endDate), multiplierBp: b.multiplierBp } });
    });
    return { ok: true };
  }

  async report(propertyId: string, warehouseId?: string, onlyBelow = false) {
    const cfg = reorderCfg();
    const bd = await this.businessDate(propertyId);
    const whs = await this.prisma.warehouse.findMany({ where: { propertyId, isActive: true, ...(warehouseId ? { id: warehouseId } : {}) }, select: { id: true } });
    if (warehouseId && !whs.length) throw new NotFoundException('Kho không thuộc cơ sở này');
    const whIds = whs.map((w) => w.id);
    if (!whIds.length) return { businessDate: bd, config: cfg, items: [] };

    const balances = await this.prisma.stockBalance.findMany({ where: { warehouseId: { in: whIds }, item: { isActive: true } }, include: { item: true } });
    const items = new Map<string, { item: (typeof balances)[number]['item']; onHand: number }>();
    for (const b of balances) {
      const e = items.get(b.itemId) ?? { item: b.item, onHand: 0 };
      e.onHand += Number(b.qty);
      items.set(b.itemId, e);
    }
    // mặt hàng có định mức mà kho chưa từng có tồn vẫn phải hiện để đặt lần đầu
    for (const it of await this.prisma.stockItem.findMany({ where: { isActive: true, parPerOccRoom: { not: null }, id: { notIn: [...items.keys()] } } })) items.set(it.id, { item: it, onHand: 0 });
    if (!items.size) return { businessDate: bd, config: cfg, items: [] };

    const maxLead = Math.max(cfg.transitDays, ...[...items.values()].map((i) => i.item.transitLeadDays ?? 0));
    const horizon = addDays(bd, maxLead + cfg.safetyDays);
    const [occRows, issueRows, poRows, seasons] = await Promise.all([
      this.prisma.$queryRaw<{ night: Date; n: number }[]>`
        SELECT rn.night, count(*)::int AS n FROM room_nights rn JOIN rooms ro ON ro.id = rn.room_id
         WHERE rn.property_id = ${propertyId} AND rn.kind = 'OCCUPIED' AND ro.kind <> 'WHOLE_VILLA'
           AND rn.night >= ${toDbDate(bd)}::date AND rn.night < ${toDbDate(horizon)}::date
         GROUP BY rn.night`,
      this.prisma.$queryRaw<{ item_id: string; q: Prisma.Decimal }[]>`
        SELECT item_id, -sum(qty) AS q FROM stock_moves
         WHERE warehouse_id = ANY(${whIds}::uuid[]) AND qty < 0 AND move_date >= ${toDbDate(addDays(bd, -30))}::date AND move_date <= ${toDbDate(bd)}::date
         GROUP BY item_id`,
      this.prisma.$queryRaw<{ item_id: string; q: Prisma.Decimal }[]>`
        SELECT l.item_id, sum(GREATEST(l.qty - l.received_qty, 0)) AS q FROM purchase_order_lines l JOIN purchase_orders o ON o.id = l.order_id
         WHERE o.warehouse_id = ANY(${whIds}::uuid[]) AND o.status IN ('OPEN', 'PARTIAL')
         GROUP BY l.item_id`,
      this.buffers(propertyId),
    ]);
    const occ = new Map(occRows.map((r) => [fromDbDate(r.night), r.n]));
    const issued = new Map(issueRows.map((r) => [r.item_id, Number(r.q)]));
    const onOrder = new Map(poRows.map((r) => [r.item_id, Number(r.q)]));

    const out = [...items.values()].map(({ item, onHand }) => {
      const lead = item.transitLeadDays ?? cfg.transitDays;
      const window = Array.from({ length: lead + cfg.safetyDays }, (_, k) => {
        const date = addDays(bd, k);
        return { date, occRooms: occ.get(date) ?? 0, bufferBp: bufferFor(date, seasons) };
      });
      const r = dynamicReorder({
        onHand,
        onOrder: onOrder.get(item.id) ?? 0,
        par: item.parPerOccRoom === null ? null : Number(item.parPerOccRoom),
        avgDailyIssue: (issued.get(item.id) ?? 0) / 30,
        window,
        cycleDays: cfg.cycleDays,
        staticLevel: item.reorderLevel === null ? null : Number(item.reorderLevel),
      });
      return {
        item: { id: item.id, code: item.code, name: item.name, unit: item.unit, group: item.group },
        leadDays: lead,
        onHand: Math.round(onHand * 1000) / 1000,
        onOrder: onOrder.get(item.id) ?? 0,
        avgDailyIssue: Math.round(((issued.get(item.id) ?? 0) / 30) * 1000) / 1000,
        occRoomsInWindow: window.reduce((a, d) => a + d.occRooms, 0),
        ...r,
      };
    });
    out.sort((a, b) => Number(b.belowPoint) - Number(a.belowPoint) || a.item.code.localeCompare(b.item.code));
    return { businessDate: bd, horizon, config: cfg, seasons, items: onlyBelow ? out.filter((i) => i.belowPoint) : out };
  }
}
