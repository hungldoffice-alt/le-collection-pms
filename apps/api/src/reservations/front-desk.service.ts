import { pendingStayNights } from './stay-night';
import { assertRateFloorTx } from './rate-floor';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { HousekeepingStatus, Prisma, ReservationStatus, RoomKind } from '@lc/db';
import { IsoDate, addDays, fromDbDate, groupRegistrationLines, nightsBetween, toDbDate } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { OwnersService } from '../owners/owners.service';
import { lockPropertyShared } from '../common/property-lock';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { resolveSourceFx } from './source-fx';
import { ChangeDatesDto, GroupRegistrationQuery, ListReservationsQuery, MoveRoomDto, RES_STATUSES, SetRateDto, UpdateReservationDto } from './dto';
import { InventoryService } from './inventory.service';

/** Phòng giao cho khách được: Sạch hoặc Đã kiểm tra (như READY_FOR_ARRIVAL khi nhận phòng) */
const READY_FOR_ARRIVAL: HousekeepingStatus[] = [HousekeepingStatus.CLEAN, HousekeepingStatus.INSPECTED];
import { SmartLockService } from '../smart-lock/smart-lock.service';
import { FolioService } from '../folio/folio.service';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { chargeFee } from './cancel-fee';
import { guestIdsByName, likeSafe } from '../common/name-search';
import { goldenProfile } from '../guests/identity';

const EDITABLE: ReservationStatus[] = [ReservationStatus.TENTATIVE, ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN];
/** Đặt phòng vào được phiếu đăng ký theo đoàn (bỏ huỷ, không đến, danh sách chờ) */
const GROUP_CARD: ReservationStatus[] = [ReservationStatus.TENTATIVE, ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LABEL: Record<ReservationStatus, string> = {
  WAITLIST: 'trong danh sách chờ',
  TENTATIVE: 'đang chờ xác nhận',
  CONFIRMED: 'đã xác nhận',
  CHECKED_IN: 'đang ở',
  CHECKED_OUT: 'đã trả phòng',
  CANCELLED: 'đã huỷ',
  NO_SHOW: 'không đến',
};

/** Tách danh sách đêm (đã sắp xếp) thành các đoạn liên tiếp [từ, đến) để giữ phòng từng đoạn. */
function segments(nights: IsoDate[]): [IsoDate, IsoDate][] {
  const out: [IsoDate, IsoDate][] = [];
  for (const n of nights) {
    const last = out[out.length - 1];
    if (last && last[1] === n) last[1] = addDays(n, 1);
    else out.push([n, addDays(n, 1)]);
  }
  return out;
}

/**
 * Nghiệp vụ lễ tân trên đặt phòng có sẵn: tìm kiếm, sửa, đổi phòng, đổi ngày, không đến, phòng trống.
 * Mọi thay đổi tồn phòng chạy trong transaction SERIALIZABLE và khoá dòng phòng trước (như tạo đặt phòng).
 */
@Injectable()
export class FrontDeskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly folio: FolioService,
    private readonly locks: SmartLockService,
    private readonly owners: OwnersService,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  /** Danh sách đặt phòng có lọc. Chỉ trả họ tên khách, không trả liên hệ hay giấy tờ. */
  async list(propertyId: string, q: ListReservationsQuery) {
    const where: Prisma.ReservationWhereInput = { propertyId };
    const and: Prisma.ReservationWhereInput[] = [];
    if (q.status) {
      const st = q.status.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
      for (const s of st) if (!(RES_STATUSES as readonly string[]).includes(s)) throw new BadRequestException('Trạng thái không hợp lệ: ' + s);
      where.status = { in: st as ReservationStatus[] };
    }
    if (q.from || q.to) {
      const from = q.from ? toDbDate(q.from) : undefined;
      const to = q.to ? toDbDate(q.to) : undefined; // gồm cả ngày "to"
      switch (q.dateField ?? 'stay') {
        case 'arrival':
          where.checkIn = { gte: from, lte: to };
          break;
        case 'departure':
          where.checkOut = { gte: from, lte: to };
          break;
        case 'created':
          where.createdAt = { gte: from, lt: to ? toDbDate(addDays(q.to!, 1)) : undefined };
          break;
        default: // lưu trú: có ít nhất một đêm trong khoảng
          if (to) and.push({ checkIn: { lte: to } });
          if (from) and.push({ checkOut: { gt: from } });
      }
    }
    if (q.channel) where.channel = q.channel;
    if (q.segment) where.segment = q.segment;
    if (q.agentId) where.agentId = q.agentId;
    const text = q.q?.trim();
    if (text) {
      const folded = await guestIdsByName(this.prisma, text);
      and.push({
        OR: [
          { code: { contains: likeSafe(text), mode: 'insensitive' } },
          { agentRef: { contains: likeSafe(text), mode: 'insensitive' } },
          { guest: { fullName: { contains: likeSafe(text), mode: 'insensitive' } } },
          ...(folded.length ? [{ guestId: { in: folded } }] : []),
          { rooms: { some: { room: { number: text } } } },
        ],
      });
    }
    if (and.length) where.AND = and;
    const size = q.size ?? 50;
    const page = q.page ?? 0;
    const [total, rows] = await Promise.all([
      this.prisma.reservation.count({ where }),
      this.prisma.reservation.findMany({
        where,
        orderBy: q.dateField === 'departure' ? [{ checkOut: 'asc' }, { code: 'asc' }] : q.dateField === 'created' ? [{ createdAt: 'desc' }] : [{ checkIn: 'asc' }, { code: 'asc' }],
        skip: page * size,
        take: size,
        select: {
          id: true, code: true, status: true, channel: true, segment: true, checkIn: true, checkOut: true, adults: true, children: true, agentRef: true, createdAt: true, createdBy: true, optionUntil: true, holdExpiresAt: true, tentativeReason: true,
          guest: { select: { fullName: true, nationality: true, vip: true, blacklisted: true } },
          agent: { select: { id: true, name: true } },
          rooms: { select: { ratePerNight: true, room: { select: { number: true, roomType: { select: { code: true, name: true } } } } } },
          folios: { select: { id: true } },
        },
      }),
    ]);
    const balances = await this.balances(rows.flatMap((r) => r.folios.map((f) => f.id)));
    return {
      total, page, size,
      rows: rows.map((r) => {
        const nights = nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut)).length;
        const roomTotal = r.rooms.reduce((a, x) => a + x.ratePerNight * BigInt(nights), 0n);
        const balance = r.folios.reduce((a, f) => a + (balances.get(f.id) ?? 0n), 0n);
        return {
          id: r.id, code: r.code, status: r.status, channel: r.channel, segment: r.segment, agent: r.agent?.name ?? null, agentId: r.agent?.id ?? null, agentRef: r.agentRef,
          guest: r.guest.fullName, nationality: r.guest.nationality, vip: r.guest.vip, blacklisted: r.guest.blacklisted,
          checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), nights, adults: r.adults, children: r.children,
          rooms: r.rooms.map((x) => ({ number: x.room.number, type: x.room.roomType.code })),
          adr: r.rooms.length ? (roomTotal / BigInt(nights * r.rooms.length || 1)).toString() : '0',
          roomTotal: roomTotal.toString(), balance: balance.toString(),
          createdAt: r.createdAt.toISOString(), createdBy: r.createdBy,
          ...(r.status === ReservationStatus.TENTATIVE ? { optionUntil: (r.optionUntil ?? r.holdExpiresAt)?.toISOString() ?? null, tentativeReason: r.tentativeReason } : {}),
        };
      }),
    };
  }

  private async balances(folioIds: string[]) {
    const m = new Map<string, bigint>();
    if (!folioIds.length) return m;
    const [lines, pays] = await Promise.all([
      this.prisma.folioLine.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { gross: true } }),
      this.prisma.payment.groupBy({ by: ['folioId'], where: { folioId: { in: folioIds } }, _sum: { amount: true } }),
    ]);
    for (const l of lines) m.set(l.folioId, (m.get(l.folioId) ?? 0n) + (l._sum.gross ?? 0n));
    for (const p of pays) m.set(p.folioId, (m.get(p.folioId) ?? 0n) - (p._sum.amount ?? 0n));
    return m;
  }

  /**
   * Phiếu đăng ký lưu trú theo đoàn: mỗi phòng một dòng dữ liệu kèm danh sách khách (chỗ trống = null cho khách tự ghi).
   * Như phiếu từng khách: không trả số giấy tờ, ngày sinh, địa chỉ.
   */
  async groupRegistration(propertyId: string, q: GroupRegistrationQuery) {
    const ids = [...new Set((q.ids ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
    if (ids.some((x) => !UUID.test(x))) throw new BadRequestException('Mã đặt phòng không hợp lệ');
    const event = q.eventId
      ? await this.prisma.event.findFirst({ where: { id: q.eventId, propertyId }, select: { id: true, code: true, name: true, contactName: true, contactPhone: true, agent: { select: { name: true } } } })
      : null;
    if (q.eventId && !event) throw new NotFoundException('Không có đoàn / sự kiện');
    const rows = await this.prisma.reservation.findMany({
      where: { propertyId, status: { in: GROUP_CARD }, ...(event ? { eventId: event.id } : { id: { in: ids } }) },
      select: {
        id: true, code: true, agentRef: true, checkIn: true, checkOut: true, adults: true, children: true, mealPlan: true, houseUse: true,
        overbooked: true, overbookRate: true, waitlistRooms: true, waitlistRoomTypeId: true,
        guest: { select: { fullName: true, nationality: true } },
        agent: { select: { name: true } },
        rooms: { select: { ratePerNight: true, room: { select: { id: true, number: true, roomType: { select: { name: true } } } } }, orderBy: { room: { number: 'asc' } } },
        occupants: { where: { isPrimary: false, anonymizedAt: null, leftAt: null }, select: { fullName: true, nationality: true, roomId: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!rows.length) throw new NotFoundException('Đoàn chưa có đặt phòng nào để in phiếu đăng ký');
    const typeIds = [...new Set(rows.filter((r) => !r.rooms.length && r.waitlistRoomTypeId).map((r) => r.waitlistRoomTypeId!))];
    const types = new Map((typeIds.length ? await this.prisma.roomType.findMany({ where: { id: { in: typeIds } }, select: { id: true, name: true } }) : []).map((t) => [t.id, t.name]));
    const stays = rows.flatMap((r) => {
      // Bán vượt chưa xếp phòng: vẫn in đủ số phòng, ô số phòng để trống
      const rooms: { key: string; number: string | null; type: string; rate: bigint }[] = r.rooms.length
        ? r.rooms.map((x) => ({ key: x.room.id, number: x.room.number, type: x.room.roomType.name, rate: x.ratePerNight }))
        : Array.from({ length: r.waitlistRooms ?? 1 }, (_, i) => ({ key: String(i), number: null, type: types.get(r.waitlistRoomTypeId ?? '') ?? '', rate: r.overbookRate ?? 0n }));
      const lines = groupRegistrationLines({
        guest: r.guest, pax: r.adults + r.children, rooms: rooms.map((x) => x.key),
        sharers: r.occupants.map((o) => ({ fullName: o.fullName, nationality: o.nationality, room: o.roomId })),
      });
      return rooms.map((x, i) => ({
        reservationId: r.id, code: r.code, room: x.number, roomType: x.type,
        checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut),
        ratePerNight: r.houseUse ? '0' : x.rate.toString(), guests: lines[i],
      }));
    });
    stays.sort((a, b) => (a.room ?? '\uffff').localeCompare(b.room ?? '\uffff', 'vi', { numeric: true }) || a.checkIn.localeCompare(b.checkIn));
    const one = <T>(xs: T[]) => (new Set(xs).size === 1 ? xs[0] : null);
    return {
      propertyId,
      event: event ? { id: event.id, code: event.code, name: event.name, contactName: event.contactName, contactPhone: event.contactPhone } : null,
      agent: event?.agent?.name ?? one(rows.map((r) => r.agent?.name ?? null)),
      codes: rows.map((r) => r.code).sort(),
      agentRefs: [...new Set(rows.flatMap((r) => (r.agentRef ? [r.agentRef] : [])))].sort(),
      checkIn: rows.map((r) => fromDbDate(r.checkIn)).sort()[0],
      checkOut: rows.map((r) => fromDbDate(r.checkOut)).sort().at(-1)!,
      /** Có phòng đến / đi khác ngày chung của đoàn: bản in ghi ngày riêng ở từng phòng */
      mixedDates: new Set(rows.map((r) => `${fromDbDate(r.checkIn)}|${fromDbDate(r.checkOut)}`)).size > 1,
      adults: rows.reduce((a, r) => a + r.adults, 0),
      children: rows.reduce((a, r) => a + r.children, 0),
      mealPlan: one(rows.map((r) => r.mealPlan)),
      rooms: stays,
    };
  }

  /** Chi tiết cho màn hình lễ tân: khách (liên hệ, không giấy tờ), phòng, đêm, folio và số dư, các thao tác được phép. */
  async overview(id: string) {
    const r = await this.prisma.reservation.findUnique({
      where: { id },
      include: {
        guest: { select: { id: true, fullName: true, phone: true, email: true, nationality: true, idType: true, vip: true, tags: true, preferences: true, blacklisted: true, blacklistReason: true } },
        agent: { select: { id: true, code: true, name: true } },
        contract: { select: { id: true, code: true } },
        event: { select: { id: true, code: true, name: true } },
        // chính sách huỷ đi kèm để in xác nhận đặt phòng
        ratePlan: { select: { id: true, code: true, name: true, mealPlan: true, refundable: true, cancelFreeDays: true, cancelFeeNights: true, noShowFeeNights: true } },
        property: { select: { id: true, name: true, businessDate: true } },
        rooms: { include: { room: { select: { id: true, number: true, hkStatus: true, roomType: { select: { code: true, name: true } } } }, nights: { select: { night: true, roomId: true, kind: true }, orderBy: { night: 'asc' } } } },
        folios: { select: { id: true, label: true, status: true, adjustmentReason: true, _count: { select: { einvoices: true } } } },
        occupants: { where: { isPrimary: false, anonymizedAt: null }, select: { id: true, fullName: true, nationality: true, folioId: true, leftAt: true, roomId: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!r) throw new NotFoundException('Không có đặt phòng');
    const wlType = r.waitlistRoomTypeId ? await this.prisma.roomType.findUnique({ where: { id: r.waitlistRoomTypeId }, select: { id: true, code: true, name: true } }) : null;
    const bal = await this.balances(r.folios.map((f) => f.id));
    const dep = await this.prisma.payment.aggregate({ where: { folioId: { in: r.folios.map((f) => f.id) }, isDeposit: true }, _sum: { amount: true } });
    const bd = fromDbDate(r.property.businessDate);
    const checkIn = fromDbDate(r.checkIn);
    const checkOut = fromDbDate(r.checkOut);
    const nights = nightsBetween(checkIn, checkOut).length;
    const roomNumber = new Map<string, string>();
    const otherIds = [...new Set(r.rooms.flatMap((x) => x.nights.map((n) => n.roomId)))].filter((rid) => !r.rooms.some((x) => x.roomId === rid));
    if (otherIds.length) for (const o of await this.prisma.room.findMany({ where: { id: { in: otherIds } }, select: { id: true, number: true } })) roomNumber.set(o.id, o.number);
    for (const x of r.rooms) roomNumber.set(x.room.id, x.room.number);
    const folioTotal = r.folios.reduce((a, f) => a + (bal.get(f.id) ?? 0n), 0n);
    const history = await this.guestHistory(r.guest.id, r.id);
    const s = r.status;
    const ob = r.overbooked && s === ReservationStatus.CONFIRMED;
    return {
      id: r.id, code: r.code, status: r.status, channel: r.channel, segment: r.segment, note: r.note, specialRequest: r.specialRequest, cancelReason: r.cancelReason,
      cancelNo: r.cancelNo, cancelledAt: r.cancelledAt?.toISOString() ?? null, cancelledBy: r.cancelledBy, copiedFromId: r.copiedFromId,
      arrival: { eta: r.eta, etd: r.etd, arrivalFlight: r.arrivalFlight, departureFlight: r.departureFlight, pickup: r.pickup, dropoff: r.dropoff, earlyCheckIn: r.earlyCheckIn },
      waitlist: r.status === ReservationStatus.WAITLIST || ob ? { roomType: wlType, rooms: r.waitlistRooms ?? 1 } : null,
      overbook: ob ? { rate: (r.overbookRate ?? 0n).toString() } : null,
      // Chờ xác nhận do nhân viên tạo: hạn giữ chỗ, lý do; giữ phòng online / chờ cọc 15 phút: hạn giữ
      tentative: s === ReservationStatus.TENTATIVE
        ? { optionUntil: (r.optionUntil ?? r.holdExpiresAt)?.toISOString() ?? null, reason: r.tentativeReason ?? (r.holdExpiresAt ? 'Giữ phòng online / chờ cọc' : null), online: !!r.holdExpiresAt, expired: !!(r.optionUntil ?? r.holdExpiresAt) && (r.optionUntil ?? r.holdExpiresAt)! < new Date() }
        : null,
      confirmedAt: r.confirmedAt?.toISOString() ?? null, confirmedBy: r.confirmedBy,
      walk: r.walkedAt ? { at: r.walkedAt.toISOString(), to: r.walkedTo, compensation: (r.walkCompensation ?? 0n).toString() } : null,
      agentRef: r.agentRef, agent: r.agent, contract: r.contract, event: r.event,
      ratePlan: r.ratePlan, mealPlan: r.mealPlan, noPost: r.noPost, otaCollect: r.otaCollect, roomChargeLimit: r.roomChargeLimit?.toString() ?? null, houseUse: r.houseUse,
      property: { id: r.property.id, name: r.property.name, businessDate: bd },
      checkIn, checkOut, nights, adults: r.adults, children: r.children,
      createdAt: r.createdAt.toISOString(), createdBy: r.createdBy,
      guest: { id: r.guest.id, fullName: r.guest.fullName, phone: r.guest.phone, email: r.guest.email, nationality: r.guest.nationality, hasIdDocument: !!r.guest.idType, vip: r.guest.vip, tags: r.guest.tags, preferences: r.guest.preferences, blacklisted: r.guest.blacklisted, blacklistReason: r.guest.blacklistReason, history },
      rooms: r.rooms.map((x) => ({
        id: x.id, roomId: x.room.id, number: x.room.number, hkStatus: x.room.hkStatus, type: x.room.roomType,
        ratePerNight: x.ratePerNight.toString(),
        extraBeds: x.extraBeds, extraBedRate: x.extraBedRate.toString(),
        // các đêm đang giữ, kể cả đêm ở phòng cũ trước khi đổi phòng
        nights: x.nights.filter((n) => n.kind !== 'VIRTUAL_BLOCK').map((n) => ({ date: fromDbDate(n.night), room: roomNumber.get(n.roomId) ?? '?' })),
        // lịch sử đổi phòng: các đoạn liên tiếp ở cùng một phòng (đến = ngày đêm cuối + 1)
        segments: roomSegments(x.nights.filter((n) => n.kind !== 'VIRTUAL_BLOCK').map((n) => ({ date: fromDbDate(n.night), room: roomNumber.get(n.roomId) ?? '?' }))),
      })),
      roomTotal: r.rooms.reduce((a, x) => a + (x.ratePerNight + x.extraBedRate * BigInt(x.extraBeds)) * BigInt(nights), 0n).toString(),
      sharers: r.occupants.map((o) => ({ id: o.id, fullName: o.fullName, nationality: o.nationality, folioId: o.folioId, leftAt: o.leftAt?.toISOString() ?? null, room: o.roomId ? roomNumber.get(o.roomId) ?? null : null })),
      folios: r.folios.map((f) => ({ id: f.id, label: f.label, status: f.status, adjustment: f.adjustmentReason ?? null, balance: (bal.get(f.id) ?? 0n).toString() })),
      // Rà giao diện 13/12: đã xuất hoá đơn điện tử cho lượt ở (màn hình khoá Huỷ trả phòng, máy chủ vẫn chặn)
      einvoiced: r.folios.some((f) => f._count.einvoices > 0),
      balance: folioTotal.toString(),
      // Đêm chưa ghi tiền phòng nếu trả phòng lúc này (khách đi trước kiểm toán đêm): màn hình bắt chọn cách thu
      pendingNights: s === ReservationStatus.CHECKED_IN ? (await pendingStayNights(this.prisma, r.id, bd)).map((n) => ({ date: n.date, amount: n.amount.toString() })) : [],
      deposit: (dep._sum.amount ?? 0n).toString(),
      checkedOutAt: r.checkedOutAt?.toISOString() ?? null,
      actions: {
        checkIn: s === ReservationStatus.CONFIRMED && checkIn === bd && !ob,
        confirm: s === ReservationStatus.TENTATIVE && !r.holdExpiresAt,
        changeOption: s === ReservationStatus.TENTATIVE && !r.holdExpiresAt && !!r.optionUntil,
        checkOut: s === ReservationStatus.CHECKED_IN,
        undoCheckOut: s === ReservationStatus.CHECKED_OUT && !!r.checkedOutOn && fromDbDate(r.checkedOutOn) === bd,
        edit: EDITABLE.includes(s),
        moveRoom: EDITABLE.includes(s) && !ob,
        changeDates: EDITABLE.includes(s) && !ob,
        cancel: s === ReservationStatus.CONFIRMED || s === ReservationStatus.TENTATIVE || s === ReservationStatus.WAITLIST,
        noShow: s === ReservationStatus.CONFIRMED && checkIn <= bd,
        reinstate: s === ReservationStatus.CANCELLED && checkIn >= bd,
        copy: s !== ReservationStatus.WAITLIST && !ob,
        confirmWaitlist: (s === ReservationStatus.WAITLIST || ob) && checkIn >= bd,
        assignOverbook: ob && checkIn >= bd,
        walk: ob,
        share: (s === ReservationStatus.CONFIRMED && !ob) || s === ReservationStatus.CHECKED_IN,
        extraBed: EDITABLE.includes(s) && !ob,
      },
    };
  }

  private async load(tx: Tx, id: string) {
    const res = await tx.reservation.findUnique({ where: { id }, include: { rooms: true, guest: true } });
    if (!res) throw new NotFoundException('Không có đặt phòng');
    return res;
  }

  private editable(status: ReservationStatus) {
    if (!EDITABLE.includes(status)) throw new ConflictException(`Đặt phòng ${LABEL[status]}, không sửa được`);
  }

  async update(id: string, dto: UpdateReservationDto, actor?: string) {
    const out = await this.updateTx(id, dto, actor);
    // Phase 121: giờ đến / VIP / nhận sớm đổi thì hàng đợi buồng phòng xếp lại ngay
    if (dto.eta !== undefined || dto.earlyCheckIn !== undefined) this.rt?.emit([`property:${out.propertyId}`], 'hk.queue', { reservationId: id });
    return out;
  }

  private async updateTx(id: string, dto: UpdateReservationDto, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const res = await this.load(tx, id);
      this.editable(res.status);
      if (dto.guest && Object.keys(dto.guest).length) {
        if (res.guest.anonymizedAt) throw new ConflictException('Hồ sơ khách đã ẩn danh');
        await tx.guest.update({ where: { id: res.guestId }, data: dto.guest });
      }
      const data: Prisma.ReservationUpdateInput = {};
      for (const k of ['adults', 'children', 'note', 'specialRequest', 'channel', 'segment', 'agentRef', 'eta', 'etd', 'arrivalFlight', 'departureFlight', 'pickup', 'dropoff', 'noPost', 'otaCollect', 'mealPlan', 'earlyCheckIn'] as const) if (dto[k] !== undefined) (data as Record<string, unknown>)[k] = dto[k];
      if (dto.roomChargeLimit !== undefined) data.roomChargeLimit = dto.roomChargeLimit === null || dto.roomChargeLimit === '' ? null : BigInt(dto.roomChargeLimit);
      const fxIn = { sourceCurrency: dto.sourceCurrency, sourceAmount: dto.sourceAmount, sourceExchangeRate: dto.sourceExchangeRate };
      if (fxIn.sourceCurrency !== undefined || fxIn.sourceAmount !== undefined || fxIn.sourceExchangeRate !== undefined) {
        const prop = await tx.property.findUniqueOrThrow({ where: { id: res.propertyId }, select: { businessDate: true } });
        const fx = await resolveSourceFx(tx, prop.businessDate, fxIn);
        if (fx) Object.assign(data, fx);
      }
      if (dto.channel && dto.segment === undefined && !res.segment) {
        const src = await tx.bookingSource.findUnique({ where: { propertyId_name: { propertyId: res.propertyId, name: dto.channel } } });
        if (src?.defaultSegment) data.segment = src.defaultSegment;
      }
      const out = Object.keys(data).length ? await tx.reservation.update({ where: { id }, data }) : res;
      const before: Record<string, unknown> = {};
      for (const k of Object.keys(data)) before[k] = (res as Record<string, unknown>)[k];
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.update', entity: 'reservation', entityId: id, before: { ...before, guest: dto.guest ? '(đã sửa)' : undefined }, after: { ...data, guest: dto.guest ? Object.keys(dto.guest) : undefined }, sensitive: !!dto.guest });
      return out;
    });
  }

  /**
   * Đổi phòng. Chưa nhận phòng: chuyển toàn bộ đêm. Đang ở: chỉ chuyển các đêm từ ngày kinh doanh trở đi,
   * các đêm đã qua giữ nguyên phòng cũ; phòng cũ chuyển sang bẩn để buồng phòng dọn.
   */
  async moveRoom(id: string, dto: MoveRoomDto, actor?: string, user?: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      const res = await this.load(tx, id);
      const rr = res.rooms.find((x) => x.id === dto.reservationRoomId);
      if (!rr) throw new NotFoundException('Dòng phòng không thuộc đặt phòng này');
      if (rr.roomId === dto.roomId) throw new BadRequestException('Phòng mới trùng phòng hiện tại');
      const prop = await lockPropertyShared(tx, res.propertyId);
      await this.inventory.lockRooms(tx, [rr.roomId, dto.roomId]);
      this.editable(res.status);
      const target = await tx.room.findFirst({ where: { id: dto.roomId, propertyId: res.propertyId, isActive: true }, select: { id: true, number: true, kind: true, hkStatus: true, roomTypeId: true, roomType: { select: { isSellable: true } } } });
      if (!target) throw new NotFoundException('Phòng mới không có hoặc đang ngừng bán');
      // Khách đang ở vào phòng mới ngay: cùng quy tắc nhận phòng, chỉ giao phòng sạch (Sạch hoặc Đã kiểm tra)
      if (res.status === ReservationStatus.CHECKED_IN && !READY_FOR_ARRIVAL.includes(target.hkStatus)) {
        if (target.hkStatus === HousekeepingStatus.OUT_OF_ORDER || target.hkStatus === HousekeepingStatus.OUT_OF_SERVICE) throw new ConflictException(`Phòng ${target.number} đang hỏng hoặc tạm ngưng, không chuyển khách vào được`);
        const reason = dto.dirtyReason?.trim();
        if (!reason) throw new ConflictException({ statusCode: 409, code: 'ROOM_NOT_CLEAN', message: `Phòng ${target.number} chưa sạch. Báo buồng phòng dọn, hoặc chọn phòng sạch khác.` });
        if (reason.length < 5) throw new BadRequestException('Ghi rõ lý do chuyển khách vào phòng chưa sạch (ít nhất 5 ký tự)');
        if (!user || !hasPerm(user, 'FO.CHECKIN.DIRTY', res.propertyId)) throw new ForbiddenException('Chỉ quản lý ca được chuyển khách vào phòng chưa sạch');
      }
      if (!target.roomType.isSellable && !res.houseUse) throw new BadRequestException(`Phòng ${target.number} thuộc loại Nội bộ, chỉ dành cho đặt phòng Nội bộ / Khách mời`);
      if (res.houseUse && dto.ratePerNight !== undefined && BigInt(dto.ratePerNight) !== 0n) throw new BadRequestException('Đặt phòng Nội bộ / Khách mời có giá 0');
      if (res.rooms.some((x) => x.roomId === dto.roomId)) throw new ConflictException('Đặt phòng này đã có phòng ' + target.number);
      if (dto.ratePerNight !== undefined && !res.houseUse) await assertRateFloorTx(tx, this.audit, { propertyId: res.propertyId, roomTypeId: target.roomTypeId, rate: BigInt(dto.ratePerNight), user, actor, reason: dto.reason, reservationId: id, context: 'move_room' });
      const bd = fromDbDate(prop.businessDate);
      const checkIn = fromDbDate(res.checkIn);
      const checkOut = fromDbDate(res.checkOut);
      const from = res.status === ReservationStatus.CHECKED_IN && bd > checkIn ? bd : checkIn;
      if (from >= checkOut) throw new ConflictException('Không còn đêm nào để đổi phòng');
      const freed = await tx.roomNight.deleteMany({ where: { reservationRoomId: rr.id, night: { gte: toDbDate(from) } } });
      const old = await tx.room.findUniqueOrThrow({ where: { id: rr.roomId }, select: { number: true } });
      await tx.reservationRoom.update({ where: { id: rr.id }, data: { roomId: target.id, ratePerNight: dto.ratePerNight !== undefined ? BigInt(dto.ratePerNight) : undefined } });
      // giá mới áp dụng từ ngày đổi phòng: bỏ giá theo mùa của các đêm còn lại (nếu không, giá theo mùa vẫn đè giá mới)
      if (dto.ratePerNight !== undefined) await tx.reservationNightRate.deleteMany({ where: { reservationRoomId: rr.id, night: { gte: toDbDate(from) } } });
      await this.inventory.hold(tx, { propertyId: res.propertyId, roomId: target.id, reservationRoomId: rr.id, checkIn: from, checkOut });
      if (res.status === ReservationStatus.CHECKED_IN) {
        await tx.room.update({ where: { id: rr.roomId }, data: { hkStatus: HousekeepingStatus.DIRTY } });
        // Phase 31: thẻ phòng cũ hết hiệu lực ngay, cấp thẻ phòng mới
        await this.locks.revokeTx(tx, id, actor, 'move_room', rr.roomId);
        await this.locks.issueTx(tx, id, actor, 'move_room');
      }
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.move_room', entity: 'reservation', entityId: id, before: { room: old.number, ratePerNight: rr.ratePerNight.toString() }, after: { room: target.number, from, ratePerNight: dto.ratePerNight ?? rr.ratePerNight.toString(), reason: dto.reason, movedNights: freed.count, ...(dto.dirtyReason && !READY_FOR_ARRIVAL.includes(target.hkStatus) ? { hkStatus: target.hkStatus, dirtyReason: dto.dirtyReason.trim() } : {}) } });
      return { id, reservationRoomId: rr.id, from: old.number, to: target.number, fromDate: from };
    });
  }

  /**
   * Đổi ngày đến/đi hoặc gia hạn. Giữ các phòng hiện tại; phòng nào không trống thêm đêm thì báo lỗi và không đổi gì.
   * Đang ở: không đổi được ngày đến, ngày đi mới không trước ngày kinh doanh.
   */
  async changeDates(id: string, dto: ChangeDatesDto, actor?: string) {
    return this.prisma.serializable((tx) => this.changeDatesTx(tx, id, dto, actor));
  }

  /** Đổi ngày trong transaction có sẵn (Phase 65: gia hạn giá hỗ trợ ghi giá đêm mới cùng transaction). */
  async changeDatesTx(tx: Tx, id: string, dto: ChangeDatesDto, actor?: string) {
    const nights = nightsBetween(dto.checkIn, dto.checkOut); // kiểm tra ngày
    if (nights.length > 90) throw new BadRequestException('Tối đa 90 đêm');
    {
      const res = await this.load(tx, id);
      const prop = await lockPropertyShared(tx, res.propertyId);
      await this.inventory.lockRooms(tx, res.rooms.map((r) => r.roomId));
      this.editable(res.status);
      if (res.overbooked) throw new ConflictException('Đặt phòng bán vượt chưa xếp phòng: xếp phòng trước rồi mới đổi ngày');
      const bd = fromDbDate(prop.businessDate);
      const oldIn = fromDbDate(res.checkIn);
      const oldOut = fromDbDate(res.checkOut);
      const inHouse = res.status === ReservationStatus.CHECKED_IN;
      if (inHouse && dto.checkIn !== oldIn) throw new ConflictException('Khách đang ở: không đổi được ngày đến');
      if (inHouse && dto.checkOut < bd) throw new BadRequestException(`Ngày đi không được trước ngày kinh doanh ${bd}`);
      if (!inHouse && dto.checkIn < bd) throw new BadRequestException(`Ngày đến không được trước ngày kinh doanh ${bd}`);
      if (dto.checkIn === oldIn && dto.checkOut === oldOut) return { id, checkIn: oldIn, checkOut: oldOut, added: 0, released: 0 };
      // Phase 41: chủ tự ở đổi ngày: kiểm lại hạn mức, ngày cấm
      if (res.ownerContractId) await this.owners.assertOwnerStayTx(tx, { contractId: res.ownerContractId, propertyId: res.propertyId, roomIds: res.rooms.map((r) => r.roomId), checkIn: dto.checkIn as IsoDate, checkOut: dto.checkOut as IsoDate, excludeReservationId: id });

      const rrIds = res.rooms.map((r) => r.id);
      const released = await tx.roomNight.deleteMany({
        where: { reservationRoomId: { in: rrIds }, OR: [{ night: { lt: toDbDate(dto.checkIn) } }, { night: { gte: toDbDate(dto.checkOut) } }], ...(inHouse ? { night: { gte: toDbDate(bd) } } : {}) },
      });
      const floor = inHouse ? bd : dto.checkIn;
      let added = 0;
      for (const rr of res.rooms) {
        const have = new Set((await tx.roomNight.findMany({ where: { reservationRoomId: rr.id, roomId: rr.roomId }, select: { night: true } })).map((n) => fromDbDate(n.night)));
        const missing = nights.filter((n) => n >= floor && !have.has(n));
        for (const [a, b] of segments(missing)) {
          const h = await this.inventory.hold(tx, { propertyId: res.propertyId, roomId: rr.roomId, reservationRoomId: rr.id, checkIn: a, checkOut: b });
          added += h.nights;
        }
      }
      await tx.reservation.update({ where: { id }, data: { checkIn: toDbDate(dto.checkIn), checkOut: toDbDate(dto.checkOut) } });
      // khách đang ở đổi ngày đi: thẻ cũ hết hạn theo ngày cũ, cấp lại theo ngày đi mới
      if (inHouse && dto.checkOut !== oldOut) {
        await this.locks.revokeTx(tx, id, actor, 'change_dates');
        await this.locks.issueTx(tx, id, actor, 'change_dates');
      }
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.change_dates', entity: 'reservation', entityId: id, before: { checkIn: oldIn, checkOut: oldOut }, after: { checkIn: dto.checkIn, checkOut: dto.checkOut, addedNights: added, releasedNights: released.count } });
      return { id, checkIn: dto.checkIn, checkOut: dto.checkOut, added, released: released.count };
    }
  }

  /** Đổi giá mỗi đêm của một phòng (áp dụng cho các đêm Night Audit chưa ghi). */
  async setRate(id: string, dto: SetRateDto, actor?: string, user?: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const res = await this.load(tx, id);
      this.editable(res.status);
      const rr = res.rooms.find((x) => x.id === dto.reservationRoomId);
      if (!rr) throw new NotFoundException('Dòng phòng không thuộc đặt phòng này');
      if (res.houseUse && BigInt(dto.ratePerNight) !== 0n) throw new BadRequestException('Đặt phòng Nội bộ / Khách mời có giá 0');
      if (!res.houseUse) {
        const room = await tx.room.findUniqueOrThrow({ where: { id: rr.roomId }, select: { roomTypeId: true } });
        await assertRateFloorTx(tx, this.audit, { propertyId: res.propertyId, roomTypeId: room.roomTypeId, rate: BigInt(dto.ratePerNight), user, actor, reason: dto.reason, reservationId: id, context: 'set_rate' });
      }
      const out = await tx.reservationRoom.update({ where: { id: rr.id }, data: { ratePerNight: BigInt(dto.ratePerNight) } });
      // Sửa giá tay: bỏ giá từng đêm theo mùa, mọi đêm còn lại tính theo giá mới
      await tx.reservationNightRate.deleteMany({ where: { reservationRoomId: rr.id } });
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.set_rate', entity: 'reservation', entityId: id, before: { ratePerNight: rr.ratePerNight.toString() }, after: { ratePerNight: dto.ratePerNight, reason: dto.reason } });
      return { id: out.id, ratePerNight: out.ratePerNight.toString() };
    });
  }

  /** Khách không đến: từ ngày đến trở đi, nhả toàn bộ đêm. */
  async noShow(id: string, reason: string | undefined, actor?: string, fee?: { feeAmount?: string; user?: AuthUser; forceMajeureEventId?: string }) {
    return this.prisma.serializable(async (tx) => {
      const res = await this.load(tx, id);
      const prop = await lockPropertyShared(tx, res.propertyId);
      await this.inventory.lockRooms(tx, res.rooms.map((r) => r.roomId));
      if (res.status !== ReservationStatus.CONFIRMED) throw new ConflictException(`Đặt phòng ${LABEL[res.status]}, không đánh dấu không đến được`);
      if (fromDbDate(res.checkIn) > fromDbDate(prop.businessDate)) throw new ConflictException('Chưa tới ngày đến');
      const freed = await this.inventory.release(tx, res.rooms.map((r) => r.id));
      const charged = await chargeFee(tx, this.folio, { reservationId: id, code: res.code, property: prop, kind: 'NO_SHOW', feeAmount: fee?.feeAmount, user: fee?.user, actor, forceMajeureEventId: fee?.forceMajeureEventId, reason });
      const out = await tx.reservation.update({ where: { id }, data: { status: ReservationStatus.NO_SHOW, cancelReason: reason } });
      await this.locks.revokeTx(tx, id, actor, 'no_show');
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'reservation.no_show', entity: 'reservation', entityId: id, before: { status: res.status }, after: { status: out.status, reason, freedNights: freed, ...(charged ? { fee: charged.charged.toString(), policyFee: charged.amount.toString(), policy: charged.policy } : {}) } });
      return out;
    });
  }

  /**
   * Phòng trống cho khoảng ngày, theo hạng phòng: phòng trống MỌI đêm trong khoảng.
   * Không có phòng nguyên căn bị chặn bởi phòng con và ngược lại (dùng lưới tồn phòng).
   */
  async availability(propertyId: string, from: IsoDate, to: IsoDate) {
    const n = nightsBetween(from, to);
    if (n.length > 60) throw new BadRequestException('Tối đa 60 đêm');
    const grid = await this.inventory.grid(propertyId, from, to);
    const types = await this.prisma.roomType.findMany({ where: { propertyId, isActive: true }, select: { id: true, code: true, name: true, baseRate: true, maxAdults: true, maxChildren: true, isSellable: true }, orderBy: { baseRate: 'asc' } });
    const free = new Map<string, { id: string; number: string; kind: RoomKind; hkStatus: HousekeepingStatus }[]>();
    for (const r of grid.rooms) {
      if (!r.nights.every((x) => x.state === 'FREE')) continue;
      const list = free.get(r.roomType.id) ?? [];
      list.push({ id: r.id, number: r.number, kind: r.kind, hkStatus: r.hkStatus });
      free.set(r.roomType.id, list);
    }
    const total = new Map<string, number>();
    for (const r of grid.rooms) total.set(r.roomType.id, (total.get(r.roomType.id) ?? 0) + 1);
    return {
      propertyId, from, to, nights: n.length,
      roomTypes: types
        .filter((t) => total.has(t.id))
        .map((t) => ({ id: t.id, code: t.code, name: t.name, maxAdults: t.maxAdults, maxChildren: t.maxChildren, houseUse: !t.isSellable, baseRate: t.baseRate.toString(), totalRooms: total.get(t.id) ?? 0, available: free.get(t.id)?.length ?? 0, rooms: free.get(t.id) ?? [] })),
    };
  }

  /**
   * Lịch sử khách toàn chuỗi (hồ sơ khách dùng chung): số lần ở, số đêm, số cơ sở đã ở, lần ở gần nhất, tổng chi tiêu.
   * Chỉ trả số tổng hợp, không trả folio hay chi tiết phát sinh của cơ sở khác.
   */
  async guestHistory(guestId: string, excludeReservationId?: string) {
    const stays = await this.prisma.reservation.findMany({
      where: { guestId, status: ReservationStatus.CHECKED_OUT, ...(excludeReservationId ? { id: { not: excludeReservationId } } : {}) },
      select: { id: true, checkIn: true, checkOut: true, propertyId: true, property: { select: { name: true, shortName: true } } },
      orderBy: { checkOut: 'desc' },
    });
    const nights = stays.reduce((a, x) => a + nightsBetween(fromDbDate(x.checkIn), fromDbDate(x.checkOut)).length, 0);
    const spent = stays.length
      ? await this.prisma.folioLine.aggregate({ where: { folio: { reservationId: { in: stays.map((x) => x.id) } } }, _sum: { gross: true } })
      : null;
    const last = stays[0];
    // Phase 112: hồ sơ hợp nhất: giá trị trọn đời thuần (gồm spa, nhà hàng), hạng gợi ý, dị ứng và sở thích ghi chung toàn chuỗi
    const gp = await goldenProfile(this.prisma, guestId);
    return {
      stays: stays.length,
      nights,
      properties: new Set(stays.map((x) => x.propertyId)).size,
      lastStay: last ? { checkOut: fromDbDate(last.checkOut), property: last.property.shortName ?? last.property.name } : null,
      lifetimeSpend: (spent?._sum?.gross ?? 0n).toString(),
      ltvNet: gp.ltv.net.toString(),
      suggestedTier: gp.suggestedTier,
      tierReason: gp.tierReason,
      allergies: gp.allergies,
      preferences: gp.preferences.filter((p) => p.category !== 'ALLERGY').map((p) => ({ id: p.id, category: p.category, value: p.value, note: p.note })),
    };
  }

  /**
   * Phòng trống ở các cơ sở chị em (chỉ đọc) khi cơ sở mình hết phòng: số phòng trống mọi đêm theo hạng, giá gốc.
   * Chỉ trả số đếm, không trả số phòng, tên khách hay folio của cơ sở khác.
   */
  async sisterAvailability(propertyId: string, from: IsoDate, to: IsoDate) {
    const n = nightsBetween(from, to);
    if (n.length > 30) throw new BadRequestException('Tối đa 30 đêm');
    const others = await this.prisma.property.findMany({ where: { id: { not: propertyId }, status: 'ACTIVE', kind: { notIn: ['SPA', 'RESTAURANT'] } }, select: { id: true, name: true, shortName: true }, orderBy: { id: 'asc' } });
    const out = [];
    for (const p of others) {
      const a = await this.availability(p.id, from, to);
      const types = a.roomTypes.filter((t) => !t.houseUse).map((t) => ({ code: t.code, name: t.name, maxAdults: t.maxAdults, baseRate: t.baseRate, available: t.available, totalRooms: t.totalRooms }));
      out.push({ propertyId: p.id, name: p.shortName ?? p.name, available: types.reduce((x, t) => x + t.available, 0), roomTypes: types });
    }
    return { from, to, nights: n.length, properties: out };
  }

  /**
   * Tiền cọc đang giữ: đặt phòng chưa nhận phòng (hoặc đã huỷ / không đến mà chưa hoàn) có số dư folio âm (khách trả trước).
   * Dùng để đối chiếu cọc và nhắc hoàn cọc khi huỷ.
   */
  async deposits(propertyId: string) {
    const rows = await this.prisma.reservation.findMany({
      where: { propertyId, status: { in: [ReservationStatus.TENTATIVE, ReservationStatus.CONFIRMED, ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW] }, folios: { some: { payments: { some: { isDeposit: true } } } } },
      select: { id: true, code: true, status: true, checkIn: true, checkOut: true, depositCreditUntil: true, guest: { select: { fullName: true } }, folios: { select: { id: true } } },
      orderBy: { checkIn: 'asc' },
    });
    const bal = await this.balances(rows.flatMap((r) => r.folios.map((f) => f.id)));
    const today = new Date().toISOString().slice(0, 10);
    return rows
      .map((r) => ({ id: r.id, code: r.code, status: r.status, guest: r.guest.fullName, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), creditUntil: r.depositCreditUntil ? fromDbDate(r.depositCreditUntil) : null, held: (-r.folios.reduce((a, f) => a + (bal.get(f.id) ?? 0n), 0n)) }))
      .filter((r) => r.held > 0n)
      // Phase 65: cọc giữ làm tín dụng theo bất khả kháng còn hạn thì chưa phải hoàn
      .map((r) => ({ ...r, held: r.held.toString(), refundDue: (r.status === ReservationStatus.CANCELLED || r.status === ReservationStatus.NO_SHOW) && !(r.creditUntil && r.creditUntil >= today) }));
  }

  /** Mở thêm folio cho đặt phòng (tách hoá đơn: công ty trả tiền phòng, khách tự trả dịch vụ…). */
  async addFolio(id: string, label: string, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const res = await this.load(tx, id);
      if (!([ReservationStatus.TENTATIVE, ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN] as ReservationStatus[]).includes(res.status)) throw new ConflictException('Đặt phòng không còn mở folio được');
      const f = await tx.folio.create({ data: { propertyId: res.propertyId, reservationId: id, label } });
      await this.audit.log(tx, { actor, propertyId: res.propertyId, action: 'folio.open', entity: 'folio', entityId: f.id, after: { reservationId: id, label } });
      return f;
    });
  }
}

/** Gom các đêm liên tiếp cùng phòng thành đoạn { room, from, to } (to = ngày trả của đoạn). */
export function roomSegments(nights: { date: string; room: string }[]): { room: string; from: string; to: string }[] {
  const out: { room: string; from: string; to: string }[] = [];
  for (const n of nights) {
    const next = addDays(n.date as IsoDate, 1);
    const last = out[out.length - 1];
    if (last && last.room === n.room && last.to === n.date) last.to = next;
    else out.push({ room: n.room, from: n.date, to: next });
  }
  return out;
}

