import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { FolioStatus, MealPlan, ReservationStatus, Role } from '@lc/db';
import { addDays, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { FolioService } from '../folio/folio.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import type { BreakfastCheckDto } from './dto';

export const BREAKFAST_ROLES: Role[] = [Role.FNB, Role.FRONT_OFFICE, Role.MANAGER];
const WITH_BREAKFAST: MealPlan[] = [MealPlan.BB, MealPlan.HB, MealPlan.FB];
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * Phiếu ăn sáng (Smile FO/POS): mỗi đêm ở với mã giá kèm ăn sáng cho số khách của đặt phòng ăn sáng sáng hôm sau.
 * Nhà hàng soát theo số phòng; khách vượt tiêu chuẩn hoặc không kèm ăn sáng được ghi thêm vào folio phòng.
 */
@Injectable()
export class BreakfastService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly folio: FolioService,
    private readonly audit: AuditService,
  ) {}

  /** Đặt phòng có khách ăn sáng sáng ngày `date`: đã ở đêm trước đó (đến trước ngày, đi từ ngày đó trở đi) */
  private where(propertyId: string, date: IsoDate) {
    return {
      propertyId,
      checkIn: { lt: toDbDate(date) },
      checkOut: { gte: toDbDate(date) },
      status: { in: [ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT] },
    };
  }

  async list(propertyId: string, dateArg?: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!prop) throw new NotFoundException('Không có cơ sở này');
    // buổi sáng của ngày kinh doanh hiện tại là sáng sau đêm hôm trước
    const date = (dateArg ?? fromDbDate(prop.businessDate)) as IsoDate;
    const rs = await this.prisma.reservation.findMany({
      where: this.where(propertyId, date),
      include: {
        guest: { select: { fullName: true } },
        ratePlan: { select: { code: true, mealPlan: true, packages: { select: { department: true, name: true, adultAmount: true, childAmount: true } } } },
        rooms: { select: { room: { select: { number: true } } } },
        breakfastChecks: { where: { date: toDbDate(date) }, orderBy: { createdAt: 'asc' } },
      },
      orderBy: { code: 'asc' },
    });
    const rows = rs.map((r) => {
      const included = WITH_BREAKFAST.includes(r.mealPlan);
      const served = r.breakfastChecks.reduce((a, c) => ({ adults: a.adults + c.adults, children: a.children + c.children }), { adults: 0, children: 0 });
      const pkg = r.ratePlan?.packages.find((p) => p.department === 'FB_FOOD' && p.adultAmount > 0n);
      return {
        reservationId: r.id,
        code: r.code,
        guest: r.guest.fullName,
        rooms: r.rooms.map((x) => x.room.number).sort(),
        status: r.status,
        departing: fromDbDate(r.checkOut) === date,
        ratePlan: r.ratePlan?.code ?? null,
        included,
        pax: { adults: r.adults, children: r.children },
        // giá suất thêm theo gói của mã giá (không có gói thì nhà hàng nhập giá)
        extraPrice: pkg ? { adult: pkg.adultAmount, child: pkg.childAmount ?? pkg.adultAmount / 2n } : null,
        entitled: included ? { adults: r.adults, children: r.children } : { adults: 0, children: 0 },
        served,
        checks: r.breakfastChecks.map((c) => ({ id: c.id, adults: c.adults, children: c.children, extraAdults: c.extraAdults, extraChildren: c.extraChildren, extraAmount: c.extraAmount, by: c.createdBy, at: c.createdAt, note: c.note })),
      };
    });
    rows.sort((a, b) => (a.rooms[0] ?? '').localeCompare(b.rooms[0] ?? '', 'vi', { numeric: true }));
    const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
    return {
      propertyId,
      date,
      businessDate: fromDbDate(prop.businessDate),
      totals: {
        rooms: rows.length,
        entitled: sum((r) => r.entitled.adults + r.entitled.children),
        served: sum((r) => r.served.adults + r.served.children),
        extra: sum((r) => r.checks.reduce((a, c) => a + c.extraAdults + c.extraChildren, 0)),
      },
      rows,
    };
  }

  async check(propertyId: string, dto: BreakfastCheckDto, u: AuthUser) {
    const children = dto.children ?? 0;
    if (dto.adults + children === 0) throw new BadRequestException('Nhập số khách ăn sáng');
    return this.prisma.$transaction(async (tx) => {
      const prop = await lockPropertyShared(tx, propertyId);
      const bd = fromDbDate(prop.businessDate);
      if (dto.date > bd || dto.date < addDays(bd, -1)) throw new BadRequestException(`Chỉ soát ăn sáng hôm nay (${dm(bd)}) hoặc hôm qua`);
      const r = await tx.reservation.findFirst({
        where: { id: dto.reservationId, ...this.where(propertyId, dto.date as IsoDate) },
        include: { ratePlan: { include: { packages: true } }, rooms: { select: { room: { select: { number: true } } } }, breakfastChecks: { where: { date: toDbDate(dto.date) } } },
      });
      if (!r) throw new NotFoundException('Đặt phòng không có khách ở đêm trước ngày này');
      const included = WITH_BREAKFAST.includes(r.mealPlan);
      const used = r.breakfastChecks.reduce((a, c) => ({ adults: a.adults + c.adults - c.extraAdults, children: a.children + c.children - c.extraChildren }), { adults: 0, children: 0 });
      const left = included ? { adults: Math.max(0, r.adults - used.adults), children: Math.max(0, r.children - used.children) } : { adults: 0, children: 0 };
      // trẻ em dùng suất người lớn còn dư trước khi tính thêm
      const freeAdults = Math.min(dto.adults, left.adults);
      const extraAdults = dto.adults - freeAdults;
      const childSlots = left.children + (left.adults - freeAdults);
      const extraChildren = Math.max(0, children - childSlots);

      let extraAmount = 0n;
      let folioLineId: string | null = null;
      if (extraAdults + extraChildren > 0) {
        const pkg = r.ratePlan?.packages.find((p) => p.department === 'FB_FOOD' && p.adultAmount > 0n);
        const adultPrice = dto.extraPrice ? BigInt(dto.extraPrice) : pkg?.adultAmount;
        if (adultPrice === undefined) throw new BadRequestException(`Vượt tiêu chuẩn ${extraAdults} người lớn, ${extraChildren} trẻ em: nhập giá suất ăn sáng thêm`);
        const childPrice = dto.extraPrice ? adultPrice / 2n : pkg?.childAmount ?? adultPrice / 2n;
        extraAmount = adultPrice * BigInt(extraAdults) + childPrice * BigInt(extraChildren);
        if (extraAmount > 0n) {
          const f = await tx.folio.findFirst({ where: { reservationId: r.id, status: FolioStatus.OPEN }, orderBy: { createdAt: 'asc' } });
          if (!f) throw new ConflictException('Đặt phòng không còn folio mở để ghi ăn sáng thêm; thu tiền tại nhà hàng');
          const line = await this.folio.chargeTx(tx, {
            folioId: f.id,
            property: prop,
            department: 'FB_FOOD',
            gross: extraAmount,
            quantity: extraAdults + extraChildren,
            description: `Ăn sáng thêm ${dm(dto.date)}: ${[extraAdults && `${extraAdults} người lớn`, extraChildren && `${extraChildren} trẻ em`].filter(Boolean).join(', ')}`,
            actor: u.username,
          });
          folioLineId = line.id;
        }
      }
      const c = await tx.breakfastCheck.create({
        data: {
          propertyId,
          reservationId: r.id,
          date: toDbDate(dto.date),
          roomNumbers: r.rooms.map((x) => x.room.number).sort().join(', '),
          adults: dto.adults,
          children,
          extraAdults,
          extraChildren,
          extraAmount,
          folioLineId,
          note: dto.note,
          createdBy: u.username,
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'breakfast.check', entity: 'reservation', entityId: r.id, after: { date: dto.date, adults: dto.adults, children, extraAdults, extraChildren, extraAmount: extraAmount.toString() } });
      return c;
    });
  }

  /** Bỏ lượt soát nhập nhầm: cùng ngày kinh doanh, người nhập hoặc quản lý; lượt có tính tiền thì huỷ dòng ở Thu ngân */
  async remove(id: string, u: AuthUser) {
    const c = await this.prisma.breakfastCheck.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không có lượt soát này');
    if (!can(u, BREAKFAST_ROLES, c.propertyId)) throw new ForbiddenException('Không có quyền');
    if (c.createdBy !== u.username && !can(u, [Role.MANAGER], c.propertyId)) throw new ForbiddenException('Chỉ người nhập hoặc quản lý được bỏ lượt soát');
    if (c.folioLineId) throw new ConflictException('Lượt này đã tính tiền vào folio: huỷ dòng ăn sáng thêm ở Thu ngân trước');
    return this.prisma.$transaction(async (tx: Tx) => {
      await tx.breakfastCheck.delete({ where: { id } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'breakfast.uncheck', entity: 'reservation', entityId: c.reservationId, before: { date: fromDbDate(c.date), adults: c.adults, children: c.children } });
      return { ok: true };
    });
  }

  /** Phiếu ăn sáng in cho khách khi nhận phòng: mỗi buổi sáng một phiếu */
  async vouchers(reservationId: string) {
    const r = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      include: { property: { select: { name: true } }, guest: { select: { fullName: true } }, ratePlan: { select: { code: true, mealPlan: true } }, rooms: { select: { room: { select: { number: true } } } }, breakfastChecks: true },
    });
    if (!r) throw new NotFoundException('Không có đặt phòng');
    const included = WITH_BREAKFAST.includes(r.mealPlan);
    const mornings: IsoDate[] = [];
    for (let d = addDays(fromDbDate(r.checkIn), 1); d <= fromDbDate(r.checkOut); d = addDays(d, 1)) mornings.push(d);
    return {
      code: r.code,
      property: r.property.name,
      guest: r.guest.fullName,
      rooms: r.rooms.map((x) => x.room.number).sort(),
      ratePlan: r.ratePlan?.code ?? null,
      included,
      vouchers: included
        ? mornings.map((d) => ({ date: d, code: `${r.code}-${d.slice(8, 10)}${d.slice(5, 7)}`, adults: r.adults, children: r.children, used: r.breakfastChecks.some((c) => fromDbDate(c.date) === d) }))
        : [],
    };
  }
}
