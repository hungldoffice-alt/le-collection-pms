import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@lc/db';
import { addDays, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { planNightlyRates, stayNights } from '../rates/pricing';
import { InventoryService } from '../reservations/inventory.service';
import type { CalendarQuery, DailyPriceDto, RestrictionDto } from './dto';
import { checkRestrictions } from './restrictions';
import { heldRoomWarnings } from '../room-holds/allotment';

/** Quản lý giá và giới hạn bán: quản lý, kinh doanh */
export const REVENUE_ROLES: Role[] = [Role.MANAGER, Role.SALES];
const MAX_RANGE = 366;

const span = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;

/**
 * Lịch giá (rate calendar) theo hạng phòng × ngày: phòng còn bán, giá của mã giá, giới hạn bán.
 * Sửa hàng loạt theo khoảng ngày và thứ trong tuần, giống màn Rate Grid / Restrictions của Opera.
 */
@Injectable()
export class RevenueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
  ) {}

  private assert(u: AuthUser, propertyId: string) {
    if (!can(u, REVENUE_ROLES, propertyId)) throw new ForbiddenException(`Bạn không có quyền sửa giá và giới hạn bán tại ${propertyId}`);
  }

  private range(from: string, to: string) {
    if (to < from) throw new BadRequestException('Đến ngày phải sau hoặc bằng từ ngày');
    if (span(from, to) > MAX_RANGE) throw new BadRequestException(`Mỗi lần sửa tối đa ${MAX_RANGE} ngày`);
  }

  async calendar(propertyId: string, q: CalendarQuery) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!prop) throw new NotFoundException('Không có cơ sở này');
    const days = q.days ?? 14;
    const from = q.from as IsoDate;
    const to = addDays(from, days); // không gồm
    const dates = stayNights(from, to);
    const [types, inv, plans, rows] = await Promise.all([
      this.prisma.roomType.findMany({ where: { propertyId, isSellable: true, rooms: { some: { isActive: true } } }, include: { _count: { select: { rooms: { where: { isActive: true } } } } }, orderBy: { code: 'asc' } }),
      this.inventory.inventory(propertyId, from, to),
      this.prisma.ratePlan.findMany({ where: { propertyId, isActive: true }, orderBy: [{ sort: 'asc' }, { code: 'asc' }], select: { id: true, code: true, name: true } }),
      this.prisma.sellRestriction.findMany({ where: { propertyId, date: { gte: toDbDate(from), lt: toDbDate(to) } } }),
    ]);
    const plan = q.ratePlanId ? plans.find((p) => p.id === q.ratePlanId) : undefined;
    if (q.ratePlanId && !plan) throw new BadRequestException('Mã giá không thuộc cơ sở này hoặc đã ngừng bán');
    const rmap = new Map(rows.map((r) => [`${r.roomTypeId}|${fromDbDate(r.date)}`, r]));
    const out = [];
    for (const t of types) {
      const av = inv.find((i) => i.roomTypeId === t.id)?.available ?? {};
      const prices = plan ? await planNightlyRates(this.prisma as never, plan.id, t.id, dates) : dates.map((night) => ({ night, rate: t.baseRate, seasonal: false }));
      out.push({
        id: t.id,
        code: t.code,
        name: t.name,
        rooms: t._count.rooms,
        baseRate: t.baseRate,
        days: dates.map((d, i) => {
          const r = rmap.get(`${t.id}|${d}`);
          return {
            date: d,
            available: av[d] ?? 0,
            price: prices[i].rate,
            seasonal: prices[i].seasonal,
            restriction: r ? { minStay: r.minStay, maxStay: r.maxStay, cta: r.cta, ctd: r.ctd, closed: r.closed } : null,
          };
        }),
      });
    }
    return { propertyId, businessDate: fromDbDate(prop.businessDate), from, days, dates, ratePlans: plans, ratePlanId: plan?.id ?? null, roomTypes: out };
  }

  async setRestrictions(propertyId: string, dto: RestrictionDto, u: AuthUser) {
    this.assert(u, propertyId);
    this.range(dto.from, dto.to);
    const types = await this.prisma.roomType.findMany({ where: { id: { in: dto.roomTypeIds }, propertyId }, select: { id: true, code: true } });
    if (types.length !== new Set(dto.roomTypeIds).size) throw new BadRequestException('Có hạng phòng không thuộc cơ sở này');
    const fields = { minStay: dto.minStay, maxStay: dto.maxStay, cta: dto.cta, ctd: dto.ctd, closed: dto.closed };
    const set = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    if (!dto.clear && !Object.keys(set).length) throw new BadRequestException('Chưa chọn giới hạn nào để áp');
    if (set.minStay && set.maxStay && (set.maxStay as number) < (set.minStay as number)) throw new BadRequestException('Số đêm tối đa phải lớn hơn hoặc bằng tối thiểu');
    const wd = dto.weekdays?.length ? new Set(dto.weekdays) : null;
    const dates: IsoDate[] = [];
    for (let d = dto.from as IsoDate; d <= dto.to; d = addDays(d, 1)) if (!wd || wd.has(new Date(d + 'T00:00:00Z').getUTCDay())) dates.push(d);
    if (!dates.length) throw new BadRequestException('Khoảng ngày không có thứ nào đã chọn');

    return this.prisma.$transaction(async (tx) => {
      const where = { roomTypeId: { in: types.map((t) => t.id) }, date: { in: dates.map(toDbDate) } };
      let changed = 0;
      if (dto.clear) {
        changed = (await tx.sellRestriction.deleteMany({ where })).count;
      } else {
        for (const t of types)
          for (const d of dates) {
            await tx.sellRestriction.upsert({
              where: { roomTypeId_date: { roomTypeId: t.id, date: toDbDate(d) } },
              create: { propertyId, roomTypeId: t.id, date: toDbDate(d), ...set, updatedBy: u.username },
              update: { ...set, updatedBy: u.username },
            });
            changed++;
          }
        // Chỉ gửi một trong hai mục thì mục kia giữ giá trị cũ: không để tối đa nhỏ hơn tối thiểu (đêm đó không ai đặt được)
        const bad = await tx.sellRestriction.findFirst({ where: { ...where, maxStay: { lt: tx.sellRestriction.fields.minStay } }, orderBy: { date: 'asc' } });
        if (bad) throw new BadRequestException(`Đêm ${fromDbDate(bad.date).split('-').reverse().join('/')} sẽ có số đêm tối đa ${bad.maxStay} nhỏ hơn tối thiểu ${bad.minStay}. Đặt lại cả hai mục.`);
        // dòng không còn giới hạn nào thì xoá cho gọn
        await tx.sellRestriction.deleteMany({ where: { ...where, minStay: null, maxStay: null, cta: false, ctd: false, closed: false } });
      }
      await this.audit.log(tx, {
        actor: u.username,
        propertyId,
        action: dto.clear ? 'revenue.restrictions_clear' : 'revenue.restrictions_set',
        entity: 'sell_restriction',
        entityId: propertyId,
        after: { roomTypes: types.map((t) => t.code), from: dto.from, to: dto.to, weekdays: dto.weekdays ?? null, ...set, days: dates.length },
      });
      return { changed, days: dates.length };
    });
  }

  /** Đặt giá theo ngày cho một mã giá: cắt các khoảng giá theo mùa đang chồng lên rồi chèn khoảng mới. */
  async setDailyPrice(ratePlanId: string, dto: DailyPriceDto, u: AuthUser) {
    const plan = await this.prisma.ratePlan.findUnique({ where: { id: ratePlanId } });
    if (!plan) throw new NotFoundException('Không có mã giá');
    this.assert(u, plan.propertyId);
    this.range(dto.from, dto.to);
    const rt = await this.prisma.roomType.findUnique({ where: { id: dto.roomTypeId } });
    if (!rt || rt.propertyId !== plan.propertyId) throw new BadRequestException('Hạng phòng không thuộc cơ sở của mã giá');
    const from = toDbDate(dto.from);
    const to = toDbDate(dto.to);
    return this.prisma.$transaction(async (tx) => {
      const overlap = await tx.ratePlanPrice.findMany({ where: { ratePlanId, roomTypeId: rt.id, fromDate: { lte: to }, toDate: { gte: from } }, orderBy: { fromDate: 'asc' } });
      for (const r of overlap) {
        await tx.ratePlanPrice.delete({ where: { id: r.id } });
        const rf = fromDbDate(r.fromDate);
        const rtd = fromDbDate(r.toDate);
        if (rf < dto.from) await tx.ratePlanPrice.create({ data: { ratePlanId, roomTypeId: rt.id, fromDate: r.fromDate, toDate: toDbDate(addDays(dto.from, -1)), price: r.price } });
        if (rtd > dto.to) await tx.ratePlanPrice.create({ data: { ratePlanId, roomTypeId: rt.id, fromDate: toDbDate(addDays(dto.to, 1)), toDate: r.toDate, price: r.price } });
      }
      const row = await tx.ratePlanPrice.create({ data: { ratePlanId, roomTypeId: rt.id, fromDate: from, toDate: to, price: BigInt(dto.price) } });
      await this.audit.log(tx, {
        actor: u.username,
        propertyId: plan.propertyId,
        action: 'revenue.daily_price',
        entity: 'rate_plan',
        entityId: ratePlanId,
        before: overlap.map((r) => ({ from: fromDbDate(r.fromDate), to: fromDbDate(r.toDate), price: r.price })),
        after: { roomType: rt.code, from: dto.from, to: dto.to, price: dto.price },
      });
      return row;
    });
  }

  async check(propertyId: string, roomTypeId: string, checkIn: string, checkOut: string, rooms = 1) {
    const rt = await this.prisma.roomType.findUnique({ where: { id: roomTypeId } });
    if (!rt || rt.propertyId !== propertyId) throw new BadRequestException('Hạng phòng không thuộc cơ sở này');
    if (checkOut <= checkIn) throw new BadRequestException('Ngày đi phải sau ngày đến');
    const [limits, held] = await Promise.all([checkRestrictions(this.prisma, roomTypeId, checkIn, checkOut), heldRoomWarnings(this.prisma, propertyId, new Map([[roomTypeId, rooms]]), checkIn, checkOut)]);
    return { warnings: [...limits, ...held.map(({ roomTypeId: _t, ...w }) => w)] };
  }
}
