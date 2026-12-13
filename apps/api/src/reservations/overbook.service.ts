import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { rampActiveTx } from './ramp-up';
import { ReservationStatus } from '@lc/db';
import { IsoDate, fromDbDate, hasRooms, nightsBetween, toDbDate } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { randomBytes } from 'crypto';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { PrismaService, Tx } from '../prisma/prisma.service';
import type { OverbookDto, OverbookLimitDto, WalkDto, WalkPlanDto } from './dto';
import { FrontDeskService } from './front-desk.service';
import { noShowCapOn, noShowForecast } from './noshow';
import { InventoryService } from './inventory.service';
import { resolveGuestTx } from '../guests/identity';
import { channelClosureCheckTx } from '../common/channel-closure';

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
    private readonly desk: FrontDeskService,
  ) {}

  /**
   * Phase 118: trần theo dự báo không đến. Bật (mặc định) thì mỗi hạng × đêm chỉ bán vượt tối đa
   * min(giới hạn quản lý đặt, số phòng dự kiến khách không đến làm tròn xuống). Tắt (OVERBOOK_NOSHOW_CAP=off) = cách cũ.
   */
  private async cushions(db: Tx | PrismaService, propertyId: string, from: IsoDate, to: IsoDate, roomTypeId?: string) {
    return noShowCapOn() ? noShowForecast(db, propertyId, from, to, roomTypeId) : null;
  }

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
    const [used, lim, cush, plan] = await Promise.all([this.usage(this.prisma, propertyId, from, to), this.limits(this.prisma, propertyId, from, to), this.cushions(this.prisma, propertyId, from, to), this.prisma.walkPriority.count({ where: { propertyId } })]);
    return {
      propertyId, from, to, noShowCap: cush !== null, walkPlanSisters: plan,
      roomTypes: types.map((t) => ({
        id: t.id, code: t.code, name: t.name, rooms: t._count.rooms, cap: overbookCap(t._count.rooms),
        nights: nights.map((d) => {
          const limit = lim.get(`${t.id}|${d}`) ?? 0;
          const u = used.get(`${t.id}|${d}`) ?? 0;
          const c = cush ? cush.get(`${t.id}|${d}`) ?? { expected: 0, cushion: 0 } : null;
          const effective = c ? Math.min(limit, c.cushion) : limit;
          return { date: d, limit, used: u, left: Math.max(0, effective - u), expectedNoShow: c?.expected ?? null, cushion: c?.cushion ?? null, effectiveLimit: effective };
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
      // Phase 118: chỉ bán vượt khi đã có thứ tự cơ sở chị em nhận khách, và không vượt số phòng dự kiến khách không đến
      if (dto.limit > 0 && noShowCapOn()) {
        if (!(await tx.walkPriority.count({ where: { propertyId } }))) throw new ConflictException({ statusCode: 409, code: 'WALK_PLAN_REQUIRED', message: 'Chưa có thứ tự cơ sở chị em nhận khách: khai báo ở Bán vượt → Kế hoạch chuyển khách trước khi mở bán vượt' });
        const cush = (await this.cushions(tx, propertyId, dto.from, dto.to, type.id))!;
        const above = nights.filter((d) => dto.limit > (cush.get(`${type.id}|${d}`)?.cushion ?? 0));
        if (above.length) {
          const detail = above.slice(0, 10).map((d) => `${d.split('-').reverse().join('/')}: ${cush.get(`${type.id}|${d}`)?.cushion ?? 0}`).join(', ');
          throw new ConflictException({ statusCode: 409, code: 'OVERBOOK_ABOVE_NOSHOW_FORECAST', message: `Giới hạn ${dto.limit} vượt số phòng dự kiến khách không đến (${detail}${above.length > 10 ? '…' : ''})`, nights: above });
        }
      }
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
    // Phase 164: không bán vượt khi đang mở bán dần
    if (await rampActiveTx(this.prisma, dto.propertyId, dto.checkIn as IsoDate, dto.checkOut as IsoDate)) throw new ConflictException({ statusCode: 409, code: 'RAMP_NO_OVERBOOK', message: 'Cơ sở đang mở bán dần theo giai đoạn: không bán vượt trong các đêm này' });
    return this.prisma.$transaction(async (tx) => {
      await lockPropertyShared(tx, prop.id);
      await this.lockType(tx, prop.id, type.id);
      const [used, lim, cush] = await Promise.all([this.usage(tx, prop.id, dto.checkIn, dto.checkOut, type.id), this.limits(tx, prop.id, dto.checkIn, dto.checkOut, type.id), this.cushions(tx, prop.id, dto.checkIn as IsoDate, dto.checkOut as IsoDate, type.id)]);
      const allowed = (d: string) => Math.min(lim.get(`${type.id}|${d}`) ?? 0, cush ? cush.get(`${type.id}|${d}`)?.cushion ?? 0 : Infinity);
      const short = nights.filter((d) => (used.get(`${type.id}|${d}`) ?? 0) + need > allowed(d));
      if (short.length) throw new ConflictException(`Hết chỗ bán vượt hạng ${type.code} các đêm ${short.join(', ')} (giới hạn do quản lý đặt${cush ? ', không quá số phòng dự kiến khách không đến' : ''})`);
      const closure = await channelClosureCheckTx(tx, { propertyId: prop.id, channel, checkIn: dto.checkIn as IsoDate, checkOut: dto.checkOut as IsoDate, reason: dto.channelClosureReason });
      const guest = await resolveGuestTx(tx, dto.guest, actor, this.audit);
      const res = await tx.reservation.create({
        data: {
          code: `${SHORT[prop.id] ?? 'LC'}-${randomBytes(4).toString('hex').toUpperCase()}`,
          propertyId: prop.id, guestId: guest.id, status: ReservationStatus.CONFIRMED, channel, segment: dto.segment,
          checkIn: toDbDate(dto.checkIn), checkOut: toDbDate(dto.checkOut), adults: dto.adults ?? 2, children: dto.children ?? 0,
          note: dto.note, specialRequest: dto.specialRequest, waitlistRoomTypeId: type.id, waitlistRooms: need,
          overbooked: true, overbookRate: dto.ratePerNight !== undefined ? BigInt(dto.ratePerNight) : type.baseRate, createdBy: actor, channelLeak: closure.leak,
        },
      });
      await tx.folio.create({ data: { propertyId: prop.id, reservationId: res.id, label: 'Khách' } });
      if (closure.leak) await this.audit.log(tx, { actor, propertyId: prop.id, action: 'reservation.channel_leak', entity: 'reservation', entityId: res.id, after: { code: res.code, channel, nights: closure.list, reason: closure.reason, closures: closure.closures }, sensitive: true });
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
      const skip = await this.walkPriorityCheck(tx, r, dto);
      const comp = dto.compensation ? BigInt(dto.compensation) : 0n;
      const out = await tx.reservation.update({
        where: { id },
        data: { status: ReservationStatus.CANCELLED, overbooked: false, cancelReason: `Chuyển khách (hết phòng): ${dto.reason}`, cancelledAt: new Date(), cancelledBy: actor, walkedAt: new Date(), walkedTo: dto.destinationPropertyId ? `${dto.destinationPropertyId}: ${dto.destination}` : dto.destination, walkCompensation: comp, walkedToPropertyId: dto.destinationPropertyId ?? null },
      });
      await this.audit.log(tx, { actor, propertyId: r.propertyId, action: 'reservation.walk', entity: 'reservation', entityId: id, after: { code: r.code, to: out.walkedTo, reason: dto.reason, compensation: comp.toString(), skipped: skip.skipped, skipReason: skip.skipped.length ? dto.skipReason : undefined }, sensitive: true });
      return { id, code: r.code, walkedTo: out.walkedTo, compensation: comp.toString() };
    });
  }

  // ------------------------------------------------------------ Phase 118: kế hoạch chuyển khách theo cụm

  /** Cụm của cơ sở và thứ tự cơ sở chị em nhận khách; kèm các cơ sở lưu trú có thể chọn (cùng cụm hoặc chưa có cụm) */
  async walkPlan(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true, kind: true, cluster: true } });
    if (!p || !hasRooms(p.kind)) throw new NotFoundException('Không có cơ sở lưu trú ' + propertyId);
    const [plan, props] = await Promise.all([
      this.prisma.walkPriority.findMany({ where: { propertyId }, orderBy: { rank: 'asc' } }),
      this.prisma.property.findMany({ where: { id: { not: propertyId }, status: 'ACTIVE' }, select: { id: true, name: true, shortName: true, kind: true, cluster: true }, orderBy: { id: 'asc' } }),
    ]);
    const name = new Map(props.map((x) => [x.id, x.shortName ?? x.name]));
    return {
      propertyId, cluster: p.cluster,
      sisters: plan.map((x) => ({ propertyId: x.sisterPropertyId, name: name.get(x.sisterPropertyId) ?? x.sisterPropertyId, rank: x.rank, note: x.note, updatedBy: x.updatedBy, updatedAt: x.updatedAt })),
      candidates: props.filter((x) => hasRooms(x.kind) && (!p.cluster || !x.cluster || x.cluster === p.cluster)).map((x) => ({ propertyId: x.id, name: x.shortName ?? x.name, cluster: x.cluster })),
    };
  }

  /**
   * Lưu cụm và thứ tự nhận khách (thứ tự trong danh sách = ưu tiên). Cơ sở chị em phải cùng cụm; cơ sở chưa có cụm
   * chỉ được gán cụm nếu người lưu cũng có quyền RM.WALK.PLAN tại đó. Danh sách rỗng = bỏ kế hoạch (khi đó không mở bán vượt được).
   */
  async setWalkPlan(propertyId: string, dto: WalkPlanDto, u: AuthUser) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true, kind: true, cluster: true } });
    if (!p || !hasRooms(p.kind)) throw new NotFoundException('Không có cơ sở lưu trú ' + propertyId);
    const ids = dto.sisters.map((x) => x.propertyId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Mỗi cơ sở chị em chỉ một lần');
    if (ids.includes(propertyId)) throw new BadRequestException('Không chọn chính cơ sở này');
    const sisters = await this.prisma.property.findMany({ where: { id: { in: ids } }, select: { id: true, kind: true, status: true, cluster: true } });
    const byId = new Map(sisters.map((x) => [x.id, x]));
    const adopt: string[] = [];
    for (const id of ids) {
      const s = byId.get(id);
      if (!s || !hasRooms(s.kind) || s.status !== 'ACTIVE') throw new NotFoundException(`Không có cơ sở lưu trú đang hoạt động ${id}`);
      if (s.cluster && s.cluster !== dto.cluster) throw new ConflictException({ statusCode: 409, code: 'WALK_CLUSTER_MISMATCH', message: `${id} thuộc cụm ${s.cluster}, khác cụm ${dto.cluster}: chỉ chuyển khách trong cùng cụm` });
      if (!s.cluster) {
        if (!hasPerm(u, 'RM.WALK.PLAN', id)) throw new ConflictException({ statusCode: 409, code: 'WALK_CLUSTER_MISMATCH', message: `${id} chưa thuộc cụm nào: quản lý ${id} cần gán cụm ${dto.cluster} trước` });
        adopt.push(id);
      }
    }
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.walkPriority.findMany({ where: { propertyId }, orderBy: { rank: 'asc' }, select: { sisterPropertyId: true, rank: true } });
      if (p.cluster !== dto.cluster) await tx.property.update({ where: { id: propertyId }, data: { cluster: dto.cluster } });
      if (adopt.length) await tx.property.updateMany({ where: { id: { in: adopt }, cluster: null }, data: { cluster: dto.cluster } });
      await tx.walkPriority.deleteMany({ where: { propertyId } });
      if (ids.length) await tx.walkPriority.createMany({ data: dto.sisters.map((x, i) => ({ propertyId, sisterPropertyId: x.propertyId, rank: i + 1, note: x.note?.trim() || null, updatedBy: u.username })) });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'rm.walk_plan', entity: 'property', entityId: propertyId, before: { cluster: p.cluster, sisters: before.map((x) => x.sisterPropertyId) }, after: { cluster: dto.cluster, sisters: ids, adoptedCluster: adopt } });
      return { propertyId, cluster: dto.cluster, sisters: ids.map((id, i) => ({ propertyId: id, rank: i + 1 })) };
    });
  }

  /** Phòng trống mọi đêm ở cơ sở chị em (hạng bán được) */
  private async sisterFree(sisterId: string, checkIn: IsoDate, checkOut: IsoDate) {
    const a = await this.desk.availability(sisterId, checkIn, checkOut);
    return a.roomTypes.filter((t) => !t.houseUse).reduce((x, t) => x + t.available, 0);
  }

  /** Cơ sở chị em theo thứ tự ưu tiên, còn bao nhiêu phòng trống cho đặt phòng bán vượt cần chuyển */
  async walkOptions(id: string) {
    const r = await this.prisma.reservation.findUnique({ where: { id }, select: { id: true, code: true, propertyId: true, status: true, overbooked: true, checkIn: true, checkOut: true, waitlistRooms: true } });
    if (!r) throw new NotFoundException('Không có đặt phòng');
    const plan = await this.walkPlan(r.propertyId);
    const ci = fromDbDate(r.checkIn);
    const co = fromDbDate(r.checkOut);
    const need = r.waitlistRooms ?? 1;
    const options = [];
    for (const s of plan.sisters) {
      const free = await this.sisterFree(s.propertyId, ci, co);
      options.push({ ...s, available: free, enough: free >= need });
    }
    return { reservationId: r.id, code: r.code, overbooked: r.overbooked, status: r.status, checkIn: ci, checkOut: co, rooms: need, cluster: plan.cluster, options, firstWithRooms: options.find((o) => o.enough)?.propertyId ?? null };
  }

  /**
   * Khi cơ sở có kế hoạch chuyển khách: nơi nhận là cơ sở chị em phải nằm trong kế hoạch; bỏ qua cơ sở xếp trên còn đủ phòng
   * (hoặc chuyển ra khách sạn ngoài khi cơ sở chị em còn phòng) phải ghi lý do ít nhất 10 ký tự.
   */
  private async walkPriorityCheck(tx: Tx, r: { propertyId: string; checkIn: Date; checkOut: Date; waitlistRooms: number | null }, dto: WalkDto) {
    const plan = await tx.walkPriority.findMany({ where: { propertyId: r.propertyId }, orderBy: { rank: 'asc' } });
    if (!plan.length) return { skipped: [] as string[] };
    const dest = dto.destinationPropertyId ?? null;
    const destRank = dest ? plan.find((x) => x.sisterPropertyId === dest)?.rank : Infinity;
    if (dest && destRank === undefined) throw new ConflictException({ statusCode: 409, code: 'WALK_NOT_IN_PLAN', message: `${dest} không có trong kế hoạch chuyển khách của cơ sở: chọn cơ sở trong danh sách hoặc khách sạn ngoài` });
    const need = r.waitlistRooms ?? 1;
    const skipped: string[] = [];
    for (const x of plan) {
      if (x.rank >= (destRank ?? Infinity)) break;
      if ((await this.sisterFree(x.sisterPropertyId, fromDbDate(r.checkIn), fromDbDate(r.checkOut))) >= need) skipped.push(x.sisterPropertyId);
    }
    if (skipped.length && !(dto.skipReason && dto.skipReason.trim().length >= 10)) {
      throw new ConflictException({ statusCode: 409, code: 'WALK_PRIORITY_SKIPPED', message: `Cơ sở ưu tiên hơn còn phòng (${skipped.join(', ')}): ghi lý do bỏ qua (ít nhất 10 ký tự)`, skipped });
    }
    return { skipped };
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
