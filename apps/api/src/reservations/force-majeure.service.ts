import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ForceMajeureAction, ForceMajeureStatus, ReservationStatus } from '@lc/db';
import { addDays, fromDbDate, nightsBetween, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { PrismaService } from '../prisma/prisma.service';
import type { DeclareForceMajeureDto, FmDeferDepositDto, FmExtendDto } from './dto';
import { activeEventTx, assertFmActor, fmReason, logFmActionTx } from './force-majeure';
import { FrontDeskService } from './front-desk.service';

const ACTION_VI: Record<ForceMajeureAction, string> = {
  WAIVE_FEE: 'Miễn phí huỷ / không đến',
  DEFER_DEPOSIT: 'Giữ cọc làm tín dụng',
  DISTRESS_RATE: 'Gia hạn giá hỗ trợ',
};

/**
 * Phase 65: sự kiện bất khả kháng (bão, huỷ chuyến bay / tàu). Quản lý khai báo theo khoảng ngày; trong thời gian hiệu lực,
 * lễ tân (FO.FM.ACTION) được: miễn phí huỷ / không đến (qua huỷ / no-show có forceMajeureEventId), giữ cọc làm tín dụng
 * thay vì hoàn, gia hạn cho khách kẹt lại với giá hỗ trợ (được dưới giá sàn). Mọi thao tác ghi force_majeure_actions + nhật ký.
 */
@Injectable()
export class ForceMajeureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly desk: FrontDeskService,
  ) {}

  async list(propertyId: string) {
    const rows = await this.prisma.forceMajeureEvent.findMany({ where: { propertyId }, orderBy: { startDate: 'desc' }, take: 50, include: { actions: { select: { action: true, amount: true } } } });
    return rows.map((e) => {
      const by = (k: ForceMajeureAction) => e.actions.filter((a) => a.action === k);
      return {
        id: e.id, kind: e.kind, title: e.title, startDate: fromDbDate(e.startDate), endDate: fromDbDate(e.endDate), status: e.status,
        distressRate: e.distressRate?.toString() ?? null, creditDays: e.creditDays, reason: e.reason, declaredBy: e.declaredBy, declaredAt: e.declaredAt, endedBy: e.endedBy, endedAt: e.endedAt,
        totals: (Object.keys(ACTION_VI) as ForceMajeureAction[]).map((k) => ({ action: k, label: ACTION_VI[k], count: by(k).length, amount: by(k).reduce((s, a) => s + a.amount, 0n).toString() })),
      };
    });
  }

  /** Sự kiện đang hiệu lực theo ngày kinh doanh của cơ sở (cho nút trên trang huỷ / no-show / gia hạn). */
  async active(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    const rows = await this.prisma.forceMajeureEvent.findMany({ where: { propertyId, status: ForceMajeureStatus.ACTIVE, endDate: { gte: p.businessDate } }, orderBy: { startDate: 'asc' } });
    return rows.map((e) => ({ id: e.id, kind: e.kind, title: e.title, startDate: fromDbDate(e.startDate), endDate: fromDbDate(e.endDate), distressRate: e.distressRate?.toString() ?? null, creditDays: e.creditDays }));
  }

  async declare(propertyId: string, dto: DeclareForceMajeureDto, u: AuthUser) {
    if (dto.endDate < dto.startDate) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    if (nightsBetween(dto.startDate as IsoDate, addDays(dto.endDate as IsoDate, 1)).length > 31) throw new BadRequestException('Một sự kiện tối đa 31 ngày; kéo dài thì khai báo sự kiện mới');
    return this.prisma.$transaction(async (tx) => {
      const p = await lockPropertyShared(tx, propertyId);
      // không khai lùi quá 7 ngày so với ngày kinh doanh (tránh hợp thức hoá miễn phí cũ)
      if (dto.startDate < addDays(fromDbDate(p.businessDate), -7)) throw new BadRequestException('Không khai báo lùi quá 7 ngày so với ngày kinh doanh');
      const ev = await tx.forceMajeureEvent.create({
        data: { propertyId, kind: dto.kind, title: dto.title.trim(), startDate: toDbDate(dto.startDate), endDate: toDbDate(dto.endDate), distressRate: dto.distressRate ? BigInt(dto.distressRate) : null, creditDays: dto.creditDays ?? 365, reason: dto.reason.trim(), declaredBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'force_majeure.declare', entity: 'force_majeure_event', entityId: ev.id, after: { kind: ev.kind, title: ev.title, startDate: dto.startDate, endDate: dto.endDate, distressRate: dto.distressRate ?? null, creditDays: ev.creditDays, reason: ev.reason }, sensitive: true });
      return { id: ev.id };
    });
  }

  async end(propertyId: string, id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const ev = await tx.forceMajeureEvent.findUnique({ where: { id } });
      if (!ev || ev.propertyId !== propertyId) throw new NotFoundException('Không có sự kiện');
      if (ev.status === ForceMajeureStatus.ENDED) return { id, status: ev.status };
      await tx.forceMajeureEvent.update({ where: { id }, data: { status: ForceMajeureStatus.ENDED, endedBy: u.username, endedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'force_majeure.end', entity: 'force_majeure_event', entityId: id, before: { status: ev.status }, after: { status: 'ENDED' } });
      return { id, status: ForceMajeureStatus.ENDED };
    });
  }

  /**
   * Giữ tiền cọc của đặt phòng đã huỷ / không đến làm tín dụng cho lần đặt sau (đến hết creditDays ngày), thay vì hoàn.
   * Tiền vẫn nằm trên folio (sổ không đổi); danh sách "Tiền cọc đang giữ" ghi rõ hạn và không nhắc hoàn.
   */
  async deferDeposit(propertyId: string, eventId: string, dto: FmDeferDepositDto, u: AuthUser) {
    assertFmActor(u, propertyId);
    const reason = fmReason(dto.reason);
    return this.prisma.$transaction(async (tx) => {
      const p = await lockPropertyShared(tx, propertyId);
      const res = await tx.reservation.findUnique({ where: { id: dto.reservationId }, include: { folios: { select: { id: true } } } });
      if (!res || res.propertyId !== propertyId) throw new NotFoundException('Không có đặt phòng ở cơ sở này');
      if (res.status !== ReservationStatus.CANCELLED && res.status !== ReservationStatus.NO_SHOW) throw new ConflictException('Chỉ giữ cọc cho đặt phòng đã huỷ hoặc không đến');
      const bd = fromDbDate(p.businessDate);
      const ev = await activeEventTx(tx, { eventId, propertyId, dates: [bd, fromDbDate(res.checkIn)] });
      const ids = res.folios.map((f) => f.id);
      const [l, pay] = await Promise.all([tx.folioLine.aggregate({ where: { folioId: { in: ids } }, _sum: { gross: true } }), tx.payment.aggregate({ where: { folioId: { in: ids } }, _sum: { amount: true } })]);
      const held = (pay._sum.amount ?? 0n) - (l._sum.gross ?? 0n);
      if (held <= 0n) throw new ConflictException('Đặt phòng không còn tiền cọc đang giữ');
      const until = addDays(bd, ev.creditDays);
      await tx.reservation.update({ where: { id: res.id }, data: { depositCreditUntil: toDbDate(until) } });
      await logFmActionTx(tx, { eventId: ev.id, propertyId, reservationId: res.id, action: ForceMajeureAction.DEFER_DEPOSIT, amount: held, reason, actor: u.username, detail: { creditUntil: until, event: ev.title } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'force_majeure.defer_deposit', entity: 'reservation', entityId: res.id, after: { code: res.code, held: held.toString(), creditUntil: until, eventId: ev.id, reason }, sensitive: true });
      return { id: res.id, held: held.toString(), creditUntil: until };
    });
  }

  /**
   * Khách đang ở bị kẹt (không bay / không có tàu): gia hạn ngày đi với giá hỗ trợ cho các đêm thêm. Giá không vượt giá đang ở
   * và không vượt distress_rate của sự kiện (nếu có); được dưới giá sàn hạng phòng (không cần FO.RES.RATE.FLOOR) vì đã gắn sự kiện.
   */
  async extend(propertyId: string, eventId: string, dto: FmExtendDto, u: AuthUser) {
    assertFmActor(u, propertyId);
    const reason = fmReason(dto.reason);
    const rate = BigInt(dto.rate);
    return this.prisma.serializable(async (tx) => {
      const p = await lockPropertyShared(tx, propertyId);
      const res = await tx.reservation.findUnique({ where: { id: dto.reservationId }, include: { rooms: { include: { nightRates: true } } } });
      if (!res || res.propertyId !== propertyId) throw new NotFoundException('Không có đặt phòng ở cơ sở này');
      if (res.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Giá hỗ trợ chỉ cho khách đang ở');
      if (res.houseUse) throw new ConflictException('Đặt phòng Nội bộ / Khách mời đã giá 0');
      const oldOut = fromDbDate(res.checkOut);
      if (dto.checkOut <= oldOut) throw new BadRequestException('Ngày đi mới phải sau ngày đi hiện tại');
      const ev = await activeEventTx(tx, { eventId, propertyId, dates: [fromDbDate(p.businessDate), oldOut] });
      if (ev.distressRate !== null && rate > ev.distressRate) throw new BadRequestException(`Giá hỗ trợ của sự kiện tối đa ${ev.distressRate.toLocaleString('vi-VN')} ₫/đêm`);
      const extra = nightsBetween(oldOut as IsoDate, dto.checkOut as IsoDate);
      let normal = 0n;
      for (const rr of res.rooms) {
        const cur = rr.nightRates.find((x) => fromDbDate(x.night) === addDays(oldOut, -1))?.rate ?? rr.ratePerNight;
        if (rate > cur) throw new BadRequestException('Giá hỗ trợ không cao hơn giá đang ở');
        normal += cur * BigInt(extra.length);
      }
      const r = await this.desk.changeDatesTx(tx, res.id, { checkIn: fromDbDate(res.checkIn), checkOut: dto.checkOut }, u.username);
      // giá từng đêm cho các đêm gia hạn: Night Audit đọc reservation_night_rates trước ratePerNight
      for (const rr of res.rooms) {
        for (const n of extra) {
          await tx.reservationNightRate.upsert({ where: { reservationRoomId_night: { reservationRoomId: rr.id, night: toDbDate(n) } }, create: { reservationRoomId: rr.id, night: toDbDate(n), rate }, update: { rate } });
        }
      }
      const charged = rate * BigInt(extra.length * res.rooms.length);
      await logFmActionTx(tx, { eventId: ev.id, propertyId, reservationId: res.id, action: ForceMajeureAction.DISTRESS_RATE, amount: normal - charged, reason, actor: u.username, detail: { fromCheckOut: oldOut, toCheckOut: dto.checkOut, nights: extra.length, rooms: res.rooms.length, rate: rate.toString(), normal: normal.toString(), event: ev.title } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'force_majeure.distress_rate', entity: 'reservation', entityId: res.id, after: { code: res.code, checkOut: dto.checkOut, rate: rate.toString(), nights: extra.length, eventId: ev.id, reason }, sensitive: true });
      return { ...r, rate: rate.toString(), nights: extra.length };
    });
  }

  /** Báo cáo: mọi thao tác theo sự kiện trong khoảng ngày (tách khỏi miễn giảm thường ở báo cáo kiểm soát). */
  async report(propertyId: string, from: IsoDate, to: IsoDate) {
    const rows = await this.prisma.forceMajeureActionLog.findMany({
      where: { propertyId, createdAt: { gte: new Date(`${from}T00:00:00+07:00`), lt: new Date(`${addDays(to, 1)}T00:00:00+07:00`) } },
      include: { event: { select: { title: true, kind: true } }, reservation: { select: { code: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((a) => ({ id: a.id, at: a.createdAt, event: a.event.title, kind: a.event.kind, action: a.action, actionLabel: ACTION_VI[a.action], reservation: a.reservation.code, reservationId: a.reservationId, amount: a.amount.toString(), reason: a.reason, actor: a.actor }));
  }
}
