import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpException, HttpStatus, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Prisma, ReservationStatus, Role } from '@lc/db';
import { addDays, ETA_RE, fmtDate, FLIGHT_RE, fromDbDate, nightsBetween, prearrivalState, toDbDate } from '@lc/shared';
import { Type } from 'class-transformer';
import { ArrayMaxSize, Equals, IsArray, IsBoolean, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Public } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { OccupantInput } from '../compliance/dto';
import { normalizeOccupant } from '../compliance/residence.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import { ensurePrearrivalTx, prearrivalUrl } from '../common/prearrival-link';

export { ensurePrearrivalTx, prearrivalUrl };

const FO = [Role.FRONT_OFFICE, Role.MANAGER];
const TOKEN = /^[a-f0-9]{32}$/;
const slaMinutes = () => Math.max(15, +(process.env.PREARRIVAL_REQUEST_SLA_MIN ?? 120));

class SpaPick {
  @IsUUID() serviceId!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string;
  @Matches(ETA_RE, { message: 'Giờ dạng HH:mm' }) time!: string;
}
export class PrearrivalSubmitDto {
  @IsOptional() @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => OccupantInput) occupants?: OccupantInput[];
  @IsOptional() @Matches(ETA_RE, { message: 'Giờ đến dạng HH:mm' }) eta?: string;
  @IsOptional() @IsString() @MaxLength(10) arrivalFlight?: string;
  @IsOptional() @IsBoolean() pickup?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => SpaPick) spa?: SpaPick[];
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @Type(() => Boolean) @Equals(true, { message: 'Cần đồng ý để khách sạn dùng thông tin giấy tờ cho khai báo lưu trú' }) consent!: boolean;
}

type SpaRow = { serviceId: string; name: string; date: string; time: string; requestId: string };

/**
 * Phase 167: liên kết nhận phòng trước. Tin PREARRIVAL_CHECKIN (48 giờ trước ngày đến) mang liên kết riêng của đặt phòng; khách tự khai người ở
 * (quét QR CCCD / MRZ hộ chiếu ngay trên điện thoại, ảnh không rời máy khách), giờ đến, chuyến bay, xin xe đón, đặt trước spa.
 * Người ở ghi vào stay_occupants với self_reported = true (điền sẵn khai báo lưu trú); lễ tân đối chiếu giấy tờ thật lúc nhận phòng rồi lưu lại.
 * Không ghi đè hồ sơ khách từ biểu mẫu công khai.
 */
@Injectable()
export class PrearrivalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly rt: RealtimeGateway,
  ) {}

  private async byToken(token: string) {
    if (!TOKEN.test(token)) throw new NotFoundException('Liên kết không hợp lệ');
    const p = await this.prisma.prearrivalCheckin.findUnique({
      where: { token },
      include: {
        reservation: {
          include: {
            guest: { select: { fullName: true, nationality: true } },
            property: { select: { id: true, name: true } },
            rooms: { take: 4, include: { room: { select: { id: true, number: true, roomType: { select: { name: true } } } } } },
            occupants: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
          },
        },
      },
    });
    if (!p) throw new NotFoundException('Liên kết không hợp lệ');
    return p;
  }

  private closed(p: { expiresAt: Date; reservation: { status: ReservationStatus } }) {
    if (p.reservation.status === ReservationStatus.CHECKED_IN || p.reservation.status === ReservationStatus.CHECKED_OUT) return 'CHECKED_IN';
    if (p.reservation.status !== ReservationStatus.CONFIRMED || p.expiresAt < new Date()) return 'CLOSED';
    return null;
  }

  async view(token: string) {
    const p = await this.byToken(token);
    if (!p.openedAt) await this.prisma.prearrivalCheckin.update({ where: { id: p.id }, data: { openedAt: new Date() } });
    const r = p.reservation;
    const nat = (r.guest.nationality ?? '').toUpperCase();
    const spaServices = await this.spaCatalog(r.propertyId);
    const upgrade = await this.prisma.upgradeOffer.findFirst({ where: { reservationId: r.id, status: 'OFFERED', expiresAt: { gt: new Date() } }, select: { token: true } });
    const locked = r.occupants.some((o) => !o.selfReported || o.declaredAt || o.exportedAt);
    return {
      closed: this.closed(p),
      language: !nat || ['VN', 'VNM'].includes(nat) ? 'vi' : 'en',
      property: r.property,
      reservation: { code: r.code, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), adults: r.adults, children: r.children, roomTypes: [...new Set(r.rooms.map((x) => x.room.roomType.name))], eta: r.eta, arrivalFlight: r.arrivalFlight, pickup: r.pickup },
      guestName: r.guest.fullName,
      // không trả lại số giấy tờ đã khai: chỉ tên, quốc tịch để khách biết đã gửi
      occupants: r.occupants.map((o) => ({ fullName: o.fullName, nationality: o.nationality, hasId: !!o.idNumber })),
      occupantsLocked: locked,
      submittedAt: p.submittedAt,
      spa: spaServices,
      spaRequests: (p.spaRequests as SpaRow[] | null) ?? [],
      note: p.note,
      upgradeUrl: upgrade ? prearrivalUrl(upgrade.token).replace('/checkin/', '/upgrade/') : null,
      pickupOffered: (process.env.PREARRIVAL_PICKUP ?? 'on').toLowerCase() !== 'off',
    };
  }

  /** Dịch vụ spa đặt trước được: của chính cơ sở và các spa trong chuỗi (tối đa 30) */
  private async spaCatalog(propertyId: string) {
    const spas = await this.prisma.property.findMany({ where: { OR: [{ id: propertyId }, { kind: 'SPA', status: 'ACTIVE' }] }, select: { id: true, name: true, shortName: true } });
    const place = new Map(spas.map((p) => [p.id, p.shortName ?? p.name]));
    const rows = await this.prisma.spaService.findMany({
      where: { isActive: true, vipOnly: false, propertyId: { in: [...place.keys()] } },
      orderBy: [{ category: 'asc' }, { price: 'asc' }],
      take: 30,
      select: { id: true, name: true, durationMin: true, price: true, category: true, propertyId: true },
    });
    return rows.map((s) => ({ id: s.id, name: s.name, durationMin: s.durationMin, price: s.price, category: s.category, place: place.get(s.propertyId) ?? '' }));
  }

  async submit(token: string, dto: PrearrivalSubmitDto) {
    const ok = await this.redis.rateLimit(`prearrival:${token}`, 10, 600).catch(() => true);
    if (!ok) throw new HttpException({ statusCode: 429, message: 'Quý khách gửi nhiều lần quá, vui lòng thử lại sau ít phút' }, HttpStatus.TOO_MANY_REQUESTS);
    const p = await this.byToken(token);
    const shut = this.closed(p);
    if (shut) throw new ConflictException({ statusCode: 409, code: 'PREARRIVAL_CLOSED', message: shut === 'CHECKED_IN' ? 'Quý khách đã nhận phòng: vui lòng báo lễ tân nếu cần thay đổi' : 'Liên kết đã hết hạn' });
    const r = p.reservation;
    const stay = nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut));
    const flight = dto.arrivalFlight?.trim().toUpperCase() || null;
    if (flight && !FLIGHT_RE.test(flight)) throw new BadRequestException('Số hiệu chuyến bay chưa đúng (vd VN1823, VJ 321)');
    const people = dto.occupants ?? [];
    if (people.length > r.adults + r.children) throw new BadRequestException(`Đặt phòng có ${r.adults + r.children} khách: không khai quá số người`);
    const roomIds = new Set(r.rooms.map((x) => x.room.id));
    const onlyRoom = r.rooms.length === 1 ? r.rooms[0].room.id : null;
    const list = people.map((o, i) => normalizeOccupant({ ...o, roomId: undefined }, i, roomIds, onlyRoom));
    for (const [i, o] of list.entries()) if (!o.idNumber) throw new BadRequestException(`Người thứ ${i + 1}: nhập số ${o.nationality === 'VN' ? 'CCCD / định danh' : 'hộ chiếu'}`);
    const dupe = list.map((o) => o.idNumber).find((v, i, a) => v && a.indexOf(v) !== i);
    if (dupe) throw new BadRequestException(`Số giấy tờ ${dupe} bị nhập trùng`);
    if (list.length) list[0].isPrimary = true;
    const spa = dto.spa ?? [];
    const catalog = spa.length ? await this.spaCatalog(r.propertyId) : [];
    for (const s of spa) {
      if (!catalog.some((c) => c.id === s.serviceId)) throw new BadRequestException('Dịch vụ spa không còn nhận đặt trước');
      if (!(s.date >= stay[0] && s.date <= addDays(stay[stay.length - 1], 1))) throw new BadRequestException('Ngày spa phải trong thời gian lưu trú');
    }
    const pickupOn = (process.env.PREARRIVAL_PICKUP ?? 'on').toLowerCase() !== 'off';
    const actor = 'guest-prearrival';

    const out = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM reservations WHERE id = ${r.id}::uuid FOR UPDATE`;
      const occ = await tx.stayOccupant.findMany({ where: { reservationId: r.id }, select: { id: true, selfReported: true, declaredAt: true, exportedAt: true } });
      if (list.length) {
        if (occ.some((o) => !o.selfReported || o.declaredAt || o.exportedAt)) throw new ConflictException({ statusCode: 409, code: 'PREARRIVAL_LOCKED', message: 'Lễ tân đã nhập thông tin người ở: vui lòng báo lễ tân nếu cần sửa' });
        await tx.stayOccupant.deleteMany({ where: { reservationId: r.id, selfReported: true } });
        for (const o of list) await tx.stayOccupant.create({ data: { ...o, reservationId: r.id, selfReported: true } });
      }
      const data: Prisma.ReservationUpdateInput = {};
      if (dto.eta) data.eta = dto.eta;
      if (flight) data.arrivalFlight = flight;
      let transferJobId = p.transferJobId;
      if (pickupOn && dto.pickup !== undefined) {
        data.pickup = dto.pickup;
        const prev = transferJobId ? await tx.transferJob.findUnique({ where: { id: transferJobId }, select: { id: true, status: true } }) : null;
        const at = new Date(`${fromDbDate(r.checkIn)}T${dto.eta ?? r.eta ?? '12:00'}:00+07:00`);
        if (dto.pickup) {
          const base = { scheduledAt: at, endsAt: new Date(at.getTime() + 90 * 60_000), flightNumber: flight ?? r.arrivalFlight ?? null, passengerCount: Math.max(1, r.adults + r.children) };
          if (prev?.status === 'REQUESTED') await tx.transferJob.update({ where: { id: prev.id }, data: base });
          else if (!prev || prev.status === 'CANCELLED') {
            const t = await tx.transferJob.create({ data: { ...base, propertyId: r.propertyId, reservationId: r.id, direction: 'PICKUP', location: 'AIRPORT', place: process.env.PREARRIVAL_PICKUP_PLACE || 'Sân bay Phú Quốc', guestName: r.guest.fullName, status: 'REQUESTED', note: 'Khách xin xe đón qua liên kết nhận phòng trước: lễ tân báo giá, xếp xe', createdBy: actor } });
            transferJobId = t.id;
          }
        } else if (prev?.status === 'REQUESTED') {
          await tx.transferJob.update({ where: { id: prev.id }, data: { status: 'CANCELLED', note: 'Khách bỏ yêu cầu xe đón qua liên kết nhận phòng trước' } });
        }
      }
      if (Object.keys(data).length) await tx.reservation.update({ where: { id: r.id }, data });
      // spa: mỗi lựa chọn mới thành một yêu cầu khách (bộ phận spa / lễ tân xác nhận lịch)
      const had = ((p.spaRequests as SpaRow[] | null) ?? []).filter((x) => spa.some((s) => s.serviceId === x.serviceId && s.date === x.date && s.time === x.time));
      const rows: SpaRow[] = [...had];
      const roomId = r.rooms[0]?.room.id;
      for (const s of spa) {
        if (had.some((x) => x.serviceId === s.serviceId && x.date === s.date && x.time === s.time) || !roomId) continue;
        const c = catalog.find((x) => x.id === s.serviceId)!;
        const req = await tx.guestRequest.create({
          data: { propertyId: r.propertyId, roomId, reservationId: r.id, kind: 'SPA', preset: 'PREARRIVAL_SPA', message: `Đặt trước qua liên kết nhận phòng: ${c.name} (${c.durationMin} phút, ${c.place}) ngày ${fmtDate(s.date)} lúc ${s.time}`, preferredTime: s.time, language: 'vi', slaDueAt: new Date(Date.now() + slaMinutes() * 60_000) },
        });
        rows.push({ serviceId: s.serviceId, name: c.name, date: s.date, time: s.time, requestId: req.id });
      }
      const upd = await tx.prearrivalCheckin.update({
        where: { id: p.id },
        data: { submittedAt: new Date(), submitCount: { increment: 1 }, occupants: list.length || occ.length, eta: dto.eta ?? p.eta, arrivalFlight: flight ?? p.arrivalFlight, pickup: pickupOn && dto.pickup !== undefined ? dto.pickup : p.pickup, transferJobId, spaRequests: rows as unknown as Prisma.InputJsonValue, note: dto.note?.trim() || p.note },
      });
      await this.audit.log(tx, { actor, propertyId: r.propertyId, action: 'prearrival.submit', entity: 'reservation', entityId: r.id, after: { code: r.code, occupants: list.length, eta: dto.eta ?? null, pickup: dto.pickup ?? null, spa: rows.length }, sensitive: true });
      return upd;
    });
    this.rt.emit([`property:${r.propertyId}`], 'prearrival.submitted', { reservationId: r.id, code: r.code });
    return { ok: true, submittedAt: out.submittedAt };
  }

  // ------------------------------------------------------------ lễ tân

  /** Khách đến trong 7 ngày tới: trạng thái liên kết, giờ đến, xe đón, spa, số người đã tự khai */
  async board(propertyId: string, days = 7) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    const bd = fromDbDate(p.businessDate);
    const rows = await this.prisma.reservation.findMany({
      where: { propertyId, status: ReservationStatus.CONFIRMED, checkIn: { gte: p.businessDate, lte: toDbDate(addDays(bd, Math.min(14, Math.max(1, days)))) } },
      orderBy: [{ checkIn: 'asc' }, { code: 'asc' }],
      take: 300,
      select: { id: true, code: true, checkIn: true, checkOut: true, adults: true, children: true, eta: true, pickup: true, guest: { select: { fullName: true } }, prearrival: true, _count: { select: { occupants: { where: { selfReported: true } } } } },
    });
    const items = rows.map((r) => {
      const st = prearrivalState(r.prearrival);
      return {
        reservationId: r.id, code: r.code, guest: r.guest.fullName, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), pax: r.adults + r.children, eta: r.eta, pickup: r.pickup,
        state: st, id: r.prearrival?.id ?? null, submittedAt: r.prearrival?.submittedAt ?? null, selfReported: r._count.occupants, spa: ((r.prearrival?.spaRequests as SpaRow[] | null) ?? []).length, note: r.prearrival?.note ?? null,
      };
    });
    const count = (s: string) => items.filter((i) => i.state === s).length;
    return { businessDate: bd, items, summary: { arrivals: items.length, submitted: count('SUBMITTED') + count('REVIEWED'), toReview: count('SUBMITTED'), opened: count('OPENED'), notSent: count('NOT_SENT') } };
  }

  /** Lấy liên kết để gửi tay (hộp thư khách, email) */
  async link(u: AuthUser, reservationId: string) {
    const r = await this.prisma.reservation.findUnique({ where: { id: reservationId }, select: { id: true, propertyId: true, checkOut: true, status: true, code: true } });
    if (!r) throw new NotFoundException('Không có đặt phòng');
    if (!hasPerm(u, 'FO.PREARRIVAL', r.propertyId)) throw new ForbiddenException('Bạn chưa được cấp quyền nhận phòng trước (FO.PREARRIVAL)');
    if (r.status !== ReservationStatus.CONFIRMED) throw new ConflictException('Chỉ tạo liên kết cho đặt phòng đã xác nhận, chưa nhận phòng');
    const row = await this.prisma.$transaction(async (tx) => {
      const x = await ensurePrearrivalTx(tx, r, u.username);
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'prearrival.link', entity: 'reservation', entityId: r.id, after: { code: r.code } });
      return x;
    });
    return { url: prearrivalUrl(row.token), expiresAt: row.expiresAt };
  }

  async review(u: AuthUser, id: string) {
    const p = await this.prisma.prearrivalCheckin.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Không có liên kết');
    if (!hasPerm(u, 'FO.PREARRIVAL', p.propertyId)) throw new ForbiddenException('Bạn chưa được cấp quyền nhận phòng trước (FO.PREARRIVAL)');
    if (!p.submittedAt) throw new ConflictException('Khách chưa gửi thông tin');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.prearrivalCheckin.update({ where: { id }, data: { reviewedAt: new Date(), reviewedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: p.propertyId, action: 'prearrival.review', entity: 'reservation', entityId: p.reservationId });
      return r;
    });
  }
}

@Controller()
export class PrearrivalController {
  constructor(private readonly svc: PrearrivalService) {}

  @Public()
  @Get('prearrival/:token')
  view(@Param('token') token: string) {
    return this.svc.view(token);
  }

  @Public()
  @Post('prearrival/:token')
  submit(@Param('token') token: string, @Body() dto: PrearrivalSubmitDto) {
    return this.svc.submit(token, dto);
  }

  @Allow(FO, 'param:propertyId')
  @Perm('FO.PREARRIVAL')
  @Get('properties/:propertyId/prearrival')
  board(@Param('propertyId') propertyId: string, @Query('days') days?: string) {
    return this.svc.board(propertyId, Number(days) || 7);
  }

  @Allow(FO, 'reservation')
  @Perm('FO.PREARRIVAL')
  @Post('reservations/:id/prearrival-link')
  link(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.link(u, id);
  }

  @Allow(FO, 'any')
  @Perm('FO.PREARRIVAL')
  @Post('prearrival/:id/review')
  review(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.review(u, id);
  }
}

