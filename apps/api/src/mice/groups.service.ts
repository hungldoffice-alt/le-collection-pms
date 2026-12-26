import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EventStatus, ReservationStatus, RoomKind } from '@lc/db';
import { addDays, fromDbDate, nightsBetween } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from '../reservations/inventory.service';
import { ReservationsService } from '../reservations/reservations.service';
import { protectedRooms } from '../room-holds/allotment';
import { blockCells } from '../room-holds/blocks';
import type { GroupActionDto, RoomingListDto } from './dto';

const HOLDING: EventStatus[] = [EventStatus.TENTATIVE, EventStatus.DEFINITE];
const norm = (s: string) => s.trim().toLocaleLowerCase('vi').replace(/\s+/g, ' ');

export interface RoomingPlanRow {
  line: number;
  fullName: string;
  roomType: string | null;
  roomNumber: string | null;
  checkIn: string;
  checkOut: string;
  rate: string | null;
  error: string | null;
}

/**
 * Đoàn (theo Smile PMS): nhập rooming list tạo hàng loạt đặt phòng trong khối phòng của đoàn,
 * tự xếp số phòng, và nhận / trả phòng cả đoàn một lần.
 */
@Injectable()
export class GroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly reservations: ReservationsService,
    private readonly audit: AuditService,
  ) {}

  private async load(id: string) {
    const e = await this.prisma.event.findUnique({ where: { id }, include: { blocks: { select: { night: true } } } });
    if (!e) throw new NotFoundException('Không có sự kiện');
    return e;
  }

  /**
   * Kiểm tra và xếp phòng cho rooming list. Mọi dòng phải hợp lệ thì mới tạo; tạo tất cả trong MỘT giao dịch
   * nên hoặc đủ cả đoàn hoặc không tạo gì. Giá lấy từ khối phòng đêm đầu của hạng phòng (như đặt từng phòng).
   */
  async roomingList(eventId: string, dto: RoomingListDto, u: AuthUser) {
    const e = await this.load(eventId);
    if (!HOLDING.includes(e.status)) throw new ConflictException('Chỉ nhập rooming list cho sự kiện đang giữ chỗ hoặc đã chốt');
    if (!e.blocks.length) throw new ConflictException('Sự kiện chưa có khối phòng');
    const blockNights = e.blocks.map((b) => fromDbDate(b.night)).sort();
    const defIn = blockNights[0];
    const defOut = addDays(blockNights[blockNights.length - 1], 1);
    const rows = dto.rows.map((r, i) => ({ ...r, line: i + 1, checkIn: r.checkIn ?? defIn, checkOut: r.checkOut ?? defOut }));
    const from = rows.reduce((m, r) => (r.checkIn < m ? r.checkIn : m), defIn);
    const to = rows.reduce((m, r) => (r.checkOut > m ? r.checkOut : m), defOut);

    const [types, cells, grid, inv, others] = await Promise.all([
      this.prisma.roomType.findMany({ where: { propertyId: e.propertyId }, select: { id: true, code: true, name: true } }),
      blockCells(this.prisma, e.propertyId, from, to, eventId),
      this.inventory.grid(e.propertyId, from, to),
      this.inventory.inventory(e.propertyId, from, to),
      protectedRooms(this.prisma, e.propertyId, from, to, { eventId }),
    ]);
    const taken = new Set<string>(); // `${roomId}|${night}` đã xếp trong lần nhập này
    const need = new Map<string, number>(); // `${typeId}|${night}`
    const plan: (RoomingPlanRow & { roomId?: string; roomTypeId?: string; row: (typeof rows)[number] })[] = [];

    for (const r of rows) {
      const p: (typeof plan)[number] = { line: r.line, fullName: r.fullName.trim(), roomType: null, roomNumber: null, checkIn: r.checkIn, checkOut: r.checkOut, rate: null, error: null, row: r };
      plan.push(p);
      let nights: string[];
      try {
        nights = nightsBetween(r.checkIn, r.checkOut);
      } catch {
        p.error = 'Ngày đến, ngày đi không hợp lệ';
        continue;
      }
      const t = types.find((x) => norm(x.code) === norm(r.roomType) || norm(x.name) === norm(r.roomType));
      if (!t) {
        p.error = `Không có hạng phòng "${r.roomType}"`;
        continue;
      }
      p.roomType = t.code;
      p.roomTypeId = t.id;
      const missing = nights.find((n) => !cells.some((c) => c.roomTypeId === t.id && c.night === n));
      if (missing) {
        p.error = `Khối phòng không có hạng ${t.code} đêm ${missing}`;
        continue;
      }
      p.rate = cells.find((c) => c.roomTypeId === t.id && c.night === r.checkIn)!.rate;
      const fits = (room: (typeof grid.rooms)[number]) =>
        room.roomType.id === t.id && nights.every((n) => room.nights.find((x) => x.date === n)?.state === 'FREE' && !taken.has(`${room.id}|${n}`));
      let room: (typeof grid.rooms)[number] | undefined;
      if (r.roomNumber?.trim()) {
        room = grid.rooms.find((x) => norm(x.number) === norm(r.roomNumber!));
        if (!room) p.error = `Không có phòng ${r.roomNumber}`;
        else if (room.roomType.id !== t.id) p.error = `Phòng ${room.number} không thuộc hạng ${t.code}`;
        else if (!fits(room)) p.error = `Phòng ${room.number} đã có khách hoặc đã xếp cho dòng khác`;
        if (p.error) continue;
      } else {
        room = grid.rooms.find((x) => x.kind !== RoomKind.WHOLE_VILLA && fits(x));
        if (!room) {
          p.error = `Hết phòng trống hạng ${t.code} cho các đêm ${r.checkIn} đến ${r.checkOut}`;
          continue;
        }
      }
      if (!room) continue;
      for (const n of nights) {
        taken.add(`${room.id}|${n}`);
        need.set(`${t.id}|${n}`, (need.get(`${t.id}|${n}`) ?? 0) + 1);
      }
      p.roomId = room.id;
      p.roomNumber = room.number;
    }
    // Phòng trống còn lại phải đủ sau khi trừ phần đang giữ cho đối tác và đoàn khác
    for (const [k, count] of need) {
      const [typeId, night] = k.split('|');
      const free = (inv.find((t) => t.roomTypeId === typeId)?.available[night] ?? 0) - (others.get(k) ?? 0);
      if (free < count) {
        const bad = plan.filter((p) => p.roomTypeId === typeId && !p.error && nightsBetween(p.checkIn, p.checkOut).includes(night));
        for (const p of bad.slice(Math.max(0, free))) p.error = `Đêm ${night}: phòng trống còn lại đang giữ cho đối tác hoặc đoàn khác`;
      }
    }

    const out = plan.map(({ roomId: _r, roomTypeId: _t, row: _row, ...p }) => p);
    const errors = out.filter((p) => p.error).length;
    if (dto.dryRun || errors) return { created: false, errors, rows: out };

    const created = await this.prisma.serializable(async (tx) => {
      const list: { id: string; code: string; line: number }[] = [];
      for (const p of plan) {
        const r = p.row;
        const res = await this.reservations.createTx(
          tx,
          {
            propertyId: e.propertyId,
            guest: { fullName: p.fullName, ...(r.nationality ? { nationality: r.nationality.toUpperCase() } : {}), ...(r.phone ? { phone: r.phone } : {}) },
            checkIn: p.checkIn,
            checkOut: p.checkOut,
            rooms: [{ roomId: p.roomId!, ratePerNight: p.rate! }],
            channel: 'GROUP',
            adults: r.adults,
            children: r.children,
            note: r.note ?? `Đoàn ${e.code}`,
          },
          { actor: u.username, event: { eventId, agentId: e.agentId, billingRoute: e.roomBilling } },
        );
        list.push({ id: res.id, code: res.code, line: p.line });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'mice.rooming_list', entity: 'event', entityId: eventId, after: { reservations: list.map((x) => x.code) } });
      return list;
    });
    return { created: true, errors: 0, rows: out.map((p) => ({ ...p, reservation: created.find((c) => c.line === p.line) ?? null })) };
  }

  /** Nhận phòng cả đoàn: các đặt phòng CONFIRMED đến đúng ngày kinh doanh. Từng phòng xử lý riêng, phòng lỗi không chặn phòng khác. */
  async checkIn(eventId: string, dto: GroupActionDto, u: AuthUser) {
    const e = await this.load(eventId);
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: e.propertyId } });
    const list = await this.prisma.reservation.findMany({
      where: { eventId, status: ReservationStatus.CONFIRMED, checkIn: prop.businessDate, ...(dto.reservationIds ? { id: { in: dto.reservationIds } } : {}) },
      select: { id: true, code: true },
      orderBy: { code: 'asc' },
    });
    return this.each(list, (id) => this.reservations.checkIn(id, u.username));
  }

  /** Trả phòng cả đoàn: các đặt phòng đang ở, đến hạn đi (hoặc được chọn). Phòng còn nợ báo lỗi riêng. */
  async checkOut(eventId: string, dto: GroupActionDto, u: AuthUser) {
    const e = await this.load(eventId);
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: e.propertyId } });
    const list = await this.prisma.reservation.findMany({
      where: { eventId, status: ReservationStatus.CHECKED_IN, ...(dto.reservationIds ? { id: { in: dto.reservationIds } } : { checkOut: { lte: prop.businessDate } }) },
      select: { id: true, code: true },
      orderBy: { code: 'asc' },
    });
    return this.each(list, (id) => this.reservations.checkOut(id, u.username));
  }

  private async each(list: { id: string; code: string }[], fn: (id: string) => Promise<unknown>) {
    const done: string[] = [];
    const failed: { code: string; error: string }[] = [];
    for (const r of list) {
      try {
        await fn(r.id);
        done.push(r.code);
      } catch (err) {
        const res = (err as { getResponse?: () => unknown }).getResponse?.() as { message?: string | string[] } | undefined;
        const msg = res?.message ?? (err as Error).message;
        failed.push({ code: r.code, error: Array.isArray(msg) ? msg.join(', ') : String(msg) });
      }
    }
    return { done, failed };
  }
}
