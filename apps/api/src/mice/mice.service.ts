import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { BeoCategory, BeoTaskDept, BeoTaskStatus, EventStatus, FolioStatus, FunctionSetup, Prisma, ReservationStatus } from '@lc/db';
import { addDays, fmtDate, fromDbDate, nightsBetween, toDbDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { FolioService } from '../folio/folio.service';
import { PrismaService, Tx, isUniqueViolation } from '../prisma/prisma.service';
import { InventoryService } from '../reservations/inventory.service';
import { ReservationsService } from '../reservations/reservations.service';
import { protectedRooms } from '../room-holds/allotment';
import { blockCells } from '../room-holds/blocks';
import { MilestonesDto, TaskQuery } from './dto';
import { BlockDto, CreateEventDto, CreateSpaceDto, EventBillingDto, EventBookingDto, ReservationBillingDto, EventStatusDto, ItemDto, SessionDto, UpdateEventDto, UpdateSpaceDto } from './dto';
import { BEO_DEPARTMENT, postEventChargesTx } from './posting';

const SHORT: Record<string, string> = { LE_BOUTIQUE: 'BTQ', LE_GARDEN: 'GDN', LE_LODGE: 'LDG', LE_JARDIN: 'JRD', LE_HARMONY: 'HMN' };
const TZ = '+07:00';
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00${TZ}`);
const localTime = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(11, 16);
const HOLDING: EventStatus[] = [EventStatus.TENTATIVE, EventStatus.DEFINITE];
export const SETUP_LABEL: Record<FunctionSetup, string> = { THEATRE: 'Rạp hát', CLASSROOM: 'Lớp học', BANQUET: 'Bàn tròn', U_SHAPE: 'Chữ U', BOARDROOM: 'Bàn họp', COCKTAIL: 'Tiệc đứng' };

/** Chuyển trạng thái hợp lệ của sự kiện */
const NEXT: Record<EventStatus, EventStatus[]> = {
  INQUIRY: [EventStatus.TENTATIVE, EventStatus.DEFINITE, EventStatus.LOST],
  TENTATIVE: [EventStatus.DEFINITE, EventStatus.CANCELLED, EventStatus.LOST],
  DEFINITE: [EventStatus.COMPLETED, EventStatus.CANCELLED],
  COMPLETED: [],
  CANCELLED: [],
  LOST: [],
};

/** JSON chuẩn hoá thứ tự khoá (jsonb của PostgreSQL tự sắp lại khoá) để so bản BEO đã phát hành với hiện tại. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

/** Phase 50: dòng BEO giao cho bộ phận nào */
export const TASK_DEPT: Record<BeoCategory, BeoTaskDept> = {
  FOOD: BeoTaskDept.FNB,
  BEVERAGE: BeoTaskDept.FNB,
  ALCOHOL: BeoTaskDept.FNB,
  AV: BeoTaskDept.AV_ENGINEERING,
  ROOM_RENTAL: BeoTaskDept.SETUP,
  DECOR: BeoTaskDept.SETUP,
  OTHER: BeoTaskDept.OTHER,
};
export const TASK_DEPT_LABEL: Record<BeoTaskDept, string> = { FNB: 'Bếp / F&B', AV_ENGINEERING: 'Kỹ thuật, âm thanh ánh sáng', SETUP: 'Dựng / dọn, trang trí', OTHER: 'Khác' };

/**
 * Mốc cọc: tiền đã thu trên folio tổng trả dần cho các mốc theo thứ tự. Mốc quá hạn chưa đủ tiền = OVERDUE.
 */
export function milestoneStatus(ms: { seq: number; label: string; dueDate: string; amount: bigint }[], paid: bigint, today: string) {
  let left = paid;
  return [...ms]
    .sort((a, b) => a.seq - b.seq)
    .map((m) => {
      const covered = left >= m.amount ? m.amount : left > 0n ? left : 0n;
      left -= covered;
      const status = covered >= m.amount ? 'PAID' : m.dueDate < today ? 'OVERDUE' : covered > 0n ? 'PARTIAL' : 'DUE';
      return { seq: m.seq, label: m.label, dueDate: m.dueDate, amount: String(m.amount), covered: String(covered), status };
    });
}

function overlapError(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  return m.includes('event_session_no_overlap') || m.includes('23P01') || m.includes('exclusion constraint');
}

/**
 * MICE / tiệc / sự kiện: pipeline INQUIRY → TENTATIVE → DEFINITE → COMPLETED, các buổi dùng không gian (chống trùng giờ ở CSDL),
 * dòng BEO theo buổi (giá đã gồm phí phục vụ và VAT), khối phòng đoàn trừ vào phòng bán online, folio tổng mở khi chốt,
 * BEO phát hành có số phiên bản để bếp, F&B, buồng phòng, kỹ thuật đối chiếu thay đổi.
 */
@Injectable()
export class MiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly folio: FolioService,
    private readonly inventory: InventoryService,
    private readonly reservations: ReservationsService,
  ) {}

  // ------------------------------------------------------------ không gian

  spaces(propertyId: string) {
    return this.prisma.functionSpace.findMany({ where: { propertyId }, orderBy: [{ isActive: 'desc' }, { code: 'asc' }] });
  }

  private checkCapacity(capacity: Record<string, number>) {
    for (const [k, v] of Object.entries(capacity)) {
      if (!(k in FunctionSetup)) throw new BadRequestException(`Kiểu bố trí không hợp lệ: ${k}`);
      if (!Number.isInteger(v) || v < 1) throw new BadRequestException(`Sức chứa ${SETUP_LABEL[k as FunctionSetup]} phải là số nguyên dương`);
    }
    if (!Object.keys(capacity).length) throw new BadRequestException('Cần ít nhất một kiểu bố trí và sức chứa');
  }

  async createSpace(propertyId: string, dto: CreateSpaceDto, u: AuthUser) {
    this.checkCapacity(dto.capacity as Record<string, number>);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const s = await tx.functionSpace.create({ data: { propertyId, code: dto.code, name: dto.name, areaM2: dto.areaM2, capacity: dto.capacity, halfDayRate: BigInt(dto.halfDayRate ?? '0'), fullDayRate: BigInt(dto.fullDayRate ?? '0'), outdoor: dto.outdoor ?? false, setupMinutes: dto.setupMinutes ?? 0, teardownMinutes: dto.teardownMinutes ?? 0 } });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'mice.space.create', entity: 'function_space', entityId: s.id, after: { code: s.code, name: s.name } });
        return s;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Mã không gian đã có ở cơ sở này');
      throw e;
    }
  }

  async updateSpace(id: string, dto: UpdateSpaceDto, u: AuthUser) {
    if (dto.capacity) this.checkCapacity(dto.capacity as Record<string, number>);
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.functionSpace.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Không có không gian');
      const s = await tx.functionSpace.update({
        where: { id },
        data: { ...dto, halfDayRate: dto.halfDayRate === undefined ? undefined : BigInt(dto.halfDayRate), fullDayRate: dto.fullDayRate === undefined ? undefined : BigInt(dto.fullDayRate) },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'mice.space.update', entity: 'function_space', entityId: id, before: { name: before.name, isActive: before.isActive }, after: dto });
      return s;
    });
  }

  // ------------------------------------------------------------ sự kiện

  async list(propertyId: string, q: { status?: EventStatus; from?: string; to?: string }) {
    const events = await this.prisma.event.findMany({
      where: {
        propertyId,
        status: q.status,
        ...(q.from ? { endDate: { gte: toDbDate(q.from) } } : {}),
        ...(q.to ? { startDate: { lte: toDbDate(q.to) } } : {}),
      },
      include: {
        agent: { select: { code: true, name: true } },
        sessions: { where: { cancelled: false }, select: { items: { select: { quantity: true, unitPrice: true } } } },
        blocks: { select: { rooms: true, rate: true } },
        folio: { select: { payments: { select: { amount: true } } } },
      },
      orderBy: [{ startDate: 'asc' }, { code: 'asc' }],
    });
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    return events.map(({ sessions, blocks, folio, ...e }) => {
      const beo = sessions.reduce((a, s) => a + s.items.reduce((b, i) => b + i.unitPrice * BigInt(i.quantity), 0n), 0n);
      const rooms = blocks.reduce((a, b) => a + b.rate * BigInt(b.rooms), 0n);
      return {
        ...e,
        sessionCount: sessions.length,
        roomNights: blocks.reduce((a, b) => a + b.rooms, 0),
        estimate: { beo: String(beo), rooms: String(rooms), total: String(beo + rooms) },
        depositPaid: String((folio?.payments ?? []).reduce((a, p) => a + p.amount, 0n)),
        optionExpired: e.status === EventStatus.TENTATIVE && !!e.optionDate && e.optionDate < prop.businessDate,
      };
    });
  }

  private async nextCode(tx: Tx, propertyId: string, startDate: string) {
    const prefix = `EV-${SHORT[propertyId] ?? 'LC'}-${startDate.slice(2, 4)}${startDate.slice(5, 7)}-`;
    const n = await tx.event.count({ where: { code: { startsWith: prefix } } });
    return prefix + String(n + 1).padStart(2, '0');
  }

  private dates(d: { startDate?: string; endDate?: string; optionDate?: string; blockCutoff?: string }, cur?: { startDate: Date; endDate: Date }) {
    const start = d.startDate ?? (cur && fromDbDate(cur.startDate));
    const end = d.endDate ?? (cur && fromDbDate(cur.endDate));
    if (start && end && start > end) throw new BadRequestException('Ngày kết thúc phải sau hoặc bằng ngày bắt đầu');
    if (d.optionDate && start && d.optionDate > start) throw new BadRequestException('Hạn giữ chỗ phải trước ngày diễn ra');
  }

  async create(propertyId: string, dto: CreateEventDto, u: AuthUser) {
    this.dates(dto);
    if (dto.agentId && !(await this.prisma.salesAgent.findUnique({ where: { id: dto.agentId } }))) throw new BadRequestException('Không có đối tác');
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const code = await this.nextCode(tx, propertyId, dto.startDate);
          const e = await tx.event.create({
            data: {
              code,
              propertyId,
              name: dto.name,
              kind: dto.kind ?? 'MEETING',
              agentId: dto.agentId,
              contactName: dto.contactName,
              contactPhone: dto.contactPhone,
              contactEmail: dto.contactEmail,
              pax: dto.pax,
              startDate: toDbDate(dto.startDate),
              endDate: toDbDate(dto.endDate),
              optionDate: dto.optionDate ? toDbDate(dto.optionDate) : undefined,
              blockCutoff: dto.blockCutoff ? toDbDate(dto.blockCutoff) : undefined,
              depositRequired: BigInt(dto.depositRequired ?? '0'),
              note: dto.note,
              createdBy: u.username,
            },
          });
          await this.audit.log(tx, { actor: u.username, propertyId, action: 'mice.event.create', entity: 'event', entityId: e.id, after: { code, name: e.name, pax: e.pax } });
          return e;
        });
      } catch (e) {
        if (isUniqueViolation(e) && attempt < 3) continue;
        throw e;
      }
    }
  }

  private async load(id: string, tx: Tx | PrismaService = this.prisma) {
    const e = await tx.event.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Không có sự kiện');
    return e;
  }

  private editable(e: { status: EventStatus }) {
    if (e.status === EventStatus.COMPLETED || e.status === EventStatus.CANCELLED || e.status === EventStatus.LOST) throw new ConflictException('Sự kiện đã kết thúc, huỷ hoặc mất, không sửa được');
  }

  async update(id: string, dto: UpdateEventDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.load(id, tx);
      this.editable(before);
      this.dates(dto, before);
      const e = await tx.event.update({
        where: { id },
        data: {
          ...dto,
          startDate: dto.startDate ? toDbDate(dto.startDate) : undefined,
          endDate: dto.endDate ? toDbDate(dto.endDate) : undefined,
          optionDate: dto.optionDate ? toDbDate(dto.optionDate) : undefined,
          blockCutoff: dto.blockCutoff ? toDbDate(dto.blockCutoff) : undefined,
          depositRequired: dto.depositRequired === undefined ? undefined : BigInt(dto.depositRequired),
        },
      });
      const outside = await tx.eventSession.count({ where: { eventId: id, cancelled: false, OR: [{ date: { lt: e.startDate } }, { date: { gt: e.endDate } }] } });
      if (outside) throw new ConflictException('Có buổi nằm ngoài khoảng ngày mới. Dời hoặc huỷ buổi đó trước');
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'mice.event.update', entity: 'event', entityId: id, before: { pax: before.pax, startDate: before.startDate, endDate: before.endDate }, after: dto });
      return e;
    });
  }

  /** Đổi trạng thái. Giữ chỗ (TENTATIVE/DEFINITE) thì các buổi chiếm không gian; chốt (DEFINITE) thì mở folio tổng. */
  async setStatus(id: string, dto: EventStatusDto, u: AuthUser) {
    const cur = await this.load(id);
    if (cur.status === EventStatus.INQUIRY && HOLDING.includes(dto.status)) {
      // Bắt đầu giữ chỗ: khối phòng phải còn đủ phòng bán được
      const cells = await this.prisma.eventRoomBlock.findMany({ where: { eventId: id }, orderBy: { night: 'asc' } });
      const byType = new Map<string, { nights: string[]; rooms: Map<string, number> }>();
      for (const c of cells) {
        const g = byType.get(c.roomTypeId) ?? { nights: [] as string[], rooms: new Map<string, number>() };
        g.nights.push(fromDbDate(c.night));
        g.rooms.set(fromDbDate(c.night), c.rooms);
        byType.set(c.roomTypeId, g);
      }
      for (const [typeId, g] of byType) for (const n of g.nights) await this.checkBlockCapacity(cur, typeId, [n], g.rooms.get(n) ?? 0);
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const e = await this.load(id, tx);
        const prop = await lockPropertyShared(tx, e.propertyId);
        if (!NEXT[e.status].includes(dto.status)) throw new ConflictException(`Không chuyển được từ ${e.status} sang ${dto.status}`);
        if ((dto.status === EventStatus.CANCELLED || dto.status === EventStatus.LOST) && !dto.reason) throw new BadRequestException('Cần ghi lý do huỷ hoặc mất sự kiện');

        const data: Prisma.EventUpdateInput = { status: dto.status };
        if (dto.reason) data.lostReason = dto.reason;
        if (dto.status === EventStatus.TENTATIVE && !e.optionDate) {
          const opt = addDays(fromDbDate(prop.businessDate), 7);
          data.optionDate = toDbDate(opt < fromDbDate(e.startDate) ? opt : fromDbDate(e.startDate));
        }
        if (dto.status === EventStatus.DEFINITE && !e.folioId) {
          const f = await tx.folio.create({ data: { propertyId: e.propertyId, label: `Sự kiện ${e.code}` } });
          data.folio = { connect: { id: f.id } };
        }
        if (dto.status === EventStatus.COMPLETED) {
          if (fromDbDate(e.endDate) >= fromDbDate(prop.businessDate)) throw new ConflictException('Sự kiện chưa qua ngày kết thúc');
          const pending = await tx.eventItem.count({ where: { folioLineId: null, unitPrice: { gt: 0 }, session: { eventId: id, cancelled: false } } });
          if (pending) throw new ConflictException(`Còn ${pending} dòng BEO chưa ghi vào folio`);
        }
        const holds = HOLDING.includes(dto.status);
        await tx.eventSession.updateMany({ where: { eventId: id, cancelled: false }, data: { holdsSpace: holds } });
        const out = await tx.event.update({ where: { id }, data });
        await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'mice.event.status', entity: 'event', entityId: id, before: { status: e.status }, after: { status: dto.status, reason: dto.reason } });
        return out;
      });
    } catch (err) {
      if (overlapError(err)) throw new ConflictException('Không gian đã có sự kiện khác giữ chỗ trùng giờ. Đổi giờ hoặc không gian trước khi giữ chỗ');
      throw err;
    }
  }

  // ------------------------------------------------------------ buổi

  private async sessionData(tx: Tx, e: { id: string; propertyId: string; startDate: Date; endDate: Date }, dto: SessionDto) {
    const space = await tx.functionSpace.findUnique({ where: { id: dto.spaceId } });
    if (!space || space.propertyId !== e.propertyId) throw new BadRequestException('Không gian không thuộc cơ sở của sự kiện');
    if (!space.isActive) throw new BadRequestException(`Không gian ${space.name} đang ngừng sử dụng`);
    const cap = (space.capacity as Record<string, number>)[dto.setup];
    if (!cap) throw new BadRequestException(`${space.name} không bố trí được kiểu ${SETUP_LABEL[dto.setup]}`);
    if (dto.pax > cap) throw new BadRequestException(`${space.name} kiểu ${SETUP_LABEL[dto.setup]} tối đa ${cap} khách`);
    if (dto.date < fromDbDate(e.startDate) || dto.date > fromDbDate(e.endDate)) throw new BadRequestException('Ngày của buổi nằm ngoài thời gian sự kiện');
    const startsAt = at(dto.date, dto.start);
    const endsAt = dto.end > dto.start ? at(dto.date, dto.end) : at(addDays(dto.date, 1), dto.end);
    if (endsAt.getTime() - startsAt.getTime() > 24 * 3600_000) throw new BadRequestException('Một buổi không dài quá 24 giờ');
    // Phase 50: không gian bị giữ cả thời gian dựng trước và dọn sau (trigger CSDL tính khoảng giữ, ràng buộc chống trùng dùng khoảng đó)
    const setupMinutes = dto.setupMinutes ?? space.setupMinutes;
    const teardownMinutes = dto.teardownMinutes ?? space.teardownMinutes;
    return { spaceId: space.id, title: dto.title, date: toDbDate(dto.date), startsAt, endsAt, setup: dto.setup, pax: dto.pax, note: dto.note, setupMinutes, teardownMinutes };
  }

  private async withOverlap<T>(fn: () => Promise<T>) {
    try {
      return await fn();
    } catch (err) {
      if (overlapError(err)) throw new ConflictException('Không gian đã có sự kiện khác giữ chỗ trùng giờ (tính cả thời gian dựng và dọn)');
      throw err;
    }
  }

  async addSession(eventId: string, dto: SessionDto, u: AuthUser) {
    return this.withOverlap(() =>
      this.prisma.$transaction(async (tx) => {
        const e = await this.load(eventId, tx);
        this.editable(e);
        const data = await this.sessionData(tx, e, dto);
        const s = await tx.eventSession.create({ data: { ...data, eventId, holdsSpace: HOLDING.includes(e.status) } });
        await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'mice.session.create', entity: 'event_session', entityId: s.id, after: { event: e.code, title: s.title, startsAt: s.startsAt } });
        return s;
      }),
    );
  }

  async updateSession(id: string, dto: SessionDto, u: AuthUser) {
    return this.withOverlap(() =>
      this.prisma.$transaction(async (tx) => {
        const before = await tx.eventSession.findUnique({ where: { id }, include: { event: true, items: { select: { folioLineId: true } } } });
        if (!before) throw new NotFoundException('Không có buổi');
        this.editable(before.event);
        if (before.cancelled) throw new ConflictException('Buổi đã huỷ');
        if (before.items.some((i) => i.folioLineId)) throw new ConflictException('Buổi đã ghi doanh thu vào folio, không đổi được');
        const data = await this.sessionData(tx, before.event, dto);
        const s = await tx.eventSession.update({ where: { id }, data });
        await this.audit.log(tx, { actor: u.username, propertyId: before.event.propertyId, action: 'mice.session.update', entity: 'event_session', entityId: id, before: { spaceId: before.spaceId, startsAt: before.startsAt, pax: before.pax }, after: dto });
        return s;
      }),
    );
  }

  async cancelSession(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.eventSession.findUnique({ where: { id }, include: { event: true, items: { select: { folioLineId: true } } } });
      if (!s) throw new NotFoundException('Không có buổi');
      this.editable(s.event);
      if (s.items.some((i) => i.folioLineId)) throw new ConflictException('Buổi đã ghi doanh thu vào folio. Giảm trừ trên folio thay vì huỷ buổi');
      const out = await tx.eventSession.update({ where: { id }, data: { cancelled: true, holdsSpace: false } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.event.propertyId, action: 'mice.session.cancel', entity: 'event_session', entityId: id, before: { title: s.title, startsAt: s.startsAt } });
      return out;
    });
  }

  // ------------------------------------------------------------ dòng BEO

  async addItem(sessionId: string, dto: ItemDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.eventSession.findUnique({ where: { id: sessionId }, include: { event: true } });
      if (!s) throw new NotFoundException('Không có buổi');
      this.editable(s.event);
      if (s.cancelled) throw new ConflictException('Buổi đã huỷ');
      const it = await tx.eventItem.create({ data: { sessionId, category: dto.category, description: dto.description, quantity: dto.quantity, unitPrice: BigInt(dto.unitPrice), note: dto.note } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.event.propertyId, action: 'mice.item.create', entity: 'event_item', entityId: it.id, after: { event: s.event.code, ...dto } });
      return it;
    });
  }

  private async itemForEdit(tx: Tx, id: string) {
    const it = await tx.eventItem.findUnique({ where: { id }, include: { session: { include: { event: true } } } });
    if (!it) throw new NotFoundException('Không có dòng BEO');
    this.editable(it.session.event);
    if (it.folioLineId) throw new ConflictException('Dòng đã ghi vào folio. Giảm trừ hoặc điều chỉnh trên folio');
    return it;
  }

  async updateItem(id: string, dto: ItemDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.itemForEdit(tx, id);
      const it = await tx.eventItem.update({ where: { id }, data: { category: dto.category, description: dto.description, quantity: dto.quantity, unitPrice: BigInt(dto.unitPrice), note: dto.note } });
      await this.audit.log(tx, { actor: u.username, propertyId: before.session.event.propertyId, action: 'mice.item.update', entity: 'event_item', entityId: id, before: { quantity: before.quantity, unitPrice: String(before.unitPrice) }, after: dto });
      return it;
    });
  }

  async deleteItem(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.itemForEdit(tx, id);
      await tx.eventItem.delete({ where: { id } });
      await this.audit.log(tx, { actor: u.username, propertyId: before.session.event.propertyId, action: 'mice.item.delete', entity: 'event_item', entityId: id, before: { description: before.description, quantity: before.quantity, unitPrice: String(before.unitPrice) } });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------ khối phòng

  /**
   * Kiểm tra trước khi ghi: số phòng còn phải giữ cho đoàn (khối mới trừ phần đã đặt) không vượt số phòng còn bán được
   * sau khi trừ allotment đối tác và khối của đoàn khác. Sự kiện mới hỏi (INQUIRY) chưa giữ phòng nên không kiểm.
   */
  private async checkBlockCapacity(e: { id: string; propertyId: string }, roomTypeId: string, nights: string[], rooms: number) {
    const from = nights[0];
    const toExcl = addDays(nights[nights.length - 1], 1);
    const [inv, others, mine, prop] = await Promise.all([
      this.inventory.inventory(e.propertyId, from, toExcl),
      protectedRooms(this.prisma, e.propertyId, from, toExcl, { eventId: e.id }),
      blockCells(this.prisma, e.propertyId, from, toExcl, e.id),
      this.prisma.property.findUniqueOrThrow({ where: { id: e.propertyId } }),
    ]);
    const t = inv.find((x) => x.roomTypeId === roomTypeId);
    for (const n of nights) {
      if (n < fromDbDate(prop.businessDate)) continue;
      const picked = mine.find((c) => c.roomTypeId === roomTypeId && c.night === n)?.picked ?? 0;
      const need = Math.max(0, rooms - picked);
      // phòng đã đặt của đoàn nằm trong "đã bán" của inventory nên chỉ so phần còn phải giữ
      const free = (t?.available[n] ?? 0) - (others.get(`${roomTypeId}|${n}`) ?? 0);
      if (free < need) throw new ConflictException(`Đêm ${n} hạng ${t?.name ?? ''}: chỉ còn ${Math.max(0, free)} phòng để giữ thêm cho đoàn`);
    }
  }

  async setBlock(eventId: string, dto: BlockDto, u: AuthUser) {
    if (dto.from > dto.to) throw new BadRequestException('Đêm cuối phải sau hoặc bằng đêm đầu');
    const e = await this.load(eventId);
    this.editable(e);
    const rt = await this.prisma.roomType.findUnique({ where: { id: dto.roomTypeId } });
    if (!rt || rt.propertyId !== e.propertyId) throw new BadRequestException('Hạng phòng không thuộc cơ sở của sự kiện');
    if (!rt.isSellable && dto.rooms > 0) throw new BadRequestException('Loại phòng Nội bộ không mở bán, không giữ khối cho sự kiện');
    const nights = nightsBetween(dto.from, addDays(dto.to, 1));
    if (nights.length > 31) throw new BadRequestException('Một lần đặt khối tối đa 31 đêm');
    if (HOLDING.includes(e.status) && dto.rooms > 0) await this.checkBlockCapacity(e, dto.roomTypeId, nights, dto.rooms);
    await this.prisma.$transaction(async (tx) => {
      for (const n of nights) {
        const night = toDbDate(n);
        if (dto.rooms === 0) await tx.eventRoomBlock.deleteMany({ where: { eventId, roomTypeId: dto.roomTypeId, night } });
        else
          await tx.eventRoomBlock.upsert({
            where: { eventId_roomTypeId_night: { eventId, roomTypeId: dto.roomTypeId, night } },
            create: { eventId, roomTypeId: dto.roomTypeId, night, rooms: dto.rooms, rate: BigInt(dto.rate) },
            update: { rooms: dto.rooms, rate: BigInt(dto.rate) },
          });
      }
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'mice.block.set', entity: 'event', entityId: eventId, after: { roomType: rt.code, ...dto } });
    });
    return this.blocks(eventId);
  }

  async blocks(eventId: string) {
    const e = await this.load(eventId);
    const b = await this.prisma.eventRoomBlock.aggregate({ where: { eventId }, _min: { night: true }, _max: { night: true } });
    if (!b._min.night || !b._max.night) return [];
    const types = await this.prisma.roomType.findMany({ where: { propertyId: e.propertyId }, select: { id: true, code: true, name: true } });
    const cells = await blockCells(this.prisma, e.propertyId, fromDbDate(b._min.night), addDays(fromDbDate(b._max.night), 1), eventId);
    return cells.map((c) => ({ ...c, roomType: types.find((t) => t.id === c.roomTypeId) }));
  }

  /** Đặt phòng cho khách trong đoàn, giá theo khối. Phòng vượt khối vẫn đặt được nếu còn phòng trống chưa giữ cho ai. */
  async book(eventId: string, dto: EventBookingDto, u: AuthUser) {
    const e = await this.load(eventId);
    if (!HOLDING.includes(e.status)) throw new ConflictException('Chỉ đặt phòng cho sự kiện đang giữ chỗ hoặc đã chốt');
    const nights = nightsBetween(dto.checkIn, dto.checkOut);
    const rooms = await this.prisma.room.findMany({ where: { id: { in: dto.roomIds }, propertyId: e.propertyId }, select: { id: true, number: true, roomTypeId: true } });
    if (rooms.length !== new Set(dto.roomIds).size) throw new BadRequestException('Có phòng không thuộc cơ sở của sự kiện');
    const cells = await blockCells(this.prisma, e.propertyId, dto.checkIn, dto.checkOut, eventId);
    const rate = new Map<string, bigint>();
    for (const r of rooms) {
      const c = cells.find((x) => x.roomTypeId === r.roomTypeId && x.night === dto.checkIn);
      if (!c) throw new BadRequestException(`Khối phòng của đoàn không có hạng của phòng ${r.number} đêm ${dto.checkIn}`);
      rate.set(r.roomTypeId, BigInt(c.rate));
    }
    const [inv, others] = await Promise.all([this.inventory.inventory(e.propertyId, dto.checkIn, dto.checkOut), protectedRooms(this.prisma, e.propertyId, dto.checkIn, dto.checkOut, { eventId })]);
    const need = new Map<string, number>();
    for (const r of rooms) need.set(r.roomTypeId, (need.get(r.roomTypeId) ?? 0) + 1);
    for (const [typeId, k] of need)
      for (const n of nights) {
        const free = inv.find((t) => t.roomTypeId === typeId)?.available[n] ?? 0;
        if (free - (others.get(`${typeId}|${n}`) ?? 0) < k) throw new ConflictException(`Đêm ${n}: phòng trống còn lại đang giữ cho đối tác hoặc đoàn khác`);
      }
    const res = await this.prisma.serializable((tx) =>
      this.reservations.createTx(
        tx,
        { propertyId: e.propertyId, guest: dto.guest, checkIn: dto.checkIn, checkOut: dto.checkOut, rooms: rooms.map((r) => ({ roomId: r.id, ratePerNight: String(rate.get(r.roomTypeId)) })), channel: 'GROUP', adults: dto.adults, children: dto.children, note: dto.note ?? `Đoàn ${e.code}` },
        { actor: u.username, event: { eventId, agentId: e.agentId, billingRoute: e.roomBilling } },
      ),
    );
    const after = await blockCells(this.prisma, e.propertyId, dto.checkIn, dto.checkOut, eventId);
    return { ...res, block: { overNights: [...new Set(after.filter((x) => x.picked > x.rooms).map((x) => x.night))] } };
  }

  // ------------------------------------------------------------ chuyển phát sinh phòng đoàn vào folio tổng

  /**
   * Quy tắc thanh toán của phòng đoàn: GUEST khách tự trả, ROOM tiền phòng vào folio tổng, ALL mọi khoản (kể cả nhà hàng,
   * spa ghi vào phòng) vào folio tổng. Áp dụng cho khoản ghi từ nay; khoản đã ghi giữ nguyên ở folio cũ.
   */
  async setBilling(eventId: string, dto: EventBillingDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const e = await this.load(eventId, tx);
      this.editable(e);
      await tx.event.update({ where: { id: eventId }, data: { roomBilling: dto.roomBilling } });
      const changed = dto.applyToExisting
        ? (await tx.reservation.updateMany({ where: { eventId, status: { in: [ReservationStatus.TENTATIVE, ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN] } }, data: { billingRoute: dto.roomBilling } })).count
        : 0;
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'mice.billing', entity: 'event', entityId: eventId, before: { roomBilling: e.roomBilling }, after: { roomBilling: dto.roomBilling, reservationsChanged: changed } });
      return { roomBilling: dto.roomBilling, reservationsChanged: changed };
    });
  }

  /** Đổi riêng một phòng của đoàn (ví dụ trưởng đoàn, VIP được công ty trả mọi khoản) */
  async setReservationBilling(reservationId: string, dto: ReservationBillingDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.reservation.findUnique({ where: { id: reservationId }, select: { id: true, code: true, propertyId: true, status: true, eventId: true, billingRoute: true } });
      if (!r) throw new NotFoundException('Không có đặt phòng');
      if (!r.eventId) throw new ConflictException('Đặt phòng không thuộc đoàn, sự kiện nào');
      if (r.status === ReservationStatus.CHECKED_OUT || r.status === ReservationStatus.CANCELLED || r.status === ReservationStatus.NO_SHOW) throw new ConflictException('Đặt phòng đã kết thúc');
      const out = await tx.reservation.update({ where: { id: reservationId }, data: { billingRoute: dto.billingRoute }, select: { id: true, code: true, billingRoute: true } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'reservation.billing', entity: 'reservation', entityId: reservationId, before: { billingRoute: r.billingRoute }, after: { billingRoute: dto.billingRoute } });
      return out;
    });
  }

  // ------------------------------------------------------------ ghi folio, BEO

  /** Thu ngân ghi ngay doanh thu các buổi đã diễn ra (ngày ≤ ngày kinh doanh) vào folio tổng, không chờ Night Audit. */
  async post(eventId: string, u: AuthUser) {
    const e = await this.load(eventId);
    if (e.status !== EventStatus.DEFINITE) throw new ConflictException('Chỉ ghi doanh thu cho sự kiện đã chốt');
    return this.prisma.$transaction(async (tx) => {
      const prop = await lockPropertyShared(tx, e.propertyId);
      const f = await tx.folio.findUniqueOrThrow({ where: { id: e.folioId as string } });
      if (f.status === FolioStatus.CLOSED) throw new ConflictException('Folio tổng đã đóng');
      const r = await postEventChargesTx(tx, this.folio, prop, u.username, eventId);
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'mice.post', entity: 'event', entityId: eventId, after: { lines: r.lines, gross: String(r.gross) } });
      return { lines: r.lines, gross: String(r.gross) };
    });
  }

  /** Ảnh chụp BEO: thông tin dùng cho bếp, F&B, buồng phòng, kỹ thuật. Dùng để phát hành và so thay đổi. */
  private async snapshot(eventId: string) {
    const e = await this.prisma.event.findUniqueOrThrow({
      where: { id: eventId },
      include: {
        agent: { select: { code: true, name: true } },
        sessions: { where: { cancelled: false }, include: { space: { select: { code: true, name: true } }, items: { orderBy: [{ category: 'asc' }, { description: 'asc' }] } }, orderBy: { startsAt: 'asc' } },
        blocks: { include: { roomType: { select: { code: true, name: true } } }, orderBy: [{ night: 'asc' }] },
      },
    });
    return {
      code: e.code,
      name: e.name,
      kind: e.kind,
      status: e.status,
      agent: e.agent?.name ?? null,
      contact: { name: e.contactName, phone: e.contactPhone, email: e.contactEmail },
      pax: e.pax,
      startDate: fromDbDate(e.startDate),
      endDate: fromDbDate(e.endDate),
      note: e.note,
      sessions: e.sessions.map((s) => ({
        title: s.title,
        date: fromDbDate(s.date),
        start: localTime(s.startsAt),
        end: localTime(s.endsAt),
        space: s.space.name,
        setup: s.setup,
        setupMinutes: s.setupMinutes,
        teardownMinutes: s.teardownMinutes,
        pax: s.pax,
        note: s.note,
        items: s.items.map((i) => ({ category: i.category, description: i.description, quantity: i.quantity, unitPrice: String(i.unitPrice), amount: String(i.unitPrice * BigInt(i.quantity)), note: i.note })),
      })),
      rooms: e.blocks.map((b) => ({ night: fromDbDate(b.night), roomType: b.roomType.name, rooms: b.rooms, rate: String(b.rate) })),
    };
  }

  async issueBeo(eventId: string, u: AuthUser) {
    const e = await this.load(eventId);
    if (!HOLDING.includes(e.status)) throw new ConflictException('Chỉ phát hành BEO cho sự kiện đang giữ chỗ hoặc đã chốt');
    const snap = await this.snapshot(eventId);
    if (!snap.sessions.length) throw new ConflictException('Sự kiện chưa có buổi nào');
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.event.update({ where: { id: eventId }, data: { beoVersion: { increment: 1 } } });
      const v = await tx.beoVersion.create({ data: { eventId, version: cur.beoVersion, snapshot: snap as unknown as Prisma.InputJsonValue, issuedBy: u.username } });
      const tasks = await this.dispatchTasksTx(tx, eventId, v.version);
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'mice.beo.issue', entity: 'event', entityId: eventId, after: { version: v.version, tasks } });
      return v;
    });
  }

  /**
   * Phase 50: tách BEO thành việc cho từng bộ phận. Mỗi buổi: dựng (trước giờ bắt đầu − phút dựng), một việc cho mỗi bộ phận
   * có dòng BEO (bếp / F&B, kỹ thuật, trang trí), dọn (sau giờ kết thúc). Phát hành lại: việc chưa xong của bản cũ được thay,
   * việc đã xong giữ nguyên để đối chiếu.
   */
  private async dispatchTasksTx(tx: Tx, eventId: string, version: number) {
    const sessions = await tx.eventSession.findMany({ where: { eventId, cancelled: false }, include: { space: { select: { name: true } }, items: true }, orderBy: { startsAt: 'asc' } });
    await tx.eventTask.deleteMany({ where: { eventId, status: BeoTaskStatus.OPEN } });
    const rows: Prisma.EventTaskCreateManyInput[] = [];
    for (const s of sessions) {
      const when = `${fmtDate(fromDbDate(s.date))} ${localTime(s.startsAt)}–${localTime(s.endsAt)}`; // người đọc là bếp, kỹ thuật: ngày viết dd/mm/yyyy
      const setupAt = new Date(s.startsAt.getTime() - s.setupMinutes * 60_000);
      rows.push({ eventId, sessionId: s.id, department: BeoTaskDept.SETUP, title: `Dựng ${SETUP_LABEL[s.setup]} ${s.pax} khách – ${s.space.name}`, detail: `${s.title}, ${when}${s.setupMinutes ? `; bắt đầu dựng trước ${s.setupMinutes} phút` : ''}`, dueAt: setupAt, beoVersion: version });
      const byDept = new Map<BeoTaskDept, string[]>();
      for (const i of s.items) {
        const d = TASK_DEPT[i.category];
        if (d === BeoTaskDept.SETUP && i.category === BeoCategory.ROOM_RENTAL) continue; // tiền thuê phòng không phải việc
        byDept.set(d, [...(byDept.get(d) ?? []), `${i.quantity} × ${i.description}${i.note ? ` (${i.note})` : ''}`]);
      }
      for (const [d, lines] of byDept) rows.push({ eventId, sessionId: s.id, department: d, title: `${TASK_DEPT_LABEL[d]}: ${s.title}`, detail: `${when} – ${s.space.name}\n${lines.join('\n')}`, dueAt: d === BeoTaskDept.FNB ? s.startsAt : setupAt, beoVersion: version });
      rows.push({ eventId, sessionId: s.id, department: BeoTaskDept.SETUP, title: `Dọn ${s.space.name} sau ${s.title}`, detail: s.teardownMinutes ? `Trong ${s.teardownMinutes} phút sau ${localTime(s.endsAt)}` : `Sau ${localTime(s.endsAt)}`, dueAt: s.endsAt, beoVersion: version });
    }
    if (rows.length) await tx.eventTask.createMany({ data: rows });
    return rows.length;
  }

  /** Bảng việc BEO theo bộ phận trong khoảng ngày (màn hình điều phối của bếp, kỹ thuật, buồng phòng). */
  async tasks(propertyId: string, q: TaskQuery) {
    const from = at(q.from, '00:00');
    const to = at(addDays(q.to, 1), '00:00');
    const list = await this.prisma.eventTask.findMany({
      where: { event: { propertyId, status: { in: HOLDING } }, dueAt: { gte: from, lt: to }, department: q.department as BeoTaskDept | undefined, status: q.status === 'ALL' ? undefined : ((q.status as BeoTaskStatus | undefined) ?? BeoTaskStatus.OPEN) },
      include: { event: { select: { id: true, code: true, name: true } }, session: { select: { title: true, space: { select: { name: true } } } } },
      orderBy: [{ dueAt: 'asc' }, { department: 'asc' }],
      take: 500,
    });
    return list.map((t) => ({ ...t, due: `${new Date(t.dueAt.getTime() + 7 * 3600_000).toISOString().slice(0, 10)} ${localTime(t.dueAt)}`, departmentLabel: TASK_DEPT_LABEL[t.department] }));
  }

  async completeTask(id: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const t = await tx.eventTask.findUnique({ where: { id }, include: { event: { select: { propertyId: true, code: true } } } });
      if (!t) throw new NotFoundException('Không có việc');
      const n = await tx.eventTask.updateMany({ where: { id, status: BeoTaskStatus.OPEN }, data: { status: BeoTaskStatus.DONE, doneBy: u.username, doneAt: new Date() } });
      if (n.count !== 1) throw new ConflictException('Việc đã xong hoặc đã được thay bằng BEO mới');
      await this.audit.log(tx, { actor: u.username, propertyId: t.event.propertyId, action: 'mice.task.done', entity: 'event_task', entityId: id, after: { event: t.event.code, title: t.title } });
      return tx.eventTask.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Phase 50: đặt lại các mốc cọc của sự kiện (tổng không vượt dự toán nếu đã có). */
  async setMilestones(eventId: string, dto: MilestonesDto, u: AuthUser) {
    const e = await this.load(eventId);
    this.editable(e);
    const ms = dto.milestones.map((m, i) => ({ seq: i + 1, label: m.label.trim(), dueDate: m.dueDate, amount: BigInt(m.amount) }));
    if (ms.some((m) => m.amount <= 0n)) throw new BadRequestException('Số tiền mốc cọc phải lớn hơn 0');
    for (let i = 1; i < ms.length; i++) if (ms[i].dueDate < ms[i - 1].dueDate) throw new BadRequestException('Các mốc cọc phải theo thứ tự ngày');
    if (ms.length && ms[ms.length - 1].dueDate > fromDbDate(e.endDate)) throw new BadRequestException('Mốc cọc không sau ngày kết thúc sự kiện');
    const total = ms.reduce((a, m) => a + m.amount, 0n);
    await this.prisma.$transaction(async (tx) => {
      await tx.eventDepositMilestone.deleteMany({ where: { eventId } });
      if (ms.length) await tx.eventDepositMilestone.createMany({ data: ms.map((m) => ({ eventId, seq: m.seq, label: m.label, dueDate: toDbDate(m.dueDate), amount: m.amount, createdBy: u.username })) });
      // Tiền cọc yêu cầu = tổng các mốc (giữ một con số cho báo cáo cũ)
      if (ms.length) await tx.event.update({ where: { id: eventId }, data: { depositRequired: total } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'mice.deposit_milestones', entity: 'event', entityId: eventId, after: { milestones: ms.map((m) => ({ ...m, amount: String(m.amount) })) } });
    });
    return this.get(eventId);
  }

  async beo(eventId: string, version?: number) {
    const e = await this.load(eventId);
    if (version) {
      const v = await this.prisma.beoVersion.findUnique({ where: { eventId_version: { eventId, version } } });
      if (!v) throw new NotFoundException('Không có bản BEO này');
      return { version: v.version, issuedAt: v.issuedAt, issuedBy: v.issuedBy, propertyId: e.propertyId, data: v.snapshot };
    }
    return { version: null, issuedAt: null, issuedBy: null, propertyId: e.propertyId, data: await this.snapshot(eventId) };
  }

  async get(id: string) {
    const e = await this.prisma.event.findUnique({
      where: { id },
      include: {
        agent: { select: { id: true, code: true, name: true } },
        sessions: { include: { space: { select: { id: true, code: true, name: true } }, items: { orderBy: [{ category: 'asc' }, { description: 'asc' }] } }, orderBy: { startsAt: 'asc' } },
        beos: { select: { version: true, issuedAt: true, issuedBy: true, snapshot: true }, orderBy: { version: 'desc' } },
        reservations: { select: { id: true, code: true, status: true, checkIn: true, checkOut: true, billingRoute: true, guest: { select: { fullName: true } }, rooms: { select: { room: { select: { number: true } } } } }, orderBy: { checkIn: 'asc' } },
        folio: { select: { id: true, status: true, lines: { select: { gross: true } }, payments: { select: { amount: true } } } },
        depositMilestones: { orderBy: { seq: 'asc' } },
        tasks: { orderBy: [{ dueAt: 'asc' }, { department: 'asc' }] },
      },
    });
    if (!e) throw new NotFoundException('Không có sự kiện');
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: e.propertyId } });
    const live = e.sessions.filter((s) => !s.cancelled);
    const byCat: Record<string, bigint> = {};
    for (const s of live) for (const i of s.items) byCat[i.category] = (byCat[i.category] ?? 0n) + i.unitPrice * BigInt(i.quantity);
    const beoTotal = Object.values(byCat).reduce((a, b) => a + b, 0n);
    const blocks = await this.blocks(id);
    const roomTotal = blocks.reduce((a, b) => a + BigInt(b.rate) * BigInt(b.rooms), 0n);
    const last = e.beos[0];
    const changedSinceIssue = last ? canonical(last.snapshot) !== canonical(await this.snapshot(id)) : null;
    const charged = e.folio?.lines.reduce((a, l) => a + l.gross, 0n) ?? 0n;
    const paid = e.folio?.payments.reduce((a, p) => a + p.amount, 0n) ?? 0n;
    const { beos, folio, depositMilestones, tasks, ...rest } = e;
    return {
      ...rest,
      businessDate: fromDbDate(prop.businessDate),
      sessions: e.sessions.map((s) => ({ ...s, start: localTime(s.startsAt), end: localTime(s.endsAt), items: s.items.map((i) => ({ ...i, department: BEO_DEPARTMENT[i.category], amount: String(i.unitPrice * BigInt(i.quantity)) })) })),
      blocks,
      beos: beos.map(({ snapshot: _s, ...b }) => b),
      changedSinceIssue,
      folio: folio ? { id: folio.id, status: folio.status, charged: String(charged), paid: String(paid), balance: String(charged - paid) } : null,
      estimate: { byCategory: Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, String(v)])), beo: String(beoTotal), rooms: String(roomTotal), total: String(beoTotal + roomTotal) },
      depositPaid: String(paid),
      depositMilestones: milestoneStatus(depositMilestones.map((m) => ({ seq: m.seq, label: m.label, dueDate: fromDbDate(m.dueDate), amount: m.amount })), paid, fromDbDate(prop.businessDate)),
      tasks: tasks.map((t) => ({ ...t, departmentLabel: TASK_DEPT_LABEL[t.department], due: `${new Date(t.dueAt.getTime() + 7 * 3600_000).toISOString().slice(0, 10)} ${localTime(t.dueAt)}` })),
      optionExpired: e.status === EventStatus.TENTATIVE && !!e.optionDate && e.optionDate < prop.businessDate,
      nextStatuses: NEXT[e.status],
    };
  }

  /** Lịch không gian (function diary): mọi buổi chưa huỷ trong khoảng ngày, kể cả sự kiện mới hỏi (không giữ chỗ). */
  async diary(propertyId: string, from: string, to: string) {
    if (from > to) throw new BadRequestException('Khoảng ngày không hợp lệ');
    if (nightsBetween(from, addDays(to, 1)).length > 62) throw new BadRequestException('Tối đa 62 ngày');
    const [spaces, sessions] = await Promise.all([
      this.prisma.functionSpace.findMany({ where: { propertyId, isActive: true }, orderBy: { code: 'asc' } }),
      this.prisma.eventSession.findMany({
        where: { cancelled: false, date: { gte: toDbDate(from), lte: toDbDate(to) }, event: { propertyId, status: { in: [EventStatus.INQUIRY, EventStatus.TENTATIVE, EventStatus.DEFINITE, EventStatus.COMPLETED] } } },
        include: { event: { select: { id: true, code: true, name: true, status: true } } },
        orderBy: { startsAt: 'asc' },
      }),
    ]);
    return {
      from,
      to,
      spaces,
      sessions: sessions.map((s) => ({ id: s.id, spaceId: s.spaceId, title: s.title, date: fromDbDate(s.date), start: localTime(s.startsAt), end: localTime(s.endsAt), setup: s.setup, pax: s.pax, holdsSpace: s.holdsSpace, event: s.event })),
    };
  }
}
