import { runsBackground } from '../common/runtime-role';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { routeFolioTx } from '../folio/routing';
import { assertRoomChargeLimitTx } from '../folio/room-charge';
import { maskGuestName } from '../fnb/fnb.service';
import { FolioStatus, Prisma, PropertyKind, Role, ReservationStatus, SpaAppointment, SpaAppointmentStatus as S, SpaSettlement } from '@lc/db';
import { AuthUser, can, hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { FolioService } from '../folio/folio.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { BookSpaDto, CompleteSpaDto, CreateResourceDto, CreateSpaServiceDto, CreateTherapistDto, UpdateSpaServiceDto, UpdateTherapistDto } from './dto';
import { accrueCommissionTx } from './commission';
import { findGuestMatchTx } from '../guests/identity';

/** Giờ mở cửa mặc định (giờ Việt Nam, UTC+7, không đổi giờ mùa hè). Dịch vụ phải kết thúc trước giờ đóng cửa. */
export const SPA_OPEN = '09:00';
export const SPA_CLOSE = '22:00';
const SLOT_MIN = 15;
const TZ = '+07:00';
const MIN = 60_000;
/** Lễ tân spa được giảm tối đa 20%; cao hơn (tới 50%) cần quản lý */
export const SPA_STAFF_MAX_DISCOUNT_PCT = 20;
const HOLDING: S[] = [S.BOOKED, S.CHECKED_IN, S.IN_PROGRESS, S.COMPLETED];

/** Chuyển trạng thái hợp lệ (hoàn tất đi qua complete() vì phải ghi tiền) */
const NEXT: Record<S, S[]> = {
  BOOKED: [S.CHECKED_IN, S.CANCELLED, S.NO_SHOW],
  CHECKED_IN: [S.IN_PROGRESS, S.CANCELLED],
  IN_PROGRESS: [],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

const dayStart = (date: string) => new Date(`${date}T00:00:00${TZ}`);
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00${TZ}`);
const localDate = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const localTime = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(11, 16);
const overlaps = (a0: Date, a1: Date, b0: Date, b1: Date) => a0 < b1 && b0 < a1;

/** Lỗi vi phạm exclusion constraint chống trùng lịch: trả về trùng kỹ thuật viên hay trùng phòng */
function overlapKind(e: unknown): 'therapist' | 'resource' | null {
  const m = e instanceof Error ? e.message : String(e);
  if (m.includes('spa_appt_no_overlap_resource')) return 'resource';
  if (m.includes('spa_appt_no_overlap_therapist')) return 'therapist';
  if (m.includes('23P01') || m.includes('exclusion constraint')) return 'therapist';
  return null;
}

@Injectable()
export class SpaService {
  private commissionTimer?: NodeJS.Timeout;
  onModuleInit() {
    if (!runsBackground()) return; // Phase 52: bản sao chỉ phục vụ HTTP không chạy tác vụ nền
    const every = +(process.env.SPA_COMMISSION_INTERVAL_MS ?? 600_000);
    if (every > 0) {
      this.commissionTimer = setInterval(() => void this.accruePendingCommissions().catch(() => undefined), every);
      this.commissionTimer.unref();
    }
  }
  onModuleDestroy() {
    if (this.commissionTimer) clearInterval(this.commissionTimer);
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly folio: FolioService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ danh mục

  async catalog(propertyId: string) {
    await this.spaProperty(propertyId);
    const [services, therapists, resources] = await Promise.all([
      this.prisma.spaService.findMany({ where: { propertyId }, orderBy: [{ category: 'asc' }, { durationMin: 'asc' }] }),
      this.prisma.spaTherapist.findMany({ where: { propertyId }, orderBy: { name: 'asc' } }),
      this.prisma.spaResource.findMany({ where: { propertyId }, orderBy: { name: 'asc' } }),
    ]);
    // tỷ lệ hoa hồng là thông tin lương: không trả cho màn hình đặt lịch
    return { services, therapists: therapists.map(({ commissionBp: _c, ...t }) => t), resources, open: SPA_OPEN, close: SPA_CLOSE };
  }

  async createService(propertyId: string, dto: CreateSpaServiceDto, u: AuthUser) {
    await this.spaProperty(propertyId);
    return this.prisma.$transaction(async (tx) => {
      const exists = await tx.spaService.findUnique({ where: { propertyId_code: { propertyId, code: dto.code } } });
      if (exists) throw new ConflictException(`Mã dịch vụ ${dto.code} đã có`);
      const s = await tx.spaService.create({ data: { propertyId, code: dto.code, name: dto.name, category: dto.category ?? 'MASSAGE', resourceKind: dto.resourceKind ?? 'ROOM', durationMin: dto.durationMin, bufferMin: dto.bufferMin ?? 15, price: BigInt(dto.price) } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'spa.service.create', entity: 'spa_service', entityId: s.id, after: s });
      return s;
    });
  }

  async updateService(id: string, dto: UpdateSpaServiceDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.spaService.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Không có dịch vụ');
      const s = await tx.spaService.update({ where: { id }, data: { ...dto, price: dto.price === undefined ? undefined : BigInt(dto.price) } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId, action: 'spa.service.update', entity: 'spa_service', entityId: id, before, after: s });
      return s;
    });
  }

  async createTherapist(propertyId: string, dto: CreateTherapistDto) {
    await this.spaProperty(propertyId);
    return this.prisma.spaTherapist.create({ data: { propertyId, ...dto } });
  }

  /** Danh sách kỹ thuật viên kèm tỷ lệ hoa hồng (quản lý) */
  therapistsWithCommission(propertyId: string) {
    return this.prisma.spaTherapist.findMany({ where: { propertyId }, orderBy: [{ isActive: 'desc' }, { name: 'asc' }] });
  }

  async updateTherapist(id: string, dto: UpdateTherapistDto, u: AuthUser) {
    const before = await this.prisma.spaTherapist.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có kỹ thuật viên');
    if (!hasPerm(u, 'SPA.CONFIG', before.propertyId)) throw new ForbiddenException('Cần quyền SPA.CONFIG tại cơ sở này');
    return this.prisma.$transaction(async (tx) => {
      const t = await tx.spaTherapist.update({ where: { id }, data: dto });
      await this.audit.log(tx, { actor: u.username, propertyId: t.propertyId, action: 'spa.therapist.update', entity: 'spa_therapist', entityId: id, before, after: t, sensitive: dto.commissionBp !== undefined && dto.commissionBp !== before.commissionBp });
      return t;
    });
  }

  /** Phase 46: ghi nhận hoa hồng cho lịch đã hoàn tất mà nay đã thu đủ (chạy định kỳ và trước khi xem báo cáo) */
  async accruePendingCommissions(propertyId?: string) {
    const pending = await this.prisma.spaAppointment.findMany({ where: { status: S.COMPLETED, commissionAccruedAt: null, folioLineId: { not: null }, ...(propertyId ? { propertyId } : {}) }, select: { id: true }, take: 500 });
    let accrued = 0;
    for (const p of pending) if ((await this.prisma.$transaction((tx) => accrueCommissionTx(tx, p.id))) !== null) accrued++;
    return { accrued, checked: pending.length };
  }

  async createResource(propertyId: string, dto: CreateResourceDto) {
    await this.spaProperty(propertyId);
    if (await this.prisma.spaResource.findUnique({ where: { propertyId_name: { propertyId, name: dto.name } } })) throw new ConflictException('Tên phòng trị liệu đã có');
    return this.prisma.spaResource.create({ data: { propertyId, name: dto.name, kind: dto.kind ?? 'ROOM' } });
  }

  // ------------------------------------------------------------ lịch trong ngày, giờ trống

  async day(propertyId: string, date: string) {
    await this.spaProperty(propertyId);
    const from = dayStart(date);
    const to = new Date(from.getTime() + 24 * 3600_000);
    const [cat, appts] = await Promise.all([
      this.catalog(propertyId),
      this.prisma.spaAppointment.findMany({
        where: { propertyId, startsAt: { gte: from, lt: to } },
        include: { service: { select: { name: true, durationMin: true } }, therapist: { select: { name: true } }, resource: { select: { name: true } }, reservation: { select: { code: true, propertyId: true, rooms: { select: { room: { select: { number: true } } } } } } },
        orderBy: { startsAt: 'asc' },
      }),
    ]);
    const folioIds = appts.map((a) => a.folioId).filter((x): x is string => !!x);
    const folios = new Map((await this.prisma.folio.findMany({ where: { id: { in: folioIds } }, select: { id: true, status: true } })).map((f) => [f.id, f.status]));
    const appointments = appts.map((a) => ({
      ...a,
      folioStatus: a.folioId ? (folios.get(a.folioId) ?? null) : null,
      start: localTime(a.startsAt),
      end: localTime(a.endsAt),
      inHouse: a.reservation ? { code: a.reservation.code, propertyId: a.reservation.propertyId, rooms: a.reservation.rooms.map((r) => r.room.number) } : null,
      reservation: undefined,
    }));
    const live = appts.filter((a) => a.status !== S.CANCELLED && a.status !== S.NO_SHOW);
    return {
      date,
      ...cat,
      appointments,
      summary: {
        booked: live.length,
        completed: appts.filter((a) => a.status === S.COMPLETED).length,
        revenue: appts.filter((a) => a.status === S.COMPLETED).reduce((s, a) => s + a.price, 0n),
        cancelled: appts.length - live.length,
      },
    };
  }

  /** Giờ còn trống cho một dịch vụ trong ngày: mỗi khung 15 phút kèm danh sách kỹ thuật viên rảnh. */
  async availability(propertyId: string, serviceId: string, date: string, gender?: 'F' | 'M') {
    const service = await this.prisma.spaService.findFirst({ where: { id: serviceId, propertyId, isActive: true } });
    if (!service) throw new NotFoundException('Không có dịch vụ');
    const { therapists, resources, busy } = await this.load(propertyId, date, gender, service.resourceKind);
    const slots: { time: string; therapistIds: string[]; resources: number }[] = [];
    const close = at(date, SPA_CLOSE);
    const now = Date.now();
    for (let s = at(date, SPA_OPEN); s.getTime() + service.durationMin * MIN <= close.getTime(); s = new Date(s.getTime() + SLOT_MIN * MIN)) {
      if (s.getTime() < now) continue;
      const e = new Date(s.getTime() + (service.durationMin + service.bufferMin) * MIN);
      const freeT = therapists.filter((t) => !busy.some((b) => b.therapistId === t.id && overlaps(s, e, b.startsAt, b.blockedUntil)));
      const freeR = resources.filter((r) => !busy.some((b) => b.resourceId === r.id && overlaps(s, e, b.startsAt, b.blockedUntil)));
      if (freeT.length && freeR.length) slots.push({ time: localTime(s), therapistIds: freeT.map((t) => t.id), resources: freeR.length });
    }
    return { date, service: { id: service.id, name: service.name, durationMin: service.durationMin }, slots };
  }

  private async load(propertyId: string, date: string, gender: 'F' | 'M' | undefined, resourceKind: string) {
    const from = dayStart(date);
    const [therapists, resources, busy] = await Promise.all([
      this.prisma.spaTherapist.findMany({ where: { propertyId, isActive: true, ...(gender ? { gender } : {}) }, orderBy: { name: 'asc' } }),
      this.prisma.spaResource.findMany({ where: { propertyId, isActive: true, kind: resourceKind }, orderBy: { name: 'asc' } }),
      this.prisma.spaAppointment.findMany({
        where: { propertyId, status: { in: HOLDING }, startsAt: { lt: new Date(from.getTime() + 26 * 3600_000) }, blockedUntil: { gt: new Date(from.getTime() - 2 * 3600_000) } },
        select: { therapistId: true, resourceId: true, startsAt: true, blockedUntil: true },
      }),
    ]);
    return { therapists, resources, busy };
  }

  // ------------------------------------------------------------ đặt lịch

  async book(propertyId: string, dto: BookSpaDto, u: AuthUser) {
    await this.spaProperty(propertyId);
    const service = await this.prisma.spaService.findFirst({ where: { id: dto.serviceId, propertyId, isActive: true } });
    if (!service) throw new NotFoundException('Không có dịch vụ');
    const startsAt = new Date(dto.startsAt);
    const date = localDate(startsAt);
    const endsAt = new Date(startsAt.getTime() + service.durationMin * MIN);
    const blockedUntil = new Date(endsAt.getTime() + service.bufferMin * MIN);
    if (startsAt < at(date, SPA_OPEN) || endsAt > at(date, SPA_CLOSE)) throw new BadRequestException(`Spa nhận khách từ ${SPA_OPEN}, dịch vụ phải xong trước ${SPA_CLOSE}`);
    if (startsAt.getTime() < Date.now() - 10 * MIN) throw new BadRequestException('Không đặt lịch vào giờ đã qua');

    const pct = dto.discountPct ?? 0;
    if (pct > SPA_STAFF_MAX_DISCOUNT_PCT && !can(u, [Role.MANAGER], propertyId)) throw new ForbiddenException(`Giảm trên ${SPA_STAFF_MAX_DISCOUNT_PCT}% cần quản lý duyệt`);
    const discountBp = pct * 100;
    const price = (service.price * BigInt(10000 - discountBp)) / 10000n;

    let guestName = dto.guestName;
    let guestId: string | null = null;
    if (dto.reservationId) {
      const r = await this.prisma.reservation.findUnique({ where: { id: dto.reservationId }, include: { guest: true, property: true } });
      if (!r || r.property.kind === PropertyKind.SPA) throw new NotFoundException('Không có đặt phòng');
      if (r.status !== ReservationStatus.CHECKED_IN && r.status !== ReservationStatus.CONFIRMED) throw new ConflictException('Đặt phòng không còn hiệu lực');
      guestName ??= r.guest.fullName;
      guestId = r.guest.mergedIntoId ?? r.guestId;
    }
    if (!guestName) throw new BadRequestException('Cần tên khách hoặc đặt phòng');
    // Phase 112: khách vãng lai có số điện thoại khớp chắc chắn (kèm họ tên) với hồ sơ cũ thì gắn lịch vào hồ sơ đó, để giá trị trọn đời tính cả spa
    if (!guestId && dto.guestPhone) {
      const m = await findGuestMatchTx(this.prisma, { fullName: guestName, phone: dto.guestPhone });
      if (m?.auto) guestId = m.guest.id;
    }

    const { therapists, resources, busy } = await this.load(propertyId, date, dto.therapistId ? undefined : dto.therapistGender, service.resourceKind);
    const free = <T extends { id: string }>(list: T[], key: 'therapistId' | 'resourceId', want?: string) =>
      list.filter((x) => (!want || x.id === want) && !busy.some((b) => b[key] === x.id && overlaps(startsAt, blockedUntil, b.startsAt, b.blockedUntil)));
    if (dto.therapistId && !therapists.some((t) => t.id === dto.therapistId)) throw new NotFoundException('Không có kỹ thuật viên');
    if (dto.resourceId && !resources.some((r) => r.id === dto.resourceId)) throw new BadRequestException('Phòng trị liệu không phù hợp với dịch vụ này');
    // Tự xếp: ưu tiên kỹ thuật viên ít lịch nhất trong ngày để chia đều việc
    const load = (id: string) => busy.filter((b) => b.therapistId === id).length;
    const tList = free(therapists, 'therapistId', dto.therapistId).sort((a, b) => load(a.id) - load(b.id));
    const rList = free(resources, 'resourceId', dto.resourceId);
    if (!tList.length) throw new ConflictException(dto.therapistId ? 'Kỹ thuật viên đã kín lịch giờ này' : 'Không còn kỹ thuật viên rảnh giờ này');
    if (!rList.length) throw new ConflictException('Không còn phòng trị liệu trống giờ này');

    // Ràng buộc exclusion trong CSDL là chốt chặn cuối: hai người đặt cùng lúc thì một người nhận lỗi trùng và thử cặp kế tiếp.
    // Gặp trùng kỹ thuật viên thì chuyển người kế tiếp; trùng phòng thì bỏ phòng đó và thử phòng khác.
    const takenRes = new Set<string>();
    let tries = 0;
    for (const t of tList) {
      for (const r of rList) {
        if (takenRes.has(r.id)) continue;
        if (++tries > 40) break;
        try {
          return await this.prisma.$transaction(async (tx) => {
            // Xếp hàng các lượt đặt của cùng một spa: hai ràng buộc exclusion kiểm tra song song dễ gây deadlock
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'spa:' + propertyId}))`;
            const a = await tx.spaAppointment.create({
              data: { propertyId, serviceId: service.id, therapistId: t.id, resourceId: r.id, startsAt, endsAt, blockedUntil, guestName: guestName!, guestPhone: dto.guestPhone, guestId, reservationId: dto.reservationId, listPrice: service.price, discountBp, discountNote: pct ? dto.discountNote : null, price, note: dto.note, createdBy: u.username },
            });
            await this.audit.log(tx, { actor: u.username, propertyId, action: 'spa.book', entity: 'spa_appointment', entityId: a.id, after: a });
            return { ...a, therapistName: t.name, resourceName: r.name, serviceName: service.name, start: localTime(startsAt), end: localTime(endsAt) };
          });
        } catch (e) {
          const which = overlapKind(e);
          if (!which) throw e;
          if (which === 'resource') {
            takenRes.add(r.id);
            continue;
          }
          break; // kỹ thuật viên này vừa bị đặt: sang người kế tiếp
        }
      }
    }
    throw new ConflictException('Giờ này vừa có người đặt, vui lòng chọn giờ khác');
  }

  // ------------------------------------------------------------ trạng thái, hoàn tất và ghi tiền

  async setStatus(id: string, to: S, u: AuthUser, reason?: string) {
    if (to === S.CANCELLED && !reason?.trim()) throw new BadRequestException('Cần lý do huỷ');
    return this.prisma.$transaction(async (tx) => {
      const a = await this.lockAppt(tx, id);
      if (!NEXT[a.status].includes(to)) throw new ConflictException(`Không chuyển được từ ${a.status} sang ${to}`);
      if (to === S.NO_SHOW && a.startsAt.getTime() > Date.now()) throw new ConflictException('Chưa tới giờ hẹn, chưa thể đánh dấu không đến');
      const b = await tx.spaAppointment.update({ where: { id }, data: { status: to } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'spa.status', entity: 'spa_appointment', entityId: id, before: { status: a.status }, after: { status: to, reason } });
      return b;
    });
  }

  /**
   * Hoàn tất dịch vụ và ghi tiền đúng một lần:
   * - ROOM: ghi vào folio đang mở của khách đang lưu trú (cơ sở nào trong chuỗi cũng được), bộ phận SPA, ngày kinh doanh của cơ sở đó.
   * - SPA: mở folio vãng lai tại spa, khách thanh toán ngay (tiền mặt, thẻ, VietQR) qua API folio.
   */
  async complete(id: string, dto: CompleteSpaDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const a = await this.lockAppt(tx, id);
      if (a.status !== S.CHECKED_IN && a.status !== S.IN_PROGRESS) throw new ConflictException('Chỉ hoàn tất lịch đã đón khách');
      if (a.folioLineId) throw new ConflictException('Lịch này đã ghi tiền');
      const service = await tx.spaService.findUniqueOrThrow({ where: { id: a.serviceId } });
      const therapist = await tx.spaTherapist.findUniqueOrThrow({ where: { id: a.therapistId } });
      const description = `Spa: ${service.name} (${therapist.name})${a.discountBp ? ` · giảm ${a.discountBp / 100}% ${a.discountNote ?? ''}`.trimEnd() : ''}`;
      let folioId: string;
      let property;
      let routedPrefix = '';
      if (dto.settlement === SpaSettlement.ROOM) {
        const reservationId = dto.reservationId ?? a.reservationId;
        if (!reservationId) throw new BadRequestException('Cần chọn đặt phòng để ghi vào phòng');
        const r = await tx.reservation.findUnique({ where: { id: reservationId }, include: { folios: { where: { status: FolioStatus.OPEN }, orderBy: { createdAt: 'asc' } } } });
        if (!r) throw new NotFoundException('Không có đặt phòng');
        if (r.status !== ReservationStatus.CHECKED_IN) throw new ConflictException('Khách chưa nhận phòng hoặc đã trả phòng, không ghi vào phòng được');
        if (r.noPost) throw new ConflictException('Đặt phòng này không cho ghi nợ vào phòng (No-Post): thu tiền ngay');
        await assertRoomChargeLimitTx(tx, r, a.price);
        if (!r.folios.length) throw new ConflictException('Đặt phòng không có folio đang mở');
        property = await lockPropertyShared(tx, r.propertyId);
        // Đoàn chọn "mọi khoản vào folio tổng": ghi thẳng vào folio tổng của sự kiện
        const to = await routeFolioTx(tx, r.id, 'SPA', r.folios[0].id);
        folioId = to.folioId;
        routedPrefix = to.prefix;
      } else {
        property = await lockPropertyShared(tx, a.propertyId);
        folioId = (await tx.folio.create({ data: { propertyId: a.propertyId, label: `Spa: ${a.guestName}` } })).id;
      }
      const line = await this.folio.chargeTx(tx, { folioId, property, department: 'SPA', gross: a.price, description: routedPrefix + description, sourceKey: `SPA:${a.id}`, actor: u.username });
      const done = await tx.spaAppointment.update({ where: { id }, data: { status: S.COMPLETED, settlement: dto.settlement, folioId, folioLineId: line.id, reservationId: dto.settlement === SpaSettlement.ROOM ? (dto.reservationId ?? a.reservationId) : a.reservationId } });
      // Phase 46: ghi phòng khách đang ở thì hoa hồng ghi nhận ngay; thu tại spa thì chờ folio thu đủ
      const commission = await accrueCommissionTx(tx, id);
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'spa.complete', entity: 'spa_appointment', entityId: id, before: { status: a.status }, after: { status: S.COMPLETED, settlement: dto.settlement, folioId, folioLineId: line.id, chargedProperty: property.id, commission: commission?.toString() ?? null } });
      return { appointment: done, folioId, line };
    });
  }

  /** Khách đang lưu trú ở mọi cơ sở (trừ spa), tìm theo số phòng hoặc tên. Chỉ trả tên và số phòng (tối thiểu dữ liệu cá nhân). */
  async inHouse(propertyId: string, q?: string) {
    const here = await this.spaProperty(propertyId);
    const term = q?.trim();
    const rs = await this.prisma.reservation.findMany({
      where: {
        status: ReservationStatus.CHECKED_IN,
        // Spa độc lập (LE_HARMONY) phục vụ khách cả chuỗi; spa trong khu nghỉ dưỡng chỉ thấy khách của chính cơ sở đó
        ...(here.kind === PropertyKind.SPA ? { property: { kind: { not: PropertyKind.SPA } } } : { propertyId }),
        ...(term ? { OR: [{ guest: { fullName: { contains: term, mode: Prisma.QueryMode.insensitive } } }, { rooms: { some: { room: { number: { equals: term, mode: Prisma.QueryMode.insensitive } } } } }, { code: { equals: term.toUpperCase() } }] } : {}),
      },
      include: { guest: { select: { fullName: true } }, property: { select: { name: true } }, rooms: { select: { room: { select: { number: true } } } } },
      orderBy: [{ propertyId: 'asc' }, { checkIn: 'asc' }],
      take: 100,
    });
    return rs.map((r) => ({ reservationId: r.id, code: r.code, propertyId: r.propertyId, propertyName: r.property.name, rooms: r.rooms.map((x) => x.room.number), guestName: maskGuestName(r.guest.fullName), noPost: r.noPost, checkOut: r.checkOut.toISOString().slice(0, 10) }));
  }

  private async lockAppt(tx: Tx, id: string): Promise<SpaAppointment> {
    await tx.$queryRaw`SELECT id FROM spa_appointments WHERE id = ${id}::uuid FOR UPDATE`;
    const a = await tx.spaAppointment.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không có lịch hẹn');
    return a;
  }

  private async spaProperty(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!p) throw new NotFoundException('Không có cơ sở ' + propertyId);
    return p;
  }
}
