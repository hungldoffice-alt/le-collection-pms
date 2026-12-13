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
import { BookSpaDto, CompleteSpaDto, CreateResourceDto, CreateSpaServiceDto, CreateTherapistDto, SpaTipDto, UpdateResourceDto, UpdateSpaServiceDto, UpdateTherapistDto } from './dto';
import { accrueCommissionTx } from './commission';
import { findGuestMatchTx } from '../guests/identity';
import { randomUUID } from 'node:crypto';
import { fmtDate, fromDbDate, spaUtilizationPct, type IsoDate, rotationSpread, SPA_TIP_MAX_VND, SPA_TIP_METHOD_LABEL, spaQualified, spaRoomsFor, spaRotation, type SpaTipMethod } from '@lc/shared';
import { SPA_HOLDING, spaOnDuty, spaSkillMap, spaTurnsOn } from './duty';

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
    const skills = await spaSkillMap(this.prisma, therapists.map((t) => t.id));
    // tỷ lệ hoa hồng là thông tin lương: không trả cho màn hình đặt lịch
    return { services, therapists: therapists.map(({ commissionBp: _c, ...t }) => ({ ...t, serviceIds: [...(skills.get(t.id) ?? [])] })), resources, open: SPA_OPEN, close: SPA_CLOSE };
  }

  async createService(propertyId: string, dto: CreateSpaServiceDto, u: AuthUser) {
    await this.spaProperty(propertyId);
    return this.prisma.$transaction(async (tx) => {
      const exists = await tx.spaService.findUnique({ where: { propertyId_code: { propertyId, code: dto.code } } });
      if (exists) throw new ConflictException(`Mã dịch vụ ${dto.code} đã có`);
      const s = await tx.spaService.create({ data: { propertyId, code: dto.code, name: dto.name, category: dto.category ?? 'MASSAGE', resourceKind: dto.resourceKind ?? 'ROOM', durationMin: dto.durationMin, bufferMin: dto.bufferMin ?? 15, price: BigInt(dto.price), pax: dto.pax ?? 1, vipOnly: dto.vipOnly ?? false } });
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
    return this.prisma.spaResource.create({ data: { propertyId, name: dto.name, kind: dto.kind ?? 'ROOM', capacity: dto.capacity ?? 1, isVip: dto.isVip ?? false } });
  }

  /**
   * Rà giao diện 13/12: số liệu thẻ spa ở trang tổng quan (ngày kinh doanh của cơ sở spa): lịch hẹn, đang làm,
   * % sử dụng phòng trị liệu (phút đã đặt gồm thời gian dọn / số phòng × giờ mở cửa), kỹ thuật viên trong ca.
   */
  async todaySummary(propertyId: string) {
    const p = await this.spaProperty(propertyId);
    const date = fromDbDate(p.businessDate);
    const from = dayStart(date);
    const to = new Date(from.getTime() + 24 * 3600_000);
    const [appts, rooms, therapists] = await Promise.all([
      this.prisma.spaAppointment.findMany({ where: { propertyId, startsAt: { gte: from, lt: to }, status: { in: SPA_HOLDING } }, select: { status: true, startsAt: true, blockedUntil: true } }),
      this.prisma.spaResource.count({ where: { propertyId, isActive: true } }),
      this.prisma.spaTherapist.findMany({ where: { propertyId, isActive: true }, select: { id: true, userId: true } }),
    ]);
    const { onDuty } = await spaOnDuty(this.prisma, date as IsoDate, therapists);
    const booked = appts.reduce((a, x) => a + Math.max(0, (x.blockedUntil.getTime() - x.startsAt.getTime()) / 60_000), 0);
    return {
      propertyId,
      date,
      appointments: appts.length,
      inProgress: appts.filter((a) => a.status === S.IN_PROGRESS || a.status === S.CHECKED_IN).length,
      rooms,
      utilizationPct: spaUtilizationPct(booked, rooms, SPA_OPEN, SPA_CLOSE),
      therapistsOnDuty: onDuty.size,
      therapists: therapists.length,
    };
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

  /**
   * Giờ còn trống cho một dịch vụ trong ngày: mỗi khung 15 phút kèm danh sách kỹ thuật viên trong ca, đủ kỹ năng, rảnh (theo thứ tự xoay tua).
   * Phase 125: liệu trình đôi cần 2 kỹ thuật viên và một phòng đôi trống; dịch vụ VIP chỉ xếp phòng VIP.
   */
  async availability(propertyId: string, serviceId: string, date: string, gender?: 'F' | 'M') {
    const service = await this.prisma.spaService.findFirst({ where: { id: serviceId, propertyId, isActive: true } });
    if (!service) throw new NotFoundException('Không có dịch vụ');
    const { therapists, resources, busy, onDuty } = await this.load(propertyId, date, gender, service);
    const slots: { time: string; therapistIds: string[]; resources: number }[] = [];
    const close = at(date, SPA_CLOSE);
    const now = Date.now();
    for (let s = at(date, SPA_OPEN); s.getTime() + service.durationMin * MIN <= close.getTime(); s = new Date(s.getTime() + SLOT_MIN * MIN)) {
      if (s.getTime() < now) continue;
      const e = new Date(s.getTime() + (service.durationMin + service.bufferMin) * MIN);
      const freeT = therapists.filter((t) => onDuty.has(t.id) && !busy.some((b) => b.therapistId === t.id && overlaps(s, e, b.startsAt, b.blockedUntil)));
      const freeR = resources.filter((r) => !busy.some((b) => b.resourceId === r.id && overlaps(s, e, b.startsAt, b.blockedUntil)));
      if (freeT.length >= service.pax && freeR.length) slots.push({ time: localTime(s), therapistIds: freeT.map((t) => t.id), resources: freeR.length });
    }
    return { date, service: { id: service.id, name: service.name, durationMin: service.durationMin, pax: service.pax, vipOnly: service.vipOnly }, slots };
  }

  /**
   * Nguồn lực cho một dịch vụ trong ngày: kỹ thuật viên đang làm việc, đủ kỹ năng, đúng giới tính khách yêu cầu (xếp theo thứ tự xoay tua);
   * phòng trị liệu đúng loại, đủ giường cho số khách, VIP nếu dịch vụ yêu cầu; lịch đang giữ chỗ; ai trong ca.
   */
  private async load(propertyId: string, date: string, gender: 'F' | 'M' | undefined, service: { id: string; resourceKind: string; pax: number; vipOnly: boolean }) {
    const from = dayStart(date);
    const [all, rooms, busy, turns] = await Promise.all([
      this.prisma.spaTherapist.findMany({ where: { propertyId, isActive: true, ...(gender ? { gender } : {}) }, orderBy: { name: 'asc' } }),
      this.prisma.spaResource.findMany({ where: { propertyId, isActive: true, kind: service.resourceKind }, orderBy: { name: 'asc' } }),
      this.prisma.spaAppointment.findMany({
        where: { propertyId, status: { in: HOLDING }, startsAt: { lt: new Date(from.getTime() + 26 * 3600_000) }, blockedUntil: { gt: new Date(from.getTime() - 2 * 3600_000) } },
        select: { therapistId: true, resourceId: true, startsAt: true, blockedUntil: true },
      }),
      spaTurnsOn(this.prisma, propertyId, date),
    ]);
    const skills = await spaSkillMap(this.prisma, all.map((t) => t.id));
    const qualified = all.filter((t) => spaQualified(skills.get(t.id), service.id));
    const order = new Map(spaRotation(qualified, turns).map((r, i) => [r.therapistId, i]));
    const therapists = [...qualified].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const { onDuty, rosterMissing } = await spaOnDuty(this.prisma, date, all);
    return { therapists, resources: spaRoomsFor(rooms, service.pax, service.vipOnly), busy, skills, all, onDuty, rosterMissing };
  }

  // ------------------------------------------------------------ đặt lịch

  /**
   * Phase 125: kiểm 3 nguồn lực cùng lúc trên [bắt đầu, kết thúc + thời gian dọn): kỹ thuật viên đủ kỹ năng (và đúng giới tính khách yêu cầu),
   * phòng trị liệu đúng loại / đủ giường / VIP, không trùng lịch. Tự xếp theo thứ tự xoay tua của kỹ thuật viên trong ca;
   * khách yêu cầu đích danh thì đánh dấu để không tính tua. Liệu trình đôi: hai lịch cùng pair_id, hai kỹ thuật viên, chung một phòng đôi.
   * Chốt chặn cuối trong CSDL: exclusion constraint chống trùng kỹ thuật viên / phòng, trigger kiểm kỹ năng.
   */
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
    if (service.pax < 2 && (dto.therapistId2 || dto.guestName2)) throw new BadRequestException('Dịch vụ này cho một khách: bỏ kỹ thuật viên / khách thứ hai');
    if (dto.therapistId2 && dto.therapistId2 === dto.therapistId) throw new BadRequestException('Liệu trình đôi cần hai kỹ thuật viên khác nhau');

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

    const explicit = [dto.therapistId, dto.therapistId2].filter((x): x is string => !!x);
    const { therapists, resources, busy, skills, all, onDuty } = await this.load(propertyId, date, explicit.length ? undefined : dto.therapistGender, service);
    for (const id of explicit) {
      const t = all.find((x) => x.id === id);
      if (!t) throw new NotFoundException('Không có kỹ thuật viên');
      if (!spaQualified(skills.get(id), service.id)) throw new ConflictException({ statusCode: 409, code: 'SPA_THERAPIST_UNQUALIFIED', message: `Kỹ thuật viên ${t.name} chưa được giao dịch vụ ${service.name}` });
    }
    if (dto.resourceId && !resources.some((r) => r.id === dto.resourceId)) throw new BadRequestException(service.pax > 1 ? 'Liệu trình đôi cần phòng đôi (từ 2 giường) đúng loại' : service.vipOnly ? 'Dịch vụ này chỉ làm ở phòng VIP' : 'Phòng trị liệu không phù hợp với dịch vụ này');
    const isFree = (key: 'therapistId' | 'resourceId', id: string) => !busy.some((b) => b[key] === id && overlaps(startsAt, blockedUntil, b.startsAt, b.blockedUntil));
    // Tự xếp: kỹ thuật viên trong ca theo thứ tự xoay tua (ít tua thường nhất trước); chọn đích danh thì không xét ca
    const pool = therapists.filter((t) => onDuty.has(t.id) && isFree('therapistId', t.id));
    for (const id of explicit) if (!isFree('therapistId', id)) throw new ConflictException(`Kỹ thuật viên ${all.find((x) => x.id === id)!.name} đã kín lịch giờ này`);
    const picks: string[] = [];
    const want = service.pax;
    for (const slot of [dto.therapistId, dto.therapistId2].slice(0, want)) {
      const id = slot ?? pool.find((t) => !picks.includes(t.id) && !explicit.includes(t.id))?.id;
      if (!id) throw new ConflictException(want > 1 ? 'Không đủ hai kỹ thuật viên trong ca rảnh giờ này' : explicit.length ? 'Kỹ thuật viên đã kín lịch giờ này' : 'Không còn kỹ thuật viên trong ca rảnh giờ này');
      picks.push(id);
    }
    const rList = resources.filter((r) => (!dto.resourceId || r.id === dto.resourceId) && isFree('resourceId', r.id));
    if (!rList.length) throw new ConflictException(service.pax > 1 ? 'Không còn phòng đôi trống giờ này' : service.vipOnly ? 'Không còn phòng VIP trống giờ này' : 'Không còn phòng trị liệu trống giờ này');
    const requested = [!!dto.therapistId && !!dto.requested, !!dto.therapistId2 && !!dto.requested2];
    const names = [guestName, dto.guestName2?.trim() || `${guestName} (khách 2)`];

    // Ràng buộc exclusion trong CSDL là chốt chặn cuối: hai người đặt cùng lúc thì một người nhận lỗi trùng.
    // Một khách: trùng phòng thì thử phòng kế tiếp, trùng kỹ thuật viên tự xếp thì thử người kế tiếp theo tua.
    const tryOrder = want === 1 && !dto.therapistId ? pool.map((t) => t.id) : [picks];
    let tries = 0;
    for (const cand of tryOrder) {
      const tIds = Array.isArray(cand) ? cand : [cand];
      for (const r of rList) {
        if (++tries > 40) break;
        try {
          return await this.prisma.$transaction(async (tx) => {
            // Xếp hàng các lượt đặt của cùng một spa: hai ràng buộc exclusion kiểm tra song song dễ gây deadlock
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'spa:' + propertyId}))`;
            const pairId = tIds.length > 1 ? randomUUID() : null;
            const made: SpaAppointment[] = [];
            for (let i = 0; i < tIds.length; i++) {
              const a = await tx.spaAppointment.create({
                data: { propertyId, serviceId: service.id, therapistId: tIds[i], resourceId: r.id, startsAt, endsAt, blockedUntil, pairId, requested: requested[i], guestName: names[i]!, guestPhone: dto.guestPhone, guestId: i === 0 ? guestId : null, reservationId: dto.reservationId, listPrice: service.price, discountBp, discountNote: pct ? dto.discountNote : null, price, note: dto.note, createdBy: u.username },
              });
              await this.audit.log(tx, { actor: u.username, propertyId, action: 'spa.book', entity: 'spa_appointment', entityId: a.id, after: { ...a, pairId, requested: requested[i] } });
              made.push(a);
            }
            const tName = (id: string) => all.find((x) => x.id === id)?.name ?? '';
            return { ...made[0], therapistName: tIds.map(tName).join(' + '), resourceName: r.name, serviceName: service.name, start: localTime(startsAt), end: localTime(endsAt), pair: made.length > 1 ? made.map((m) => ({ id: m.id, therapistId: m.therapistId, therapistName: tName(m.therapistId), guestName: m.guestName })) : undefined };
          });
        } catch (e) {
          const m = e instanceof Error ? e.message : String(e);
          if (m.includes('SPA_THERAPIST_UNQUALIFIED')) throw new ConflictException({ statusCode: 409, code: 'SPA_THERAPIST_UNQUALIFIED', message: 'Kỹ thuật viên chưa được giao dịch vụ này' });
          const which = overlapKind(e);
          if (!which) throw e;
          if (which === 'resource') continue;
          break; // kỹ thuật viên vừa bị đặt: sang người kế tiếp (một khách tự xếp) hoặc báo trùng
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
        // Phase 131: khách đã có hồ sơ (đặt spa có số điện thoại khớp) thì bill lẻ tích điểm cho khách đó
        folioId = (await tx.folio.create({ data: { propertyId: a.propertyId, label: `Spa: ${a.guestName}`, guestId: a.guestId ?? null } })).id;
      }
      const line = await this.folio.chargeTx(tx, { folioId, property, department: 'SPA', gross: a.price, description: routedPrefix + description, sourceKey: `SPA:${a.id}`, actor: u.username });
      const tip = BigInt(dto.tipAmount ?? '0');
      if (tip > SPA_TIP_MAX_VND) throw new BadRequestException('Tiền tip quá lớn, kiểm tra lại số');
      const done = await tx.spaAppointment.update({ where: { id }, data: { status: S.COMPLETED, settlement: dto.settlement, folioId, folioLineId: line.id, reservationId: dto.settlement === SpaSettlement.ROOM ? (dto.reservationId ?? a.reservationId) : a.reservationId, ...(tip > 0n ? { tipAmount: tip, tipMethod: dto.tipMethod, tipRecordedAt: new Date(), tipRecordedBy: u.username } : {}) } });
      // Phase 46: ghi phòng khách đang ở thì hoa hồng ghi nhận ngay; thu tại spa thì chờ folio thu đủ
      const commission = await accrueCommissionTx(tx, id);
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'spa.complete', entity: 'spa_appointment', entityId: id, before: { status: a.status }, after: { status: S.COMPLETED, settlement: dto.settlement, folioId, folioLineId: line.id, chargedProperty: property.id, commission: commission?.toString() ?? null, tip: tip.toString(), tipMethod: tip > 0n ? dto.tipMethod : null } });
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

  // ------------------------------------------------------------ Phase 125: kỹ năng, phòng, xoay tua, tip, bảng kê

  /** Đặt danh sách dịch vụ kỹ thuật viên được làm (rỗng = làm mọi dịch vụ). Lịch đã đặt không đổi. */
  async setSkills(therapistId: string, serviceIds: string[], u: AuthUser) {
    const t = await this.prisma.spaTherapist.findUnique({ where: { id: therapistId } });
    if (!t) throw new NotFoundException('Không có kỹ thuật viên');
    if (!hasPerm(u, 'SPA.CONFIG', t.propertyId)) throw new ForbiddenException('Cần quyền SPA.CONFIG tại cơ sở này');
    const ids = [...new Set(serviceIds)];
    const found = await this.prisma.spaService.count({ where: { id: { in: ids }, propertyId: t.propertyId } });
    if (found !== ids.length) throw new BadRequestException('Có dịch vụ không thuộc spa này');
    return this.prisma.$transaction(async (tx) => {
      const before = (await tx.spaTherapistSkill.findMany({ where: { therapistId }, select: { serviceId: true } })).map((x) => x.serviceId).sort();
      await tx.spaTherapistSkill.deleteMany({ where: { therapistId } });
      if (ids.length) await tx.spaTherapistSkill.createMany({ data: ids.map((serviceId) => ({ therapistId, serviceId, createdBy: u.username })) });
      await this.audit.log(tx, { actor: u.username, propertyId: t.propertyId, action: 'spa.therapist.skills', entity: 'spa_therapist', entityId: therapistId, before: { serviceIds: before }, after: { serviceIds: ids.sort() } });
      return { therapistId, serviceIds: ids, allServices: ids.length === 0 };
    });
  }

  async updateResource(id: string, dto: UpdateResourceDto, u: AuthUser) {
    const before = await this.prisma.spaResource.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có phòng trị liệu');
    if (!hasPerm(u, 'SPA.CONFIG', before.propertyId)) throw new ForbiddenException('Cần quyền SPA.CONFIG tại cơ sở này');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.spaResource.update({ where: { id }, data: dto });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId, action: 'spa.resource.update', entity: 'spa_resource', entityId: id, before, after: r });
      return r;
    });
  }

  /** Bảng xoay tua trong ngày: kỹ thuật viên trong ca theo thứ tự nhận tua kế tiếp; lịch khách yêu cầu đích danh tính riêng */
  async rotation(propertyId: string, date: string) {
    await this.spaProperty(propertyId);
    const therapists = await this.prisma.spaTherapist.findMany({ where: { propertyId, isActive: true }, select: { id: true, name: true, gender: true, userId: true }, orderBy: { name: 'asc' } });
    const [turns, duty, skills] = await Promise.all([spaTurnsOn(this.prisma, propertyId, date), spaOnDuty(this.prisma, date, therapists), spaSkillMap(this.prisma, therapists.map((t) => t.id))]);
    const rows = spaRotation(therapists, turns).map((r) => ({ ...r, onDuty: duty.onDuty.has(r.therapistId), gender: therapists.find((t) => t.id === r.therapistId)?.gender ?? null, skills: skills.get(r.therapistId)?.size ?? 0 }));
    const on = rows.filter((r) => r.onDuty);
    return { date, rosterMissing: duty.rosterMissing, next: on[0]?.therapistId ?? null, spread: rotationSpread(on), rows: [...on, ...rows.filter((r) => !r.onDuty)] };
  }

  /** Ghi tip cho lịch đã hoàn tất. Đã ghi rồi thì chỉ quản lý sửa (có lý do trong nhật ký). Tip không vào folio, không phải doanh thu. */
  async recordTip(id: string, dto: SpaTipDto, u: AuthUser) {
    const amount = BigInt(dto.amount);
    if (amount > SPA_TIP_MAX_VND) throw new BadRequestException('Tiền tip quá lớn, kiểm tra lại số');
    return this.prisma.$transaction(async (tx) => {
      const a = await this.lockAppt(tx, id);
      if (a.status !== S.COMPLETED) throw new ConflictException('Chỉ ghi tip cho lịch đã hoàn tất');
      if (a.tipRecordedAt && !can(u, [Role.MANAGER], a.propertyId)) throw new ForbiddenException('Tip đã ghi, chỉ quản lý được sửa');
      const b = await tx.spaAppointment.update({ where: { id }, data: { tipAmount: amount, tipMethod: amount > 0n ? dto.method : null, tipRecordedAt: new Date(), tipRecordedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.propertyId, action: 'spa.tip', entity: 'spa_appointment', entityId: id, before: { tipAmount: a.tipAmount.toString(), tipMethod: a.tipMethod }, after: { tipAmount: amount.toString(), tipMethod: dto.method }, sensitive: !!a.tipRecordedAt });
      return { id: b.id, tipAmount: b.tipAmount, tipMethod: b.tipMethod };
    });
  }

  /**
   * Bảng kê từng lịch của kỹ thuật viên: hoa hồng (đã ghi nhận) và tip theo ngày làm. Không có tên khách.
   * Lịch hoàn tất chưa thu đủ tiền (thu tại spa) có tip nhưng chưa có hoa hồng: ghi "chờ thu".
   */
  async statement(propertyId: string, from: string, to: string, therapistId?: string) {
    await this.spaProperty(propertyId);
    if (to < from) throw new BadRequestException('Đến ngày phải sau từ ngày');
    await this.accruePendingCommissions(propertyId);
    const start = dayStart(from);
    const end = new Date(dayStart(to).getTime() + 86_400_000);
    const appts = await this.prisma.spaAppointment.findMany({
      where: { propertyId, status: S.COMPLETED, startsAt: { gte: start, lt: end }, ...(therapistId ? { therapistId } : {}) },
      select: { id: true, startsAt: true, endsAt: true, therapistId: true, price: true, requested: true, pairId: true, commissionBp: true, commissionAmount: true, commissionAccruedAt: true, tipAmount: true, tipMethod: true, service: { select: { name: true } }, therapist: { select: { name: true } } },
      orderBy: [{ startsAt: 'asc' }],
    });
    const by = new Map<string, { therapistId: string; therapist: string; lines: Record<string, unknown>[]; count: number; base: bigint; commission: bigint; tips: bigint; tipsByMethod: Record<string, bigint>; requested: number; waiting: number }>();
    for (const a of appts) {
      const r = by.get(a.therapistId) ?? by.set(a.therapistId, { therapistId: a.therapistId, therapist: a.therapist.name, lines: [], count: 0, base: 0n, commission: 0n, tips: 0n, tipsByMethod: {}, requested: 0, waiting: 0 }).get(a.therapistId)!;
      const accrued = !!a.commissionAccruedAt;
      r.count++;
      if (a.requested) r.requested++;
      if (accrued) { r.base += a.price; r.commission += a.commissionAmount ?? 0n; } else r.waiting++;
      r.tips += a.tipAmount;
      if (a.tipAmount > 0n && a.tipMethod) r.tipsByMethod[a.tipMethod] = (r.tipsByMethod[a.tipMethod] ?? 0n) + a.tipAmount;
      r.lines.push({ id: a.id, date: localDate(a.startsAt), start: localTime(a.startsAt), end: localTime(a.endsAt), service: a.service.name, couple: !!a.pairId, requested: a.requested, price: a.price, commissionBp: accrued ? a.commissionBp : null, commission: accrued ? a.commissionAmount : null, status: accrued ? 'ACCRUED' : 'WAITING_PAYMENT', tip: a.tipAmount, tipMethod: a.tipMethod });
    }
    const therapists = [...by.values()].sort((a, b) => a.therapist.localeCompare(b.therapist, 'vi'));
    const sum = (k: 'base' | 'commission' | 'tips') => therapists.reduce((a, t) => a + t[k], 0n);
    return { propertyId, from, to, therapists, totals: { count: appts.length, base: sum('base'), commission: sum('commission'), tips: sum('tips'), payable: sum('commission') + sum('tips') } };
  }

  /** Lưới xuất Excel / CSV của bảng kê */
  statementGrid(st: Awaited<ReturnType<SpaService['statement']>>) {
    const grid: unknown[][] = [['Kỹ thuật viên', 'Ngày', 'Giờ', 'Dịch vụ', 'Đôi', 'Khách yêu cầu', 'Giá khách trả', 'Tỷ lệ hoa hồng (%)', 'Hoa hồng', 'Tip', 'Hình thức tip', 'Trạng thái']];
    for (const t of st.therapists) {
      for (const l of t.lines) grid.push([t.therapist, fmtDate(l.date as string), `${l.start}–${l.end}`, l.service, l.couple ? 'Có' : '', l.requested ? 'Có' : '', String(l.price), l.commissionBp === null ? '' : Number(l.commissionBp) / 100, l.commission === null ? '' : String(l.commission), String(l.tip), l.tipMethod ? SPA_TIP_METHOD_LABEL[l.tipMethod as SpaTipMethod] : '', l.status === 'ACCRUED' ? 'Đã tính hoa hồng' : 'Chờ thu tiền']);
      grid.push([`Cộng ${t.therapist}`, '', `${t.count} lịch`, '', '', String(t.requested), String(t.base), '', String(t.commission), String(t.tips), '', `Phải trả ${String(t.commission + t.tips)}`]);
    }
    grid.push(['Tổng cộng', '', `${st.totals.count} lịch`, '', '', '', String(st.totals.base), '', String(st.totals.commission), String(st.totals.tips), '', `Phải trả ${String(st.totals.payable)}`]);
    return grid;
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
