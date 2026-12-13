import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { FolioStatus, LostItemStatus, Prisma, ReservationServiceStatus, ReservationStatus, Role } from '@lc/db';
import { fromDbDate, toDbDate, type DepartmentCode, type IsoDate } from '@lc/shared';
import { CROSS_PROPERTY_DEPARTMENTS } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { FolioService } from '../folio/folio.service';
import { routeFolioTx } from '../folio/routing';
import { PrismaService } from '../prisma/prisma.service';
import type { BookServiceDto, CloseLostItemDto, ExchangeRateDto, LostItemDto, PackagesDto, PromotionDto, QuoteQuery, RatePlanDto, RatePriceDto, SpecialServiceDto, UpdatePromotionDto, UpdateRatePlanDto, UpdateSpecialServiceDto } from './dto';
import { planNightlyRates, stayNights } from './pricing';
import { promoNightly, resolvePromotions } from './promotions';

/** Sửa mã giá, giá theo mùa, gói: quản lý và kinh doanh */
export const RATE_ROLES: Role[] = [Role.MANAGER, Role.SALES];
/** Lễ tân, buồng phòng làm dịch vụ đặc biệt và đồ thất lạc */
export const SERVICE_ROLES: Role[] = [Role.FRONT_OFFICE, Role.HOUSEKEEPING, Role.MANAGER];

/**
 * Theo Smile FO: mã giá và gói (ăn sáng…) có giá theo mùa; dịch vụ đặc biệt đặt kèm phòng, buồng phòng chuẩn bị;
 * sổ đồ thất lạc; tỷ giá ngoại tệ cho thu tiền USD/EUR…
 */
@Injectable()
export class RatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly folio: FolioService,
    private readonly audit: AuditService,
  ) {}

  private assert(u: AuthUser, propertyId: string, roles: Role[], what: string) {
    if (!can(u, roles, propertyId)) throw new ForbiddenException(`Bạn không có quyền ${what} tại ${propertyId}`);
  }

  // ------------------------------------------------------------ mã giá

  ratePlans(propertyId: string, all = false) {
    return this.prisma.ratePlan.findMany({
      where: { propertyId, ...(all ? {} : { isActive: true }) },
      include: { packages: true, prices: { orderBy: [{ roomTypeId: 'asc' }, { fromDate: 'asc' }] } },
      orderBy: [{ sort: 'asc' }, { code: 'asc' }],
    });
  }

  async createPlan(propertyId: string, dto: RatePlanDto, u: AuthUser) {
    if (await this.prisma.ratePlan.findUnique({ where: { propertyId_code: { propertyId, code: dto.code } } })) throw new ConflictException(`Mã giá ${dto.code} đã có`);
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.ratePlan.create({ data: { ...dto, propertyId } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'rate_plan.create', entity: 'rate_plan', entityId: p.id, after: p });
      return p;
    });
  }

  private async plan(id: string) {
    const p = await this.prisma.ratePlan.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không có mã giá');
    return p;
  }

  /**
   * Sửa mã giá. Phase 35: ngừng bán = lưu trữ (archivedAt), không xoá. Còn đặt phòng sắp đến / đang chờ (CONFIRMED, TENTATIVE)
   * dùng mã này thì phải chuyển sang mã khác trước (migrateToRatePlanId), giữ nguyên giá từng đêm đã báo khách.
   * Khách đang ở vẫn giữ mã cũ đến khi trả phòng (Night Audit vẫn tách gói theo mã cũ).
   */
  async updatePlan(id: string, dto: UpdateRatePlanDto, u: AuthUser) {
    const before = await this.plan(id);
    this.assert(u, before.propertyId, RATE_ROLES, 'sửa mã giá');
    const { migrateToRatePlanId, ...fields } = dto;
    if (migrateToRatePlanId && fields.isActive !== false) throw new BadRequestException('Chỉ chuyển đặt phòng sang mã khác khi ngừng bán mã này');
    return this.prisma.$transaction(async (tx) => {
      const data: Prisma.RatePlanUpdateInput = { ...fields };
      let migrated: string[] = [];
      if (fields.isActive === false && before.isActive) {
        const waiting = await tx.reservation.findMany({ where: { ratePlanId: id, status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.TENTATIVE] } }, select: { id: true, code: true } });
        if (waiting.length && !migrateToRatePlanId) throw new ConflictException(`Còn ${waiting.length} đặt phòng chưa đến dùng mã ${before.code} (${waiting.slice(0, 5).map((r) => r.code).join(', ')}${waiting.length > 5 ? '…' : ''}). Chọn mã giá để chuyển các đặt phòng này trước khi ngừng bán.`);
        if (waiting.length) {
          const to = await tx.ratePlan.findUnique({ where: { id: migrateToRatePlanId! } });
          if (!to || to.propertyId !== before.propertyId || !to.isActive || to.id === id) throw new BadRequestException('Mã giá chuyển sang phải đang bán, cùng cơ sở và khác mã đang ngừng');
          await tx.reservation.updateMany({ where: { id: { in: waiting.map((r) => r.id) } }, data: { ratePlanId: to.id } });
          migrated = waiting.map((r) => r.code);
          await this.audit.log(tx, { actor: u.username, propertyId: before.propertyId, action: 'rate_plan.migrate', entity: 'rate_plan', entityId: id, before: { ratePlan: before.code }, after: { ratePlan: to.code, reservations: migrated } });
        }
        data.archivedAt = new Date();
      }
      if (fields.isActive === true && !before.isActive) data.archivedAt = null;
      const p = await tx.ratePlan.update({ where: { id }, data });
      await this.audit.log(tx, { actor: u.username, propertyId: p.propertyId, action: fields.isActive === false && before.isActive ? 'rate_plan.archive' : 'rate_plan.update', entity: 'rate_plan', entityId: id, before, after: p });
      return { ...p, migrated };
    });
  }

  // ------------------------------------------------------------ khuyến mãi (Phase 33)

  promotions(propertyId: string, all = false) {
    return this.prisma.ratePromotion.findMany({ where: { propertyId, ...(all ? {} : { isActive: true }) }, orderBy: [{ isActive: 'desc' }, { priority: 'asc' }, { code: 'asc' }] });
  }

  private promoValue(kind: 'PERCENT' | 'AMOUNT', valueBp?: number, amount?: string) {
    if (kind === 'PERCENT') {
      if (!valueBp) throw new BadRequestException('Nhập phần trăm giảm');
      return { valueBp, amount: 0n };
    }
    if (!amount || BigInt(amount) <= 0n) throw new BadRequestException('Nhập số tiền giảm mỗi đêm');
    return { valueBp: 0, amount: BigInt(amount) };
  }

  async createPromotion(propertyId: string, dto: PromotionDto, u: AuthUser) {
    this.assert(u, propertyId, RATE_ROLES, 'tạo khuyến mãi');
    if (dto.stayFrom && dto.stayTo && dto.stayTo < dto.stayFrom) throw new BadRequestException('Đến ngày phải sau từ ngày');
    const code = dto.code.toUpperCase();
    if (await this.prisma.ratePromotion.findUnique({ where: { propertyId_code: { propertyId, code } } })) throw new ConflictException(`Mã khuyến mãi ${code} đã có (kể cả mã đã lưu trữ): dùng mã khác hoặc mở lại mã cũ`);
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.ratePromotion.create({
        data: { propertyId, code, name: dto.name.trim(), kind: dto.kind, ...this.promoValue(dto.kind, dto.valueBp, dto.amount), stackable: dto.stackable ?? false, priority: dto.priority ?? 100, stayFrom: dto.stayFrom ? toDbDate(dto.stayFrom) : null, stayTo: dto.stayTo ? toDbDate(dto.stayTo) : null, minNights: dto.minNights ?? 1, createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'promotion.create', entity: 'rate_promotion', entityId: p.id, after: p });
      return p;
    });
  }

  async updatePromotion(id: string, dto: UpdatePromotionDto, u: AuthUser) {
    const before = await this.prisma.ratePromotion.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có mã khuyến mãi');
    this.assert(u, before.propertyId, RATE_ROLES, 'sửa khuyến mãi');
    const data: Prisma.RatePromotionUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.stackable !== undefined) data.stackable = dto.stackable;
    if (dto.priority !== undefined) data.priority = dto.priority;
    if (dto.minNights !== undefined) data.minNights = dto.minNights;
    if (dto.valueBp !== undefined || dto.amount !== undefined) Object.assign(data, this.promoValue(before.kind, dto.valueBp ?? before.valueBp, dto.amount ?? before.amount.toString()));
    if (dto.stayFrom !== undefined) data.stayFrom = dto.stayFrom ? toDbDate(dto.stayFrom) : null;
    if (dto.stayTo !== undefined) data.stayTo = dto.stayTo ? toDbDate(dto.stayTo) : null;
    if (dto.isActive !== undefined && dto.isActive !== before.isActive) {
      data.isActive = dto.isActive;
      data.archivedAt = dto.isActive ? null : new Date();
    }
    if (!Object.keys(data).length) throw new BadRequestException('Không có gì để sửa');
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.ratePromotion.update({ where: { id }, data });
      if (p.stayFrom && p.stayTo && p.stayTo < p.stayFrom) throw new BadRequestException('Đến ngày phải sau từ ngày');
      await this.audit.log(tx, { actor: u.username, propertyId: p.propertyId, action: dto.isActive === false ? 'promotion.archive' : 'promotion.update', entity: 'rate_promotion', entityId: id, before, after: p });
      return p;
    });
  }

  async addPrice(id: string, dto: RatePriceDto, u: AuthUser) {
    const p = await this.plan(id);
    this.assert(u, p.propertyId, RATE_ROLES, 'sửa giá');
    if (dto.toDate < dto.fromDate) throw new BadRequestException('Đến ngày phải sau hoặc bằng từ ngày');
    const rt = await this.prisma.roomType.findUnique({ where: { id: dto.roomTypeId } });
    if (!rt || rt.propertyId !== p.propertyId) throw new BadRequestException('Hạng phòng không thuộc cơ sở của mã giá');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.ratePlanPrice.create({ data: { ratePlanId: id, roomTypeId: rt.id, fromDate: toDbDate(dto.fromDate), toDate: toDbDate(dto.toDate), price: BigInt(dto.price) } });
        await this.audit.log(tx, { actor: u.username, propertyId: p.propertyId, action: 'rate_plan.price_add', entity: 'rate_plan', entityId: id, after: { roomType: rt.code, ...dto } });
        return row;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError || (e as { code?: string }).code === 'P2010' || String((e as Error).message).includes('rate_plan_prices_no_overlap')) {
        throw new ConflictException(`Khoảng ngày ${dto.fromDate} – ${dto.toDate} chồng lên giá đã khai cho ${rt.code}: xoá hoặc chọn khoảng khác`);
      }
      throw e;
    }
  }

  async deletePrice(priceId: string, u: AuthUser) {
    const row = await this.prisma.ratePlanPrice.findUnique({ where: { id: priceId }, include: { ratePlan: true } });
    if (!row) throw new NotFoundException('Không có dòng giá');
    this.assert(u, row.ratePlan.propertyId, RATE_ROLES, 'sửa giá');
    // Đặt phòng đã báo giá giữ nguyên giá từng đêm; xoá giá chỉ ảnh hưởng đặt phòng mới
    await this.prisma.$transaction(async (tx) => {
      await tx.ratePlanPrice.delete({ where: { id: priceId } });
      await this.audit.log(tx, { actor: u.username, propertyId: row.ratePlan.propertyId, action: 'rate_plan.price_delete', entity: 'rate_plan', entityId: row.ratePlanId, before: row });
    });
    return { ok: true };
  }

  async setPackages(id: string, dto: PackagesDto, u: AuthUser) {
    const p = await this.plan(id);
    this.assert(u, p.propertyId, RATE_ROLES, 'sửa gói');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.ratePlanPackage.findMany({ where: { ratePlanId: id } });
      await tx.ratePlanPackage.deleteMany({ where: { ratePlanId: id } });
      // Phase 143: thành phần do cơ sở anh em cung cấp: cùng công ty (pháp nhân), chỉ spa / ăn uống / đưa đón / tour
      const own = await tx.property.findUniqueOrThrow({ where: { id: p.propertyId }, select: { organizationId: true } });
      for (const x of dto.packages) {
        if (!x.deliveryPropertyId) continue;
        if (x.deliveryPropertyId === p.propertyId) throw new BadRequestException('Cơ sở cung cấp trùng cơ sở bán: bỏ trống ô cơ sở cung cấp');
        if (!(CROSS_PROPERTY_DEPARTMENTS as readonly string[]).includes(x.department)) throw new BadRequestException(`Gói liên cơ sở chỉ cho spa, ăn uống, đưa đón, tour (dòng "${x.name}")`);
        const d = await tx.property.findUnique({ where: { id: x.deliveryPropertyId }, select: { organizationId: true, name: true } });
        if (!d) throw new BadRequestException(`Không có cơ sở ${x.deliveryPropertyId}`);
        if ((d.organizationId ?? null) !== (own.organizationId ?? null)) throw new BadRequestException({ code: 'PACKAGE_CROSS_ENTITY', message: `${d.name} thuộc pháp nhân khác: gói liên cơ sở chỉ trong cùng công ty (khác pháp nhân phải lập hoá đơn nội bộ)` });
      }
      await tx.ratePlanPackage.createMany({ data: dto.packages.map((x) => ({ ratePlanId: id, department: x.department, name: x.name, adultAmount: BigInt(x.adultAmount), childAmount: BigInt(x.childAmount ?? '0'), perStay: x.perStay ?? false, deliveryPropertyId: x.deliveryPropertyId || null, entitlementQty: x.entitlementQty ?? 1 })) });
      await this.audit.log(tx, { actor: u.username, propertyId: p.propertyId, action: 'rate_plan.packages', entity: 'rate_plan', entityId: id, before, after: dto.packages });
      return tx.ratePlanPackage.findMany({ where: { ratePlanId: id } });
    });
  }

  /** Báo giá: giá từng đêm theo mã giá (hoặc giá gốc) cho một hạng phòng, kèm mã khuyến mãi nếu có */
  async quote(propertyId: string, q: QuoteQuery) {
    if (q.checkOut <= q.checkIn) throw new BadRequestException('Ngày đi phải sau ngày đến');
    const rt = await this.prisma.roomType.findUnique({ where: { id: q.roomTypeId } });
    if (!rt || rt.propertyId !== propertyId) throw new BadRequestException('Hạng phòng không thuộc cơ sở này');
    const p = q.ratePlanId ? await this.plan(q.ratePlanId) : null;
    if (p && p.propertyId !== propertyId) throw new BadRequestException('Mã giá không thuộc cơ sở này');
    const stay = stayNights(q.checkIn, q.checkOut);
    let nights: { night: IsoDate; rate: bigint; baseRate?: bigint; discount?: bigint; floorApplied?: boolean; seasonal?: boolean }[] = p
      ? await planNightlyRates(this.prisma as never, p.id, q.roomTypeId, stay)
      : stay.map((night) => ({ night, rate: rt.baseRate, seasonal: false }));
    const promos = q.promo ? await resolvePromotions(this.prisma as never, propertyId, q.promo.split(','), stay) : [];
    if (promos.length) nights = promoNightly(nights, promos, rt.minRate).map((n) => ({ night: n.night, rate: n.rate, baseRate: n.baseRate, discount: n.discount, floorApplied: n.floorApplied }));
    const total = nights.reduce((a, n) => a + n.rate, 0n);
    const pk = p ? await this.prisma.ratePlanPackage.findMany({ where: { ratePlanId: p.id } }) : [];
    return {
      ratePlan: p ? { id: p.id, code: p.code, name: p.name, mealPlan: p.mealPlan, refundable: p.refundable } : null,
      nights, total, average: nights.length ? total / BigInt(nights.length) : 0n, packages: pk,
      promotions: promos.map((x) => ({ code: x.code, name: x.name, stackable: x.stackable, priority: x.priority })),
      floor: rt.minRate,
    };
  }

  // ------------------------------------------------------------ tỷ giá

  exchangeRates(from: string, to: string) {
    return this.prisma.exchangeRate.findMany({ where: { date: { gte: toDbDate(from), lte: toDbDate(to) } }, orderBy: [{ date: 'desc' }, { currency: 'asc' }] });
  }

  async setExchangeRate(dto: ExchangeRateDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.exchangeRate.findUnique({ where: { currency_date: { currency: dto.currency, date: toDbDate(dto.date) } } });
      const r = await tx.exchangeRate.upsert({
        where: { currency_date: { currency: dto.currency, date: toDbDate(dto.date) } },
        create: { currency: dto.currency, date: toDbDate(dto.date), rate: new Prisma.Decimal(dto.rate), createdBy: u.username },
        update: { rate: new Prisma.Decimal(dto.rate), createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, action: 'exchange_rate.set', entity: 'exchange_rate', entityId: `${dto.currency}:${dto.date}`, before, after: r });
      return r;
    });
  }

  // ------------------------------------------------------------ dịch vụ đặc biệt

  specialServices(propertyId: string, all = false) {
    return this.prisma.specialService.findMany({ where: { propertyId, ...(all ? {} : { isActive: true }) }, orderBy: { code: 'asc' } });
  }

  async createService(propertyId: string, dto: SpecialServiceDto, u: AuthUser) {
    if (await this.prisma.specialService.findUnique({ where: { propertyId_code: { propertyId, code: dto.code } } })) throw new ConflictException(`Mã dịch vụ ${dto.code} đã có`);
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.specialService.create({ data: { propertyId, code: dto.code, name: dto.name, price: BigInt(dto.price ?? '0'), department: dto.department ?? 'MISC', forHousekeeping: dto.forHousekeeping ?? true } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'special_service.create', entity: 'special_service', entityId: s.id, after: s });
      return s;
    });
  }

  async updateService(id: string, dto: UpdateSpecialServiceDto, u: AuthUser) {
    const s = await this.prisma.specialService.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không có dịch vụ');
    this.assert(u, s.propertyId, [Role.MANAGER, Role.FRONT_OFFICE], 'sửa dịch vụ');
    return this.prisma.specialService.update({ where: { id }, data: { ...dto, price: dto.price === undefined ? undefined : BigInt(dto.price) } });
  }

  reservationServices(reservationId: string) {
    return this.prisma.reservationService.findMany({ where: { reservationId }, include: { service: true }, orderBy: [{ serviceDate: 'asc' }, { createdAt: 'asc' }] });
  }

  async bookService(reservationId: string, dto: BookServiceDto, u: AuthUser) {
    const r = await this.prisma.reservation.findUnique({ where: { id: reservationId } });
    if (!r) throw new NotFoundException('Không có đặt phòng');
    const s = await this.prisma.specialService.findUnique({ where: { id: dto.serviceId } });
    if (!s?.isActive || s.propertyId !== r.propertyId) throw new BadRequestException('Dịch vụ không thuộc cơ sở của đặt phòng');
    if (([ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW, ReservationStatus.CHECKED_OUT] as ReservationStatus[]).includes(r.status)) throw new ConflictException('Đặt phòng không còn hiệu lực');
    const ci = fromDbDate(r.checkIn);
    const co = fromDbDate(r.checkOut);
    if (dto.serviceDate < ci || dto.serviceDate > co) throw new BadRequestException(`Ngày dịch vụ phải trong kỳ lưu trú ${ci} – ${co}`);
    return this.prisma.$transaction(async (tx) => {
      const b = await tx.reservationService.create({ data: { reservationId, serviceId: s.id, serviceDate: toDbDate(dto.serviceDate), quantity: dto.quantity ?? 1, note: dto.note ?? null, createdBy: u.username }, include: { service: true } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'reservation_service.book', entity: 'reservation', entityId: reservationId, after: { service: s.code, date: dto.serviceDate, quantity: b.quantity } });
      return b;
    });
  }

  /** Đánh dấu đã làm; dịch vụ có giá thì ghi vào folio của khách đang ở (một lần) */
  async completeService(id: string, u: AuthUser) {
    const b = await this.prisma.reservationService.findUnique({ where: { id }, include: { service: true, reservation: true } });
    if (!b) throw new NotFoundException('Không có dịch vụ đã đặt');
    this.assert(u, b.reservation.propertyId, SERVICE_ROLES, 'cập nhật dịch vụ');
    if (b.status !== ReservationServiceStatus.PENDING) throw new ConflictException('Dịch vụ không còn chờ làm');
    return this.prisma.$transaction(async (tx) => {
      let folioLineId: string | null = null;
      const gross = b.service.price * BigInt(b.quantity);
      if (gross > 0n) {
        const r = await tx.reservation.findUniqueOrThrow({ where: { id: b.reservationId }, include: { folios: { where: { status: FolioStatus.OPEN }, orderBy: { createdAt: 'asc' } } } });
        if (r.status !== ReservationStatus.CHECKED_IN || !r.folios.length) throw new ConflictException('Dịch vụ có tính tiền: khách phải đang ở và còn folio mở');
        const property = await lockPropertyShared(tx, r.propertyId);
        const to = await routeFolioTx(tx, r.id, b.service.department, r.folios[0].id);
        const line = await this.folio.chargeTx(tx, { folioId: to.folioId, property, department: b.service.department as DepartmentCode, gross, quantity: b.quantity, description: `${to.prefix}${b.service.name}${b.quantity > 1 ? ` x${b.quantity}` : ''}`, sourceKey: `SVC:${b.id}`, actor: u.username });
        folioLineId = line.id;
      }
      const n = await tx.reservationService.updateMany({ where: { id, status: ReservationServiceStatus.PENDING }, data: { status: ReservationServiceStatus.DONE, doneBy: u.username, doneAt: new Date(), folioLineId } });
      if (n.count !== 1) throw new ConflictException('Dịch vụ không còn chờ làm');
      await this.audit.log(tx, { actor: u.username, propertyId: b.reservation.propertyId, action: 'reservation_service.done', entity: 'reservation', entityId: b.reservationId, after: { service: b.service.code, folioLineId } });
      return tx.reservationService.findUniqueOrThrow({ where: { id }, include: { service: true } });
    });
  }

  async cancelService(id: string, u: AuthUser) {
    const b = await this.prisma.reservationService.findUnique({ where: { id }, include: { reservation: true } });
    if (!b) throw new NotFoundException('Không có dịch vụ đã đặt');
    this.assert(u, b.reservation.propertyId, [Role.FRONT_OFFICE, Role.MANAGER], 'huỷ dịch vụ');
    const n = await this.prisma.reservationService.updateMany({ where: { id, status: ReservationServiceStatus.PENDING }, data: { status: ReservationServiceStatus.CANCELLED, doneBy: u.username, doneAt: new Date() } });
    if (n.count !== 1) throw new ConflictException('Chỉ huỷ được dịch vụ đang chờ làm');
    return { ok: true };
  }

  /** Việc cần chuẩn bị trong ngày cho buồng phòng / lễ tân */
  async serviceTasks(propertyId: string, date?: string) {
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    const d = (date ?? fromDbDate(prop.businessDate)) as IsoDate;
    const rows = await this.prisma.reservationService.findMany({
      where: { serviceDate: toDbDate(d), reservation: { propertyId, status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN] } }, status: { not: ReservationServiceStatus.CANCELLED } },
      include: { service: true, reservation: { select: { id: true, code: true, status: true, guest: { select: { fullName: true } }, rooms: { select: { room: { select: { number: true } } } } } } },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
    });
    return { date: d, tasks: rows };
  }

  // ------------------------------------------------------------ folio tạm tính

  /**
   * Folio tạm tính (pro-forma): phát sinh đã ghi + các đêm chưa qua Night Audit (giá từng đêm theo mã giá,
   * giường phụ) + dịch vụ đặc biệt có giá còn chờ. Chỉ để báo giá, không ghi sổ.
   */
  async proforma(reservationId: string) {
    const r = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      include: {
        property: { select: { id: true, name: true, businessDate: true } },
        rooms: { include: { room: { select: { number: true } }, nightRates: true, nights: { select: { night: true, kind: true } } } },
        services: { where: { status: ReservationServiceStatus.PENDING }, include: { service: true } },
      },
    });
    if (!r) throw new NotFoundException('Không có đặt phòng');
    const bd = fromDbDate(r.property.businessDate);
    const projected: { date: string; description: string; amount: bigint }[] = [];
    const live = r.status === ReservationStatus.CONFIRMED || r.status === ReservationStatus.CHECKED_IN || r.status === ReservationStatus.TENTATIVE;
    if (live) {
      for (const x of r.rooms) {
        const rates = new Map(x.nightRates.map((n) => [fromDbDate(n.night), n.rate]));
        for (const n of x.nights) {
          const d = fromDbDate(n.night);
          if (n.kind === 'VIRTUAL_BLOCK' || d < bd) continue;
          projected.push({ date: d, description: `Tiền phòng ${x.room.number} / Room ${x.room.number}`, amount: rates.get(d) ?? x.ratePerNight });
          if (x.extraBeds > 0 && x.extraBedRate > 0n) projected.push({ date: d, description: `Giường phụ / Extra bed × ${x.extraBeds}`, amount: x.extraBedRate * BigInt(x.extraBeds) });
        }
      }
      for (const s of r.services) if (s.service.price > 0n) projected.push({ date: fromDbDate(s.serviceDate), description: `${s.service.name}${s.quantity > 1 ? ` × ${s.quantity}` : ''}`, amount: s.service.price * BigInt(s.quantity) });
    }
    projected.sort((a, b) => a.date.localeCompare(b.date));
    return { businessDate: bd, projected, projectedTotal: projected.reduce((a, x) => a + x.amount, 0n) };
  }

  // ------------------------------------------------------------ đồ thất lạc

  lostItems(propertyId: string, status?: LostItemStatus) {
    return this.prisma.lostItem.findMany({ where: { propertyId, status }, orderBy: { foundAt: 'desc' }, take: 500 });
  }

  async createLost(dto: LostItemDto, u: AuthUser) {
    const foundAt = dto.foundAt ? new Date(dto.foundAt) : new Date();
    if (Number.isNaN(foundAt.getTime()) || foundAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('Thời điểm tìm thấy không hợp lệ');
    return this.prisma.$transaction(async (tx) => {
      const ym = new Date(foundAt.getTime() + 7 * 3600_000).toISOString().slice(2, 7).replace('-', '');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'lost:' + ym}))`;
      const n = await tx.lostItem.count({ where: { itemNo: { startsWith: `LF${ym}-` } } });
      const it = await tx.lostItem.create({ data: { itemNo: `LF${ym}-${String(n + 1).padStart(4, '0')}`, propertyId: dto.propertyId, foundAt, location: dto.location, roomNumber: dto.roomNumber ?? null, description: dto.description, storedAt: dto.storedAt ?? null, guestName: dto.guestName ?? null, foundBy: u.fullName || u.username, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'lost_item.create', entity: 'lost_item', entityId: it.id, after: { itemNo: it.itemNo } });
      return it;
    });
  }

  async closeLost(id: string, dto: CloseLostItemDto, u: AuthUser) {
    const it = await this.prisma.lostItem.findUnique({ where: { id } });
    if (!it) throw new NotFoundException('Không có đồ thất lạc');
    this.assert(u, it.propertyId, dto.status === 'DISPOSED' ? [Role.MANAGER] : SERVICE_ROLES, dto.status === 'DISPOSED' ? 'thanh lý đồ thất lạc' : 'trả đồ thất lạc');
    if (dto.status === 'RETURNED' && !dto.returnedTo?.trim()) throw new BadRequestException('Ghi tên người nhận lại đồ');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.lostItem.updateMany({ where: { id, status: LostItemStatus.HELD }, data: { status: dto.status, returnedTo: dto.returnedTo ?? null, closeNote: dto.note, closedAt: new Date() } });
      if (n.count !== 1) throw new ConflictException('Đồ này đã được xử lý');
      await this.audit.log(tx, { actor: u.username, propertyId: it.propertyId, action: `lost_item.${dto.status.toLowerCase()}`, entity: 'lost_item', entityId: id, after: dto });
      return tx.lostItem.findUniqueOrThrow({ where: { id } });
    });
  }
}
