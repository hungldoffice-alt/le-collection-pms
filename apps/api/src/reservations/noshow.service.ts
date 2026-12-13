import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { NoShowTier, Prisma, ReconfirmStatus, ReservationStatus, Role } from '@lc/db';
import { addDays, fromDbDate, hasRooms, NOSHOW_TIER_LABEL, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, R } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { ReconfirmDto } from './dto';
import { noShowCuts, noShowForecast, noShowProb, reconfirmWindow, reservationRisks, type ReservationRisk } from './noshow';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const view = (r: ReservationRisk, types: Map<string, string>) => ({
  id: r.id, code: r.code, guestName: r.guestName, channel: r.channel, checkIn: r.checkIn, checkOut: r.checkOut, overbooked: r.overbooked,
  rooms: r.rooms.map((x) => ({ roomType: types.get(x.roomTypeId) ?? '?', count: x.count })),
  roomTotal: r.roomTotal.toString(), paid: r.paid.toString(), guarantee: r.guarantee, leadDays: r.leadDays, priorNoShows: r.priorNoShows,
  reconfirmStatus: r.reconfirmStatus, score: r.score, tier: r.tier, tierLabel: NOSHOW_TIER_LABEL[r.tier], factors: r.factors,
});

/**
 * Phase 118: rủi ro không đến và gọi xác nhận lại.
 * - Danh sách khách sắp đến kèm điểm / bậc rủi ro và lý do (từng yếu tố cộng bao nhiêu điểm).
 * - Mỗi giờ quét khách đến trong NOSHOW_RECONFIRM_DAYS ngày tới: bậc CAO chưa xác nhận lại thì tạo việc "gọi xác nhận lại"
 *   (một lần cho mỗi ngày đến), báo lễ tân qua realtime; tin nhắn RECONFIRM_REQUEST đi theo mẫu nếu quản lý bật mẫu.
 * - Lễ tân ghi kết quả: khách xác nhận (trừ 30 điểm, không đổi lại được) hoặc không liên lạc được.
 */
@Injectable()
export class NoShowService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(NoShowService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  onModuleInit() {
    if (!runsBackground()) return;
    const every = Number(process.env.NOSHOW_SCAN_MS ?? 3_600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scanAll().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async property(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true, kind: true, businessDate: true } });
    if (!p || !hasRooms(p.kind)) throw new NotFoundException('Không có cơ sở lưu trú ' + propertyId);
    return p;
  }

  private async typeCodes(propertyId: string) {
    return new Map((await this.prisma.roomType.findMany({ where: { propertyId }, select: { id: true, code: true } })).map((t) => [t.id, t.code]));
  }

  /** Khách sắp đến [from, to] (mặc định ngày kinh doanh → 7 ngày tới) theo rủi ro không đến, cao trước */
  async arrivals(propertyId: string, from?: string, to?: string) {
    const p = await this.property(propertyId);
    const bd = fromDbDate(p.businessDate);
    const f = (from && DATE.test(from) ? from : bd) as IsoDate;
    const t = (to && DATE.test(to) ? to : addDays(bd, 7)) as IsoDate;
    if (t < f) throw new BadRequestException('Ngày kết thúc phải từ ngày bắt đầu');
    if (Date.parse(t) - Date.parse(f) > 31 * 86_400_000) throw new BadRequestException('Tối đa 31 ngày');
    const [risks, types, forecast] = await Promise.all([
      reservationRisks(this.prisma, { propertyId, checkInFrom: f, checkInTo: t }),
      this.typeCodes(propertyId),
      noShowForecast(this.prisma, propertyId, f, addDays(t, 1)),
    ]);
    const rows = [...risks].sort((a, b) => b.score - a.score || a.checkIn.localeCompare(b.checkIn) || a.code.localeCompare(b.code));
    const count = (tier: NoShowTier) => risks.filter((r) => r.tier === tier).length;
    const nights = [...forecast].map(([k, v]) => {
      const [roomTypeId, date] = k.split('|');
      return { date, roomType: types.get(roomTypeId) ?? '?', expected: v.expected, cushion: v.cushion };
    }).filter((x) => x.expected > 0).sort((a, b) => a.date.localeCompare(b.date) || a.roomType.localeCompare(b.roomType));
    return {
      propertyId, from: f, to: t, businessDate: bd, cuts: noShowCuts(), prob: noShowProb(),
      summary: { total: risks.length, high: count(NoShowTier.HIGH), medium: count(NoShowTier.MEDIUM), low: count(NoShowTier.LOW), pendingReconfirm: risks.filter((r) => r.reconfirmStatus === ReconfirmStatus.PENDING).length },
      forecast: nights,
      rows: rows.map((r) => view(r, types)),
    };
  }

  /** Rủi ro không đến của một đặt phòng (màn đặt phòng) */
  async forReservation(id: string) {
    const r = await this.prisma.reservation.findUnique({ where: { id }, select: { id: true, status: true, houseUse: true, propertyId: true } });
    if (!r) throw new NotFoundException('Không có đặt phòng');
    if (r.status !== ReservationStatus.CONFIRMED || r.houseUse) return { applicable: false as const, status: r.status };
    const [risk] = await reservationRisks(this.prisma, { ids: [id] });
    return { applicable: true as const, ...view(risk, await this.typeCodes(r.propertyId)), cuts: noShowCuts() };
  }

  async scanAll(now = new Date()) {
    const props = await this.prisma.property.findMany({ where: { status: 'ACTIVE' }, select: { id: true, kind: true } });
    let created = 0;
    for (const p of props) if (hasRooms(p.kind)) created += (await this.scan(p.id, now)).created;
    return { created };
  }

  /** Tạo việc gọi xác nhận lại cho khách bậc CAO sắp đến (mỗi đặt phòng × ngày đến một lần) */
  async scan(propertyId: string, _now = new Date()) {
    const p = await this.property(propertyId);
    const w = reconfirmWindow(fromDbDate(p.businessDate));
    const risks = await reservationRisks(this.prisma, { propertyId, checkInFrom: w.from, checkInTo: w.to });
    const due = risks.filter((r) => r.tier === NoShowTier.HIGH && r.reconfirmStatus === null);
    if (!due.length) return { created: 0, codes: [] as string[] };
    const res = await this.prisma.reservationReconfirmation.createMany({
      data: due.map((r) => ({ reservationId: r.id, propertyId, checkIn: toDbDate(r.checkIn), tier: NoShowTier.HIGH, score: r.score, factors: r.factors as unknown as Prisma.InputJsonValue })),
      skipDuplicates: true,
    });
    if (res.count > 0) {
      const codes = due.map((r) => r.code);
      await this.audit.log(this.prisma, { actor: 'system', propertyId, action: 'reservation.reconfirm_prompt', entity: 'property', entityId: propertyId, after: { count: res.count, codes } });
      this.rt?.emit([`property:${propertyId}`], 'reservation.reconfirm', { propertyId, count: res.count, codes });
    }
    return { created: res.count, codes: due.map((r) => r.code) };
  }

  /** Ghi kết quả gọi xác nhận lại cho ngày đến hiện tại của đặt phòng */
  async reconfirm(id: string, dto: ReconfirmDto, actor: string) {
    if (dto.outcome === 'NO_RESPONSE' && !(dto.note && dto.note.trim().length >= 5)) throw new BadRequestException('Không liên lạc được: ghi đã gọi / nhắn qua kênh nào (ít nhất 5 ký tự)');
    const out = await this.prisma.$transaction(async (tx) => {
      const r = await tx.reservation.findUnique({ where: { id }, select: { id: true, code: true, propertyId: true, status: true, houseUse: true, checkIn: true } });
      if (!r) throw new NotFoundException('Không có đặt phòng');
      if (r.status !== ReservationStatus.CONFIRMED || r.houseUse) throw new ConflictException('Chỉ xác nhận lại đặt phòng đã xác nhận, chưa nhận phòng, không phải nội bộ');
      const [risk] = await reservationRisks(tx, { ids: [id] });
      const key = { reservationId_checkIn: { reservationId: id, checkIn: r.checkIn } };
      const cur = await tx.reservationReconfirmation.findUnique({ where: key });
      if (cur?.status === ReconfirmStatus.CONFIRMED) throw new ConflictException('Khách đã xác nhận lại cho ngày đến này');
      const status = dto.outcome === 'CONFIRMED' ? ReconfirmStatus.CONFIRMED : ReconfirmStatus.NO_RESPONSE;
      const data = { status, outcomeAt: new Date(), outcomeBy: actor, note: dto.note?.trim() || null };
      const row = cur
        ? await tx.reservationReconfirmation.update({ where: key, data })
        : await tx.reservationReconfirmation.create({ data: { reservationId: id, propertyId: r.propertyId, checkIn: r.checkIn, tier: risk.tier, score: risk.score, factors: risk.factors as unknown as Prisma.InputJsonValue, ...data } });
      await this.audit.log(tx, { actor, propertyId: r.propertyId, action: 'reservation.reconfirm', entity: 'reservation', entityId: id, after: { code: r.code, checkIn: fromDbDate(r.checkIn), outcome: status, scoreBefore: risk.score, note: data.note } });
      return row;
    });
    return { reconfirmation: { status: out.status, outcomeAt: out.outcomeAt, outcomeBy: out.outcomeBy, note: out.note }, risk: await this.forReservation(id) };
  }
}

@Controller()
export class NoShowController {
  constructor(private readonly svc: NoShowService) {}

  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES], 'param:propertyId') @Get('properties/:propertyId/arrivals/risk')
  arrivals(@Param('propertyId') pid: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.arrivals(pid, from, to);
  }

  @Allow(R.FRONT, 'param:propertyId') @Perm('FO.RES.RECONFIRM') @Post('properties/:propertyId/arrivals/risk/scan')
  scan(@Param('propertyId') pid: string) {
    return this.svc.scan(pid);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.SALES], 'reservation') @Get('reservations/:id/no-show-risk')
  risk(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.forReservation(id);
  }

  @Allow(R.FRONT, 'reservation') @Perm('FO.RES.RECONFIRM') @Post('reservations/:id/reconfirm')
  reconfirm(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReconfirmDto, @CurrentUser() u: AuthUser) {
    return this.svc.reconfirm(id, dto, u.username);
  }
}
