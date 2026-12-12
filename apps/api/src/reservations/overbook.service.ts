import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ReservationStatus } from '@lc/db';
import { IsoDate, fromDbDate, hasRooms, nightsBetween, toDbDate } from '@lc/shared';
import { randomBytes } from 'crypto';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { PrismaService, Tx } from '../prisma/prisma.service';
import type { OverbookDto, OverbookLimitDto, WalkDto } from './dto';
import { InventoryService } from './inventory.service';

const SHORT: Record<string, string> = { LE_BOUTIQUE: 'BTQ', LE_GARDEN: 'GDN', LE_LODGE: 'LDG', LE_JARDIN: 'JRD', LE_HARMONY: 'HMN' };

/** Trần giới hạn bán vượt: OVERBOOK_MAX_PCT % số phòng của hạng (mặc định 10%), tối thiểu 1 phòng */
export const overbookCap = (rooms: number) => Math.max(1, Math.floor((rooms * +(process.env.OVERBOOK_MAX_PCT ?? 10)) / 100));

/**
 * Bán vượt có kiểm soát.
 * - Phòng ĐÃ xếp số không bao giờ bị trùng (room_nights UNIQUE giữ nguyên).
 * - Bán vượt chỉ là đặt phòng theo HẠNG chưa xếp số phòng (overbooked = true, waitlistRoomTypeId × waitlistRooms).
 * - Mỗi hạng × đêm: tổng số phòng bán vượt chưa xếp ≤ giới hạn (overbook_limits, mặc định 0). Số bán vượt chỉ tăng
 *   qua đường này và có khoá tư vấn theo (cơ sở, hạng), nên nhiều người đặt cùng lúc cũng không vượt giới hạn.
 * - Trước ngày đến lễ tân xếp phòng khi có phòng trống; hết phòng thật thì chuyển khách (walk), chi phí khách sạn chịu.
 */
@Injectable()
export class OverbookService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
  ) {}

  /** Số phòng bán vượt chưa xếp theo hạng × đêm trong khoảng */
  private async usage(db: Tx | PrismaService, propertyId: string, from: IsoDate, to: IsoDate, roomTypeId?: string) {
    const rows = await db.reservation.findMany({
      where: { propertyId, overbooked: true, status: ReservationStatus.CONFIRMED, checkIn: { lt: toDbDate(to) }, checkOut: { gt: toDbDate(from) }, ...(roomTypeId ? { waitlistRoomTypeId: roomTypeId } : {}) },
      select: { waitlistRoomTypeId: true, waitlistRooms: true, checkIn: true, checkOut: true },
    });
    const used = new Map<string, number>();
    for (const r of rows) for (const n of nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut))) if (n >= from && n < to) used.set(`${r.waitlistRoomTypeId}|${n}`, (used.get(`${r.waitlistRoomTypeId}|${n}`) ?? 0) + (r.waitlistRooms ?? 1));
    return used;
  }

  private async limits(db: Tx | PrismaService, propertyId: string, from: IsoDate, to: IsoDate, roomTypeId?: string) {
    const rows = await db.overbookLimit.findMany({ where: { propertyId, night: { gte: toDbDate(from), lt: toDbDate(to) }, ...(roomTypeId ? { roomTypeId } : {}) } });
    return new Map(rows.map((r) => [`${r.roomTypeId}|${fromDbDate(r.night)}`, r.limit]));
  }

  /** Bảng giới hạn / đã dùng / còn lại theo hạng × đêm (tape chart, màn đặt phòng, màn cấu hình) */
  async board(propertyId: string, from: IsoDate, to: IsoDate) {
    const nights = from < to ? nightsBetween(from, to) : [];
    if (!nights.length || nights.length > 62) throw new BadRequestException('Khoảng ngày 1-62 đêm');
    const types = await this.prisma.roomType.findMany({ where: { propertyId, isSellable: true, rooms: { some: { isActive: true } } }, select: { id: true, code: true, name: true, _count: { select: { rooms: { where: { isActive: true } } } } }, orderBy: { code: 'asc' } });
    const [used, lim] = await Promise.all([this.usage(this.prisma, propertyId, from, to), this.limits(this.prisma, propertyId, from, to)]);
    return {
      propertyId, from, to,
      roomTypes: types.map((t) => ({
        id: t.id, code: t.code, name: t.name, rooms: t._count.rooms, cap: overbookCap(t._count.rooms),
        nights: nights.map((d) => {
          const limit = lim.get(`${t.id}|${d}`) ?? 0;
          const u = used.get(`${t.id}|${d}`) ?? 0;
          return { date: d, limit, used: u, left: Math.max(0, limit - u) };
        }),
      })),
    };
  }

  /** Đặt giới hạn bán vượt cho [from, to). Không thấp hơn số đã bán vượt, không vượt trần. */
  async setLimit(propertyId: string, dto: OverbookLimitDto, actor: string) {
    const nights = dto.from < dto.to ? nightsBetween(dto.from, dto.to) : [];
    if (!nights.length) throw new BadRequestException('Ngày kết thúc phải sau ngày bắt đầu');
    if (nights.length > 366) throw new BadRequestException('Tối đa 366 đêm');
    const type = await this.prisma.roomType.findFirst({ where: { id: dto.roomTypeId, propertyId, isSellable: true }, select: { id: true, code: true, _count: { select: { rooms: { where: { isActive: true } } } } } });
    if (!type) throw new NotFoundException('Hạng phòng bán được không thuộc cơ sở này');
    const cap = overbookCap(type._count.rooms);
    if (dto.limit > cap) throw new BadRequestException(`Giới hạn tối đa ${cap} phòng cho hạng ${type.code} (${process.env.OVERBOOK_MAX_PCT ?? 10}% số phòng)`);
    return this.prisma.$transaction(async (tx) => {
      await this.lockType(tx, propertyId, type.id);
      const used = await this.usage(tx, propertyId, dto.from, dto.to, type.id);
      const over = nights.filter((d) => (used.get(`${type.id}|${d}`) ?? 0) > dto.limit);
      if (over.length) throw new ConflictException(`Đã bán vượt nhiều hơn ${dto.limit} phòng các đêm ${over.join(', ')}: xếp phòng hoặc chuyển khách trước khi hạ giới hạn`);
      for (const d of nights) {
        await tx.overbookLimit.upsert({
          where: { propertyId_roomTypeId_night: { propertyId, roomTypeId: type.id, night: toDbDate(d) } },
          create: { propertyId, roomTypeId: type.id, night: toDbDate(d), limit: dto.limit, reason: dto.reason, updatedBy: actor },
          update: { limit: dto.limit, reason: dto.reason, updatedBy: actor },
        });
      }
      await this.audit.log(tx, { actor, propertyId, action: 'overbook.limit', entity: 'room_type', entityId: type.id, after: { roomType: type.code, from: dto.from, to: dto.to, limit: dto.limit, reason: dto.reason }, sensitive: true });
      return { roomTypeId: type.id, from: dto.from, to: dto.to, limit: dto.limit, nights: nights.length };
    });
  }

  /** Khoá tư vấn theo (cơ sở, hạng) trong transaction: mọi thay đổi bán vượt của một hạng chạy lần lượt */
  private async lockType(tx: Tx, propertyId: string, roomTypeId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'overbook:' + propertyId + ':' + roomTypeId}))`;
  }

  /** Nhận đặt phòng bán vượt: theo hạng, chưa xếp phòng, tạo folio. Mỗi đêm phải còn chỗ trong giới hạn. */
  async create(dto: OverbookDto, actor: string) {
    const nights = dto.checkIn < dto.checkOut ? nightsBetween(dto.checkIn, dto.checkOut) : [];
    if (!nights.length) throw new BadRequestException('Ngày đi phải sau ngày đến');
    const prop = await this.prisma.property.findUnique({ where: { id: dto.propertyId } });
    if (!prop || !hasRooms(prop.kind)) throw new NotFoundException('Không có cơ sở lưu trú ' + dto.propertyId);
    if (dto.checkIn < fromDbDate(prop.businessDate)) throw new BadRequestException('Ngày đến trước ngày kinh doanh hiện tại của cơ sở');
    const type = await this.prisma.roomType.findFirst({ where: { id: dto.roomTypeId, propertyId: prop.id, isSellable: true } });
    if (!type) throw new NotFoundException('Hạng phòng bán được không thuộc cơ sở này');
    const need = dto.rooms ?? 1;
    const channel = dto.channel ?? 'DIRECT';
    return this.prisma.$transaction(async (tx) => {
      await lockPropertyShared(tx, prop.id);
      await this.lockType(tx, prop.id, type.id);
      const [used, lim] = await Promise.all([this.usage(tx, prop.id, dto.checkIn, dto.checkOut, type.id), this.limits(tx, prop.id, dto.checkIn, dto.checkOut, type.id)]);
      const short = nights.filter((d) => (used.get(`${type.id}|${d}`) ?? 0) + need > (lim.get(`${type.id}|${d}`) ?? 0));
      if (short.length) throw new ConflictException(`Hết chỗ bán vượt hạng ${type.code} các đêm ${short.join(', ')} (giới hạn do quản lý đặt)`);
      const guest = await tx.guest.create({ data: { fullName: dto.guest.fullName, phone: dto.guest.phone, email: dto.guest.email, nationality: dto.guest.nationality } });
      const res = await tx.reservation.create({
        data: {
          code: `${SHORT[prop.id] ?? 'LC'}-${randomBytes(4).toString('hex').toUpperCase()}`,
          propertyId: prop.id, guestId: guest.id, status: ReservationStatus.CONFIRMED, channel, segment: dto.segment,
          checkIn: toDbDate(dto.checkIn), checkOut: toDbDate(dto.checkOut), adults: dto.adults ?? 2, children: dto.children ?? 0,
          note: dto.note, specialRequest: dto.specialRequest, waitlistRoomTypeId: type.id, waitlistRooms: need,
          overbooked: true, overbookRate: dto.ratePerNight !== undefined ? BigInt(dto.ratePerNight) : type.baseRate, createdBy: actor,
        },
      });
      await tx.folio.create({ data: { propertyId: prop.id, reservationId: res.id, label: 'Khách' } });
      await this.audit.log(tx, { actor, propertyId: prop.id, action: 'reservation.overbook', entity: 'reservation', entityId: res.id, after: { code: res.code, roomType: type.code, rooms: need, checkIn: dto.checkIn, checkOut: dto.checkOut, reason: dto.reason }, sensitive: true });
      return res;
    });
  }

  /** Chuyển khách (walk): đặt phòng bán vượt chưa xếp được phòng. Huỷ không thu phí, ghi nơi nhận, đền bù (chi phí khách sạn). */
  async walk(id: string, dto: WalkDto, actor: string) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.reservation.findUnique({ where: { id } });
      if (!r) throw new NotFoundException('Không có đặt phòng');
      if (r.status !== ReservationStatus.CONFIRMED) throw new ConflictException('Chỉ chuyển được đặt phòng đã xác nhận, chưa nhận phòng');
      if (!r.overbooked) throw new ForbiddenException('Đặt phòng đã có phòng: dùng đổi phòng hoặc huỷ thay cho chuyển khách');
      if (dto.destinationPropertyId && !(await tx.property.findUnique({ where: { id: dto.destinationPropertyId } }))) throw new NotFoundException('Không có cơ sở nhận khách');
      const comp = dto.compensation ? BigInt(dto.compensation) : 0n;
      const out = await tx.reservation.update({
        where: { id },
        data: { status: ReservationStatus.CANCELLED, overbooked: false, cancelReason: `Chuyển khách (hết phòng): ${dto.reason}`, cancelledAt: new Date(), cancelledBy: actor, walkedAt: new Date(), walkedTo: dto.destinationPropertyId ? `${dto.destinationPropertyId}: ${dto.destination}` : dto.destination, walkCompensation: comp },
      });
      await this.audit.log(tx, { actor, propertyId: r.propertyId, action: 'reservation.walk', entity: 'reservation', entityId: id, after: { code: r.code, to: out.walkedTo, reason: dto.reason, compensation: comp.toString() }, sensitive: true });
      return { id, code: r.code, walkedTo: out.walkedTo, compensation: comp.toString() };
    });
  }

  /** Báo cáo bán vượt: đang chờ xếp phòng và các lần chuyển khách trong khoảng */
  async report(propertyId: string, from: IsoDate, to: IsoDate) {
    const [pending, walks] = await Promise.all([
      this.prisma.reservation.findMany({ where: { propertyId, overbooked: true, status: ReservationStatus.CONFIRMED, checkOut: { gt: toDbDate(from) }, checkIn: { lt: toDbDate(to) } }, select: { id: true, code: true, checkIn: true, checkOut: true, waitlistRoomTypeId: true, waitlistRooms: true }, orderBy: { checkIn: 'asc' } }),
      this.prisma.reservation.findMany({ where: { propertyId, walkedAt: { not: null }, checkIn: { gte: toDbDate(from), lt: toDbDate(to) } }, select: { id: true, code: true, checkIn: true, walkedAt: true, walkedTo: true, walkCompensation: true, cancelReason: true, cancelledBy: true }, orderBy: { walkedAt: 'asc' } }),
    ]);
    const types = new Map((await this.prisma.roomType.findMany({ where: { propertyId }, select: { id: true, code: true } })).map((t) => [t.id, t.code]));
    return {
      pending: pending.map((r) => ({ id: r.id, code: r.code, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), roomType: r.waitlistRoomTypeId ? types.get(r.waitlistRoomTypeId) ?? null : null, rooms: r.waitlistRooms ?? 1 })),
      walks: walks.map((r) => ({ id: r.id, code: r.code, checkIn: fromDbDate(r.checkIn), walkedAt: r.walkedAt!.toISOString(), walkedTo: r.walkedTo, compensation: (r.walkCompensation ?? 0n).toString(), reason: r.cancelReason, by: r.cancelledBy })),
      totalCompensation: walks.reduce((a, r) => a + (r.walkCompensation ?? 0n), 0n).toString(),
    };
  }
}
