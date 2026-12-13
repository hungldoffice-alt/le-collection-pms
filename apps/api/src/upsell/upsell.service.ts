import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, GoneException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { FolioStatus, ReservationStatus, UpgradeOfferStatus } from '@lc/db';
import { addDays, fmtDate, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { runsBackground } from '../common/runtime-role';
import { SELLABLE_ROOM } from '../common/sellable';
import { FolioService } from '../folio/folio.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { InventoryService } from '../reservations/inventory.service';
import { lockBlockedRoomIds } from '../smart-lock/lock-health';
import { nextTier, upgradePrice, upsellCfg } from './upsell';

/**
 * Phase 55: mời khách nâng hạng phòng trước khi đến (24–48 giờ).
 * Chỉ mời khi hạng cao hơn còn trống nhiều hơn số phòng giữ lại (UPSELL_BUFFER_ROOMS) cho mọi đêm của kỳ ở.
 * Khách (qua đường link có mã bí mật) hoặc lễ tân nhận: đổi sang một phòng trống của hạng mới và ghi phụ thu vào folio
 * (bộ phận ROOM_UPGRADE, doanh thu phòng), tất cả trong một giao dịch. Không đẩy lên OTA (OneCMS chỉ đọc).
 */
@Injectable()
export class UpsellService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Upsell');
  private timer?: NodeJS.Timeout;
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly folio: FolioService,
    private readonly inventory: InventoryService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit() {
    if (!runsBackground()) return;
    const every = upsellCfg().intervalMs;
    if (every > 0) {
      this.timer = setInterval(() => void this.runAll().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runAll() {
    const unlock = await this.redis.tryLock('upsell-generate', 120_000);
    if (!unlock) return { created: 0, busy: true };
    try {
      let created = 0;
      const props = await this.prisma.property.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
      for (const p of props) created += (await this.generate(p.id, 'system')).created;
      return { created };
    } finally {
      await unlock();
    }
  }

  /** Số phòng trống (không có đêm nào bị chiếm) của một hạng cho cả kỳ ở; bỏ phòng có khoá cửa đang mất kết nối (Phase 151) */
  private async freeRooms(tx: Tx | PrismaService, propertyId: string, roomTypeId: string, checkIn: Date, checkOut: Date) {
    const blocked = await lockBlockedRoomIds(tx, propertyId);
    const rooms = await tx.room.findMany({
      where: { ...SELLABLE_ROOM, propertyId, roomTypeId, nights: { none: { night: { gte: checkIn, lt: checkOut } } } },
      select: { id: true, number: true, hkStatus: true },
      orderBy: { number: 'asc' },
    });
    return rooms.filter((r) => !blocked.has(r.id));
  }

  private async expireOld() {
    await this.prisma.upgradeOffer.updateMany({ where: { status: UpgradeOfferStatus.OFFERED, expiresAt: { lt: new Date() } }, data: { status: UpgradeOfferStatus.EXPIRED } });
  }

  /** Tạo lời mời cho các đặt phòng đủ điều kiện; mỗi dòng phòng chỉ được mời một lần */
  async generate(propertyId: string, actor: string, reservationId?: string) {
    const cfg = upsellCfg();
    await this.expireOld();
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } });
    const bd = fromDbDate(prop.businessDate);
    const types = await this.prisma.roomType.findMany({ where: { propertyId, isSellable: true, isActive: true }, select: { id: true, name: true, baseRate: true } });
    const res = await this.prisma.reservation.findMany({
      where: {
        propertyId, status: ReservationStatus.CONFIRMED, houseUse: false, overbooked: false, eventId: null,
        ...(reservationId ? { id: reservationId } : { checkIn: { gte: toDbDate(addDays(bd, cfg.minDays)), lte: toDbDate(addDays(bd, cfg.maxDays)) } }),
      },
      select: { id: true, code: true, checkIn: true, checkOut: true, rooms: { select: { id: true, room: { select: { roomTypeId: true } } } } },
    });
    if (reservationId && !res.length) throw new BadRequestException('Đặt phòng không đủ điều kiện mời nâng hạng (đã xác nhận, chưa đến, không phải Nội bộ, đoàn sự kiện hay bán vượt)');
    const offered = new Set((await this.prisma.upgradeOffer.findMany({ where: { reservationId: { in: res.map((r) => r.id) } }, select: { reservationRoomId: true } })).map((o) => o.reservationRoomId));
    const used = new Map<string, number>(); // số phòng hạng cao đã mời trong lần chạy này
    const out: { reservation: string; from: string; to: string; pricePerNight: bigint; token: string }[] = [];
    for (const r of res) {
      const nights = Math.round((r.checkOut.getTime() - r.checkIn.getTime()) / 86_400_000);
      for (const rr of r.rooms) {
        if (offered.has(rr.id)) continue;
        const from = types.find((t) => t.id === rr.room.roomTypeId);
        if (!from) continue;
        const to = nextTier(from, types);
        if (!to) continue;
        const price = upgradePrice(from.baseRate, to.baseRate, cfg.discountPct, cfg.roundTo);
        if (price <= 0n) continue;
        const free = (await this.freeRooms(this.prisma, propertyId, to.id, r.checkIn, r.checkOut)).length - (used.get(to.id) ?? 0);
        if (free <= cfg.buffer) continue;
        const arrival = new Date(r.checkIn.getTime() + 7 * 3600_000); // 14:00 giờ Việt Nam ngày đến
        const expiresAt = new Date(Math.min(Date.now() + cfg.expireHours * 3600_000, arrival.getTime()));
        if (expiresAt.getTime() <= Date.now()) continue;
        const token = randomBytes(24).toString('base64url');
        await this.prisma.$transaction(async (tx) => {
          const o = await tx.upgradeOffer.create({ data: { propertyId, reservationId: r.id, reservationRoomId: rr.id, fromRoomTypeId: from.id, toRoomTypeId: to.id, nights, pricePerNight: price, total: price * BigInt(nights), token, expiresAt, createdBy: actor } });
          await this.audit.log(tx, { actor, propertyId, action: 'upsell.offer', entity: 'upgrade_offer', entityId: o.id, after: { reservation: r.code, from: from.name, to: to.name, nights, pricePerNight: price, expiresAt } });
        });
        used.set(to.id, (used.get(to.id) ?? 0) + 1);
        out.push({ reservation: r.code, from: from.name, to: to.name, pricePerNight: price, token });
      }
    }
    return { created: out.length, offers: out };
  }

  async list(propertyId: string) {
    await this.expireOld();
    const rows = await this.prisma.upgradeOffer.findMany({
      where: { propertyId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { reservation: { select: { code: true, checkIn: true, checkOut: true, guest: { select: { fullName: true } } } }, fromRoomType: { select: { name: true } }, toRoomType: { select: { name: true } }, room: { select: { number: true } } },
    });
    return rows.map((o) => ({
      id: o.id, status: o.status, token: o.status === UpgradeOfferStatus.OFFERED ? o.token : null, reservationId: o.reservationId, code: o.reservation.code, guest: o.reservation.guest.fullName,
      checkIn: fromDbDate(o.reservation.checkIn), checkOut: fromDbDate(o.reservation.checkOut), from: o.fromRoomType.name, to: o.toRoomType.name, nights: o.nights,
      pricePerNight: o.pricePerNight, total: o.total, expiresAt: o.expiresAt, acceptedAt: o.acceptedAt, acceptedBy: o.acceptedBy, room: o.room?.number ?? null,
    }));
  }

  /** Trang công khai: chỉ hạng phòng, giá, hạn; không có thông tin cá nhân */
  async publicView(token: string) {
    const o = await this.prisma.upgradeOffer.findUnique({ where: { token }, include: { fromRoomType: { select: { name: true } }, toRoomType: { select: { name: true, maxAdults: true } }, reservation: { select: { checkIn: true, checkOut: true, property: { select: { name: true } } } } } });
    if (!o) throw new NotFoundException('Lời mời không tồn tại');
    const expired = o.status === UpgradeOfferStatus.OFFERED && o.expiresAt < new Date();
    return {
      property: o.reservation.property.name, from: o.fromRoomType.name, to: o.toRoomType.name, maxAdults: o.toRoomType.maxAdults,
      checkIn: fmtDate(fromDbDate(o.reservation.checkIn)), checkOut: fmtDate(fromDbDate(o.reservation.checkOut)), nights: o.nights,
      pricePerNight: o.pricePerNight.toString(), total: o.total.toString(), expiresAt: o.expiresAt, status: expired ? UpgradeOfferStatus.EXPIRED : o.status,
    };
  }

  async acceptByToken(token: string) {
    const o = await this.prisma.upgradeOffer.findUnique({ where: { token }, select: { id: true } });
    if (!o) throw new NotFoundException('Lời mời không tồn tại');
    return this.accept(o.id, 'GUEST');
  }
  async declineByToken(token: string) {
    const o = await this.prisma.upgradeOffer.findUnique({ where: { token }, select: { id: true } });
    if (!o) throw new NotFoundException('Lời mời không tồn tại');
    return this.decline(o.id, 'GUEST');
  }

  /** Nhận nâng hạng: đổi phòng và ghi phụ thu trong cùng một giao dịch */
  async accept(id: string, by: string, u?: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM upgrade_offers WHERE id = ${id}::uuid FOR UPDATE`;
      if (!rows.length) throw new NotFoundException('Lời mời không tồn tại');
      const o = await tx.upgradeOffer.findUniqueOrThrow({ where: { id } });
      if (o.status !== UpgradeOfferStatus.OFFERED) throw new ConflictException(o.status === UpgradeOfferStatus.ACCEPTED ? 'Lời mời đã được nhận' : 'Lời mời không còn hiệu lực');
      if (o.expiresAt < new Date()) {
        await tx.upgradeOffer.update({ where: { id }, data: { status: UpgradeOfferStatus.EXPIRED } });
        throw new GoneException('Lời mời đã hết hạn');
      }
      const property = await lockPropertyShared(tx, o.propertyId);
      const res = await tx.reservation.findUniqueOrThrow({ where: { id: o.reservationId }, select: { id: true, code: true, status: true, checkIn: true, checkOut: true, rooms: { select: { id: true, roomId: true, room: { select: { number: true, roomTypeId: true } } } }, folios: { where: { status: FolioStatus.OPEN }, orderBy: { createdAt: 'asc' }, select: { id: true } } } });
      const rr = res.rooms.find((x) => x.id === o.reservationRoomId);
      if (res.status !== ReservationStatus.CONFIRMED || !rr || rr.room.roomTypeId !== o.fromRoomTypeId) throw new ConflictException('Đặt phòng đã thay đổi, lời mời không còn áp dụng');
      if (!res.folios.length) throw new ConflictException('Đặt phòng chưa có folio đang mở');
      const free = await this.freeRooms(tx, o.propertyId, o.toRoomTypeId, res.checkIn, res.checkOut);
      if (!free.length) throw new ConflictException('Hạng phòng mới đã hết phòng trống');
      const target = free.find((r) => r.hkStatus === 'CLEAN' || r.hkStatus === 'INSPECTED') ?? free[0];
      await this.inventory.lockRooms(tx, [rr.roomId, target.id]);
      const checkIn = fromDbDate(res.checkIn) as IsoDate;
      const checkOut = fromDbDate(res.checkOut) as IsoDate;
      await tx.roomNight.deleteMany({ where: { reservationRoomId: rr.id } });
      await tx.reservationRoom.update({ where: { id: rr.id }, data: { roomId: target.id } });
      await this.inventory.hold(tx, { propertyId: o.propertyId, roomId: target.id, reservationRoomId: rr.id, checkIn, checkOut });
      const line = await this.folio.chargeTx(tx, { folioId: res.folios[0].id, property, department: 'ROOM_UPGRADE', gross: o.total, quantity: 1, description: `Nâng hạng phòng ${rr.room.number} → ${target.number}, ${o.nights} đêm × ${o.pricePerNight.toString()}`, sourceKey: `UPSELL:${o.id}`, actor: by === 'GUEST' ? 'guest' : by });
      const n = await tx.upgradeOffer.update({ where: { id }, data: { status: UpgradeOfferStatus.ACCEPTED, acceptedAt: new Date(), acceptedBy: by, roomId: target.id, folioLineId: line.id } });
      await this.audit.log(tx, { actor: u?.username ?? 'guest', propertyId: o.propertyId, action: 'upsell.accept', entity: 'upgrade_offer', entityId: id, before: { room: rr.room.number }, after: { reservation: res.code, room: target.number, total: o.total, by } });
      return { id: n.id, status: n.status, room: target.number, total: o.total.toString() };
    });
  }

  async decline(id: string, by: string, u?: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const o = await tx.upgradeOffer.findUnique({ where: { id } });
      if (!o) throw new NotFoundException('Lời mời không tồn tại');
      if (o.status !== UpgradeOfferStatus.OFFERED) throw new ConflictException('Lời mời không còn hiệu lực');
      const status = by === 'GUEST' ? UpgradeOfferStatus.DECLINED : UpgradeOfferStatus.CANCELLED;
      await tx.upgradeOffer.update({ where: { id }, data: { status } });
      await this.audit.log(tx, { actor: u?.username ?? 'guest', propertyId: o.propertyId, action: by === 'GUEST' ? 'upsell.decline' : 'upsell.cancel', entity: 'upgrade_offer', entityId: id });
      return { id, status };
    });
  }
}
