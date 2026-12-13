import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { FolioStatus, Prisma, ReservationStatus, Role } from '@lc/db';
import { fromDbDate, PRIVACY_SLA_HOURS, privacyDueAt } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { anonymizeOmnichannelTx } from '../common/omnichannel-anonymize';

const ACTIVE: ReservationStatus[] = [ReservationStatus.TENTATIVE, ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN];
/** Thời gian giữ dữ liệu cá nhân của khách sau lần lưu trú cuối, mặc định 36 tháng. Đổi bằng biến môi trường GUEST_RETENTION_MONTHS. */
export const DEFAULT_RETENTION_MONTHS = Number(process.env.GUEST_RETENTION_MONTHS ?? 36);

const maskPhone = (p?: string | null) => (p ? p.replace(/\d(?=\d{3})/g, '•') : null);
const maskEmail = (e?: string | null) => (e ? e.replace(/^(.).*?(@.*)$/, '$1•••$2') : null);
const maskId = (v?: string | null) => (v ? '•'.repeat(Math.max(0, v.length - 4)) + v.slice(-4) : null);

/**
 * Quyền của chủ thể dữ liệu theo Luật Bảo vệ dữ liệu cá nhân 2025 và Nghị định hướng dẫn:
 * tra cứu (che bớt), xuất toàn bộ dữ liệu của một khách, ghi nhận đồng ý, ẩn danh khi khách yêu cầu xoá hoặc hết thời hạn lưu trữ.
 * Ẩn danh thay vì xoá hẳn: chứng từ kế toán (folio, thanh toán, Night Audit) phải giữ đủ năm theo Luật Kế toán,
 * nên chỉ gỡ phần nhận diện được con người, giữ số tiền, ngày, quốc tịch để thống kê.
 */
@Injectable()
export class PrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Tìm khách theo tên, số điện thoại, email hoặc số giấy tờ. Chỉ trong các cơ sở người dùng quản lý; kết quả đã che bớt. */
  async search(q: string, u: AuthUser) {
    const props = this.managedProperties(u);
    const term = q.trim();
    const digits = term.replace(/\D/g, '');
    const or: Prisma.GuestWhereInput[] = [{ fullName: { contains: term, mode: 'insensitive' } }, { email: { equals: term, mode: 'insensitive' } }, { idNumber: term.toUpperCase() }, { reservations: { some: { occupants: { some: { idNumber: term.toUpperCase() } } } } }, { reservations: { some: { code: term.toUpperCase() } } }];
    if (digits.length >= 6) or.push({ phone: { contains: digits } });
    const guests = await this.prisma.guest.findMany({
      where: { OR: or, ...(props ? { reservations: { some: { propertyId: { in: props } } } } : {}) },
      include: { reservations: { select: { code: true, propertyId: true, checkIn: true, checkOut: true, status: true }, orderBy: { checkIn: 'desc' } } },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return guests.map((g) => ({
      id: g.id,
      fullName: g.fullName,
      phone: maskPhone(g.phone),
      email: maskEmail(g.email),
      idNumber: maskId(g.idNumber),
      nationality: g.nationality,
      consentAt: g.consentAt,
      anonymizedAt: g.anonymizedAt,
      stays: g.reservations.map((r) => ({ code: r.code, propertyId: r.propertyId, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), status: r.status })),
      active: g.reservations.some((r) => ACTIVE.includes(r.status)),
    }));
  }

  /** Toàn bộ dữ liệu cá nhân PMS đang giữ về một khách (để trả lời yêu cầu truy cập dữ liệu). */
  async exportData(guestId: string, actor?: string) {
    const g = await this.prisma.guest.findUnique({
      where: { id: guestId },
      include: {
        reservations: {
          include: {
            rooms: { include: { room: { select: { number: true } } } },
            occupants: true,
            spaAppointments: { select: { startsAt: true, guestName: true, guestPhone: true, price: true, status: true, service: { select: { name: true } } } },
            fnbChecks: { select: { number: true, guestName: true, openedAt: true, status: true } },
            guestRequests: { select: { createdAt: true, kind: true, preset: true, message: true, status: true } },
            stayFeedback: { select: { businessDate: true, rating: true, comment: true } },
            survey: { select: { submittedAt: true, rating: true, recommend: true, comment: true } },
            guestMessages: { select: { kind: true, channel: true, recipient: true, status: true, sentAt: true } },
            folios: { select: { label: true, status: true, lines: { select: { businessDate: true, department: true, description: true, gross: true, type: true } }, payments: { select: { method: true, amount: true, createdAt: true } } } },
          },
          orderBy: { checkIn: 'asc' },
        },
      },
    });
    if (!g) throw new NotFoundException('Không có khách');
    await this.prisma.$transaction((tx) => this.audit.log(tx, { actor, action: 'privacy.export', entity: 'guest', entityId: guestId, after: { reservations: g.reservations.length }, sensitive: true }));
    const { reservations, ...profile } = g;
    return {
      generatedAt: new Date(),
      controller: 'Le Collection',
      purposes: ['Thực hiện hợp đồng lưu trú và dịch vụ', 'Khai báo lưu trú theo Luật Cư trú', 'Hoá đơn, chứng từ kế toán'],
      profile,
      stays: reservations.map((r) => ({
        code: r.code,
        propertyId: r.propertyId,
        checkIn: fromDbDate(r.checkIn),
        checkOut: fromDbDate(r.checkOut),
        status: r.status,
        rooms: r.rooms.map((x) => x.room.number),
        occupants: r.occupants.map(({ reservationId: _r, ...o }) => o),
        spa: r.spaAppointments,
        fnb: r.fnbChecks,
        folios: r.folios,
      })),
    };
  }

  async setConsent(guestId: string, consent: boolean, actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const g = await tx.guest.findUnique({ where: { id: guestId } });
      if (!g) throw new NotFoundException('Không có khách');
      if (g.anonymizedAt) throw new ConflictException('Khách đã được ẩn danh');
      const out = await tx.guest.update({ where: { id: guestId }, data: { consentAt: consent ? new Date() : null } });
      await this.audit.log(tx, { actor, action: consent ? 'privacy.consent.grant' : 'privacy.consent.withdraw', entity: 'guest', entityId: guestId, before: { consentAt: g.consentAt }, after: { consentAt: out.consentAt }, sensitive: true });
      return { id: out.id, consentAt: out.consentAt };
    });
  }

  /** Ẩn danh theo yêu cầu xoá của khách. Không làm được khi khách còn đặt phòng đang hiệu lực hoặc folio chưa đóng. */
  async anonymize(guestId: string, reason: string, actor?: string) {
    return this.prisma.serializable(async (tx) => {
      const r = await this.anonymizeTx(tx, guestId, reason, actor);
      if (r === 'missing') throw new NotFoundException('Không có khách');
      if (r === 'done') throw new ConflictException('Khách đã được ẩn danh trước đó');
      if (r === 'active') throw new ConflictException('Khách còn đặt phòng đang hiệu lực, chỉ ẩn danh được sau khi trả phòng hoặc huỷ');
      if (r === 'open') throw new ConflictException('Khách còn folio chưa đóng, cần quyết toán trước');
      return r;
    });
  }

  /** Ẩn danh hàng loạt khách đã hết thời hạn lưu trữ (lần lưu trú cuối trước mốc). dryRun chỉ đếm. */
  async retention(months = DEFAULT_RETENTION_MONTHS, dryRun = false, actor?: string) {
    const cutoff = new Date();
    cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
    const cut = new Date(fromDbDate(cutoff) + 'T00:00:00Z');
    const candidates = await this.prisma.guest.findMany({
      where: {
        anonymizedAt: null,
        createdAt: { lt: cut },
        reservations: { none: { OR: [{ status: { in: ACTIVE } }, { checkOut: { gte: cut } }] } },
      },
      select: { id: true },
    });
    if (dryRun) return { cutoff: fromDbDate(cut), months, candidates: candidates.length, anonymized: 0 };
    let n = 0;
    for (const c of candidates) {
      const r = await this.prisma.serializable((tx) => this.anonymizeTx(tx, c.id, `Hết thời hạn lưu trữ ${months} tháng`, actor ?? 'system:retention'));
      if (typeof r === 'object') n++;
    }
    return { cutoff: fromDbDate(cut), months, candidates: candidates.length, anonymized: n };
  }

  private async anonymizeTx(tx: Tx, guestId: string, reason: string, actor?: string) {
    await tx.$queryRaw`SELECT id FROM guests WHERE id = ${guestId}::uuid FOR UPDATE`;
    const g = await tx.guest.findUnique({ where: { id: guestId }, include: { reservations: { select: { id: true, propertyId: true, status: true } } } });
    if (!g) return 'missing' as const;
    if (g.anonymizedAt) return 'done' as const;
    if (g.reservations.some((r) => ACTIVE.includes(r.status))) return 'active' as const;
    const resIds = g.reservations.map((r) => r.id);
    if (await tx.folio.count({ where: { reservationId: { in: resIds }, status: FolioStatus.OPEN } })) return 'open' as const;

    const alias = `Khách ẩn danh ${g.id.slice(0, 8).toUpperCase()}`;
    const now = new Date();
    await tx.guest.update({ where: { id: guestId }, data: { fullName: alias, phone: null, email: null, idType: null, idNumber: null, dateOfBirth: null, gender: null, address: null, consentAt: null, preferences: null, notes: null, tags: [], blacklistReason: null, anonymizedAt: now } });
    // Giữ quốc tịch, phòng, ngày ở để thống kê; gỡ mọi thông tin nhận diện người đi cùng
    const occ = await tx.stayOccupant.updateMany({ where: { reservationId: { in: resIds } }, data: { fullName: 'Ẩn danh', gender: null, dateOfBirth: null, idType: null, idNumber: null, address: null, visaType: null, entryDate: null, entryPort: null, anonymizedAt: now } });
    const spa = await tx.spaAppointment.updateMany({ where: { OR: [{ reservationId: { in: resIds } }, { guestId }] }, data: { guestName: alias, guestPhone: null } });
    // Phase 112: sở thích, dị ứng là dữ liệu cá nhân (dị ứng là dữ liệu sức khoẻ): xoá hẳn
    const prefs = await tx.guestPreference.deleteMany({ where: { guestId } });
    const fnb = await tx.fnbCheck.updateMany({ where: { reservationId: { in: resIds }, guestName: { not: null } }, data: { guestName: alias } });
    // Lời nhắn khách gõ ở QR concierge có thể chứa thông tin cá nhân: xoá nội dung, giữ loại yêu cầu và điểm đánh giá để thống kê
    const reqs = await tx.guestRequest.updateMany({ where: { reservationId: { in: resIds } }, data: { message: null, staffNote: null } });
    await tx.stayFeedback.updateMany({ where: { reservationId: { in: resIds } }, data: { comment: null, handleNote: null } });
    await tx.staySurvey.updateMany({ where: { reservationId: { in: resIds } }, data: { comment: null, handleNote: null } });
    // Hộp thư đi: xoá số điện thoại/email đã dùng, tin chưa gửi thì huỷ
    await tx.guestMessage.updateMany({ where: { reservationId: { in: resIds }, status: 'QUEUED' }, data: { status: 'SKIPPED', error: 'Khách đã được ẩn danh' } });
    await tx.guestMessage.updateMany({ where: { reservationId: { in: resIds } }, data: { recipient: null } });
    // Phase 165–168: hộp thư khách (tin nhắn, số điện thoại, tên hiển thị), nhận phòng trước (ghi chú, chuyến bay), mã mời quay lại chưa dùng
    const convos = await anonymizeOmnichannelTx(tx, guestId);
    await tx.prearrivalCheckin.updateMany({ where: { reservationId: { in: resIds } }, data: { note: null, arrivalFlight: null, eta: null } });
    await this.audit.log(tx, {
      actor,
      propertyId: g.reservations[0]?.propertyId,
      action: 'privacy.anonymize',
      entity: 'guest',
      entityId: guestId,
      after: { reason, reservations: resIds.length, occupants: occ.count, spa: spa.count, fnb: fnb.count, guestRequests: reqs.count, preferences: prefs.count, conversations: convos },
      sensitive: true,
    });
    return { id: guestId, anonymizedAt: now, alias, reservations: resIds.length, occupants: occ.count };
  }

  // ------------------------------------------------------------ Phase 97: sổ yêu cầu của chủ thể dữ liệu (NĐ 13/2023)

  private slaHours() {
    const h = Number(process.env.PRIVACY_REQUEST_SLA_HOURS);
    return h > 0 ? h : PRIVACY_SLA_HOURS;
  }

  private async assertGuestInScope(guestId: string, u: AuthUser) {
    const g = await this.prisma.guest.findUnique({ where: { id: guestId }, select: { id: true, fullName: true, anonymizedAt: true, reservations: { select: { propertyId: true } } } });
    if (!g) throw new NotFoundException('Không có khách');
    const props = this.managedProperties(u);
    if (props && g.reservations.length && !g.reservations.some((r) => props.includes(r.propertyId))) throw new ForbiddenException('Khách không thuộc cơ sở anh/chị quản lý');
    return g;
  }

  /** Ghi nhận yêu cầu của khách (xoá, xem dữ liệu, rút đồng ý). Hạn xử lý = lúc nhận + PRIVACY_REQUEST_SLA_HOURS (mặc định 72 giờ). */
  async createRequest(dto: { guestId: string; kind: 'ERASURE' | 'ACCESS' | 'WITHDRAW_CONSENT'; channel: string; note?: string; requestedAt?: string }, u: AuthUser) {
    const g = await this.assertGuestInScope(dto.guestId, u);
    if (g.anonymizedAt) throw new ConflictException('Khách đã được ẩn danh, không còn dữ liệu để xử lý');
    const requestedAt = dto.requestedAt ? new Date(dto.requestedAt) : new Date();
    if (Number.isNaN(requestedAt.getTime()) || requestedAt.getTime() > Date.now() + 60_000) throw new BadRequestException('Thời điểm nhận yêu cầu không hợp lệ');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.privacyRequest.create({ data: { guestId: g.id, kind: dto.kind, channel: dto.channel, note: dto.note?.trim() || null, requestedAt, dueAt: privacyDueAt(requestedAt, this.slaHours()), receivedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: g.reservations[0]?.propertyId, action: 'privacy.request_create', entity: 'privacy_request', entityId: out.id, after: { kind: out.kind, channel: out.channel, dueAt: out.dueAt }, sensitive: true });
      return out;
    });
  }

  /** Danh sách yêu cầu, quá hạn lên đầu. overdue = còn mở và đã qua hạn. */
  async listRequests(u: AuthUser, status?: 'OPEN' | 'DONE' | 'REJECTED') {
    const props = this.managedProperties(u);
    const rows = await this.prisma.privacyRequest.findMany({
      where: { ...(status ? { status } : {}), ...(props ? { guest: { OR: [{ reservations: { some: { propertyId: { in: props } } } }, { reservations: { none: {} } }] } } : {}) },
      include: { guest: { select: { fullName: true, anonymizedAt: true } } },
      orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
      take: 300,
    });
    const now = Date.now();
    return rows.map((r) => ({ ...r, guestName: r.guest.fullName, guest: undefined, overdue: r.status === 'OPEN' && r.dueAt.getTime() < now, hoursLeft: r.status === 'OPEN' ? Math.round((r.dueAt.getTime() - now) / 3_600_000) : null }));
  }

  /**
   * Hoàn tất yêu cầu: ERASURE ẩn danh khách (giữ chứng từ kế toán), WITHDRAW_CONSENT bỏ đồng ý, ACCESS chỉ ghi đã gửi bản sao.
   * Khách còn đặt phòng hiệu lực / folio mở thì không xoá được: trả lỗi để người xử lý từ chối có lý do hoặc chờ trả phòng.
   */
  async completeRequest(id: string, resultNote: string, u: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      const r = await tx.privacyRequest.findUnique({ where: { id } });
      if (!r) throw new NotFoundException('Không có yêu cầu');
      if (r.status !== 'OPEN') throw new ConflictException('Yêu cầu đã đóng');
      await this.assertGuestInScope(r.guestId, u);
      let result: unknown = null;
      if (r.kind === 'ERASURE') {
        const a = await this.anonymizeTx(tx, r.guestId, `Yêu cầu xoá dữ liệu ${id.slice(0, 8)}: ${resultNote}`, u.username);
        if (a === 'missing') throw new NotFoundException('Không có khách');
        if (a === 'active') throw new ConflictException('Khách còn đặt phòng đang hiệu lực: xử lý sau khi trả phòng/huỷ, hoặc từ chối có lý do');
        if (a === 'open') throw new ConflictException('Khách còn folio chưa đóng: quyết toán trước, hoặc từ chối có lý do');
        result = a === 'done' ? 'already_anonymized' : a;
      } else if (r.kind === 'WITHDRAW_CONSENT') {
        await tx.guest.update({ where: { id: r.guestId }, data: { consentAt: null } });
      }
      const out = await tx.privacyRequest.update({ where: { id }, data: { status: 'DONE', handledBy: u.username, handledAt: new Date(), resultNote: resultNote.trim() } });
      await this.audit.log(tx, { actor: u.username, action: 'privacy.request_done', entity: 'privacy_request', entityId: id, after: { kind: r.kind, late: out.handledAt!.getTime() > r.dueAt.getTime() }, sensitive: true });
      return { ...out, result };
    });
  }

  async rejectRequest(id: string, resultNote: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.privacyRequest.findUnique({ where: { id } });
      if (!r) throw new NotFoundException('Không có yêu cầu');
      if (r.status !== 'OPEN') throw new ConflictException('Yêu cầu đã đóng');
      await this.assertGuestInScope(r.guestId, u);
      const out = await tx.privacyRequest.update({ where: { id }, data: { status: 'REJECTED', handledBy: u.username, handledAt: new Date(), resultNote: resultNote.trim() } });
      await this.audit.log(tx, { actor: u.username, action: 'privacy.request_reject', entity: 'privacy_request', entityId: id, after: { kind: r.kind, reason: resultNote }, sensitive: true });
      return out;
    });
  }

  /** null = toàn chuỗi (ADMIN hoặc quản lý toàn chuỗi) */
  private managedProperties(u: AuthUser): string[] | null {
    if (u.roles.some((r) => r.role === Role.ADMIN || (r.role === Role.MANAGER && r.propertyId === null))) return null;
    return u.roles.filter((r) => r.role === Role.MANAGER && r.propertyId).map((r) => r.propertyId as string);
  }
}
