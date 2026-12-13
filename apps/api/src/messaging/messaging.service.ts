import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { runsBackground } from '../common/runtime-role';
import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { MessageChannel as C, MessageKind as K, MessageStatus as S, Prisma, PropertyKind, ReservationStatus, Role, type MessageTemplate } from '@lc/db';
import { addDays, brandPhone, fromDbDate, nightsBetween, toDbDate } from '@lc/shared';
import { randomBytes } from 'crypto';
import { can, type AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import type { CreateTemplateDto, SurveyDto, TemplateDto } from './dto';
import { recordSurveyReviewTx } from '../reputation/hub';
import { EmailProvider, WhatsAppProvider, ZnsProvider, type SendResult } from './providers';
import { ensurePrearrivalTx, prearrivalUrl } from '../omnichannel/prearrival-link';
import { TEMPLATE_VARS, e164, isEmail, mask, render, stripDeepLinks, vnMobile, type TemplateVars } from './render';

const TZ_MS = 7 * 3600_000;
const SURVEY_DAYS = 30;
const MAX_ATTEMPTS = 3;
const CONSENT_SKIP = 'Khách chưa đồng ý nhận tin chăm sóc sau lưu trú (Luật BVDLCN)';
const OPTOUT_SKIP = 'Khách đã từ chối nhận tin tiếp thị (nhắn STOP / HỦY)';
const PREARRIVAL_REPLACED = 'Đã thay bằng tin liên kết nhận phòng trước';
const WINBACK_KINDS: K[] = [K.WINBACK_90, K.WINBACK_180];
const publicWeb = () => (process.env.PUBLIC_WEB_URL ?? process.env.WEB_ORIGIN?.split(',')[0] ?? 'http://localhost:3000').replace(/\/$/, '');

const dmy = (d: Date) => fromDbDate(d).split('-').reverse().join('/');

/** Tin chat (ZNS, WhatsApp) chỉ gửi 8:00–21:00 giờ Việt Nam; ngoài giờ dời sang 8:00 gần nhất. Email gửi ngay. */
export function inSendingWindow(channel: C, at: Date): Date {
  if (channel === C.EMAIL) return at;
  const local = new Date(at.getTime() + TZ_MS);
  const h = local.getUTCHours();
  if (h >= 8 && h < 21) return at;
  const next = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + (h >= 21 ? 1 : 0), 8) - TZ_MS);
  return next;
}

/**
 * Tin nhắn khách tự động: trước ngày đến (PRE_ARRIVAL, mặc định 2 ngày) và sau khi trả phòng (POST_STAY, kèm khảo sát).
 * Khách Việt Nam có số di động: Zalo ZNS. Khách quốc tế có số kèm mã nước: WhatsApp. Có email: thêm email.
 * Tin sau lưu trú là chăm sóc khách hàng nên cần khách đã đồng ý (consent) theo Luật Bảo vệ dữ liệu cá nhân.
 * Chạy định kỳ (MESSAGING_INTERVAL_MS, mặc định 10 phút), khoá Redis để nhiều tiến trình không gửi trùng;
 * bảng guest_messages là duy nhất theo (đặt phòng, loại, kênh) nên chạy lại cũng không gửi hai lần.
 */
@Injectable()
export class MessagingService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Messaging');
  private timer?: NodeJS.Timeout;
  zns: ZnsProvider;
  whatsapp = new WhatsAppProvider();
  email = new EmailProvider();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly rt: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {
    this.zns = new ZnsProvider(prisma);
  }

  onModuleInit() {
    if (!runsBackground()) return; // Phase 52: bản sao chỉ phục vụ HTTP không chạy tác vụ nền
    const every = +(process.env.MESSAGING_INTERVAL_MS ?? 600_000);
    if (every > 0) this.timer = setInterval(() => void this.run().catch((e) => this.log.error(e)), every);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  channels() {
    return { ZNS: this.zns.configured(), WHATSAPP: this.whatsapp.configured(), EMAIL: this.email.configured() };
  }

  async run(now = new Date(), propertyId?: string) {
    const unlock = await this.redis.tryLock('messaging', 120_000);
    if (!unlock) return { planned: { queued: 0, skipped: 0 }, sent: 0, failed: 0, busy: true };
    try {
      const planned = await this.plan(now, propertyId);
      const sent = await this.dispatch(now, propertyId);
      return { planned, ...sent };
    } finally {
      await unlock();
    }
  }

  // ------------------------------------------------------------ lập lịch

  private async template(kind: K, channel: C, propertyId: string, lang: string): Promise<MessageTemplate | null> {
    const rows = await this.prisma.messageTemplate.findMany({ where: { kind, channel, propertyId: { in: [propertyId, '*'] }, isActive: true } });
    const usable = rows.filter((t) => (channel === C.EMAIL ? !!(t.subject && t.body) : !!t.providerTemplate));
    const score = (t: MessageTemplate) => (t.propertyId === propertyId ? 2 : 0) + (t.language === lang ? 1 : 0);
    return usable.sort((a, b) => score(b) - score(a))[0] ?? null;
  }

  private language(g: { nationality: string | null; phone: string | null }) {
    const n = (g.nationality ?? '').trim().toUpperCase();
    if (n) return ['VN', 'VNM', 'VIETNAM', 'VIỆT NAM'].includes(n) ? 'vi' : 'en';
    return 'vi';
  }

  /** Kênh và người nhận cho một khách */
  private recipients(g: { phone: string | null; email: string | null; nationality: string | null }, lang: string): { channel: C; to: string }[] {
    const out: { channel: C; to: string }[] = [];
    const vn = vnMobile(g.phone);
    if (vn && lang === 'vi') out.push({ channel: C.ZNS, to: vn });
    else {
      const wa = e164(g.phone);
      if (wa) out.push({ channel: C.WHATSAPP, to: wa });
    }
    if (isEmail(g.email)) out.push({ channel: C.EMAIL, to: g.email!.trim() });
    return out;
  }

  async plan(now = new Date(), propertyId?: string) {
    const props = await this.prisma.property.findMany({ where: { kind: { not: PropertyKind.SPA }, ...(propertyId ? { id: propertyId } : {}) } });
    const preDays = +(process.env.PRE_ARRIVAL_DAYS ?? 2);
    const prearrivalOn = (process.env.PREARRIVAL_LINK ?? 'on') !== 'off';
    let queued = 0;
    let skipped = 0;
    for (const p of props) {
      const bd = fromDbDate(p.businessDate);
      const include = { guest: true } as const;
      const [pre, post] = await Promise.all([
        this.prisma.reservation.findMany({ where: { propertyId: p.id, status: ReservationStatus.CONFIRMED, checkIn: { gt: p.businessDate, lte: toDbDate(addDays(bd, preDays)) } }, include }),
        this.prisma.reservation.findMany({ where: { propertyId: p.id, status: ReservationStatus.CHECKED_OUT, checkOut: { gte: toDbDate(addDays(bd, -3)), lte: p.businessDate } }, include }),
      ]);
      // Phase 42: xác nhận đặt phòng (đặt trong 48 giờ qua, chưa đến) và nhắc cọc (đến trong DEPOSIT_REMINDER_DAYS ngày, chưa có tiền)
      const depositDays = +(process.env.DEPOSIT_REMINDER_DAYS ?? 7);
      const [confirmed, unpaid] = await Promise.all([
        this.prisma.reservation.findMany({ where: { propertyId: p.id, status: ReservationStatus.CONFIRMED, houseUse: false, createdAt: { gte: new Date(now.getTime() - 48 * 3600_000) }, checkIn: { gt: p.businessDate } }, include }),
        this.prisma.reservation.findMany({
          where: {
            propertyId: p.id, status: ReservationStatus.CONFIRMED, houseUse: false, otaCollect: false, agentId: null,
            checkIn: { gt: toDbDate(addDays(bd, preDays)), lte: toDbDate(addDays(bd, depositDays)) },
          },
          include: { guest: true, folios: { select: { payments: { select: { amount: true } } } } },
        }).then((rs) => rs.filter((r) => r.folios.flatMap((f) => f.payments).reduce((a, x) => a + x.amount, 0n) <= 0n)),
      ]);
      // Phase 118: khách rủi ro không đến cao chờ gọi xác nhận lại: gửi tin xin xác nhận (mốc = ngày đến, đổi ngày thì hỏi lại)
      const reconfirm = (await this.prisma.reservationReconfirmation.findMany({ where: { propertyId: p.id, status: 'PENDING', checkIn: { gte: p.businessDate } }, select: { checkIn: true, reservation: { include } } }))
        .filter((x) => x.reservation.status === ReservationStatus.CONFIRMED && x.reservation.checkIn.getTime() === x.checkIn.getTime());
      const all: { r: (typeof pre)[number]; kind: K; milestone: string }[] = [
        ...reconfirm.map((x) => ({ r: x.reservation, kind: K.RECONFIRM_REQUEST, milestone: fromDbDate(x.checkIn) })),
        ...pre.map((r) => ({ r, kind: K.PRE_ARRIVAL, milestone: '' })),
        ...post.map((r) => ({ r, kind: K.POST_STAY, milestone: '' })),
        ...confirmed.map((r) => ({ r, kind: K.BOOKING_CONFIRMED, milestone: '' })),
        // mốc = ngày đến: đổi ngày đến thì nhắc lại một lần cho ngày mới, chạy lại không gửi trùng
        ...unpaid.map((r) => ({ r, kind: K.DEPOSIT_REMINDER, milestone: fromDbDate(r.checkIn) })),
      ];
      if (!all.length) continue;
      const have = new Set((await this.prisma.guestMessage.findMany({ where: { reservationId: { in: all.map((x) => x.r.id) } }, select: { reservationId: true, kind: true, channel: true, milestone: true } })).map((m) => `${m.reservationId}|${m.kind}|${m.channel}|${m.milestone}`));
      const rows: Prisma.GuestMessageCreateManyInput[] = [];
      for (const { r, kind, milestone } of all) {
        if (r.guest.anonymizedAt) continue;
        const lang = this.language(r.guest);
        const targets = this.recipients(r.guest, lang).filter((t) => !have.has(`${r.id}|${kind}|${t.channel}|${milestone}`));
        if (!targets.length) continue;
        if (kind === K.POST_STAY) {
          await this.prisma.staySurvey.upsert({
            where: { reservationId: r.id },
            create: { reservationId: r.id, propertyId: p.id, token: randomBytes(12).toString('hex'), expiresAt: new Date(r.checkOut.getTime() + SURVEY_DAYS * 86_400_000) },
            update: {},
          });
        }
        for (const t of targets) {
          const base = { propertyId: p.id, reservationId: r.id, kind, channel: t.channel, recipient: t.to, language: lang, milestone };
          if (kind === K.POST_STAY && !r.guest.consentAt) {
            rows.push({ ...base, status: S.SKIPPED, error: CONSENT_SKIP });
            continue;
          }
          // Phase 167: có mẫu PREARRIVAL_CHECKIN cho kênh này thì gửi tin kèm liên kết nhận phòng trước thay cho tin trước ngày đến
          if (kind === K.PRE_ARRIVAL && prearrivalOn && (await this.template(K.PREARRIVAL_CHECKIN, t.channel, p.id, lang))) {
            await ensurePrearrivalTx(this.prisma, r, 'messaging');
            if (!have.has(`${r.id}|${K.PREARRIVAL_CHECKIN}|${t.channel}|`)) rows.push({ ...base, kind: K.PREARRIVAL_CHECKIN, status: S.QUEUED, scheduledFor: inSendingWindow(t.channel, now) });
            rows.push({ ...base, status: S.SKIPPED, error: PREARRIVAL_REPLACED });
            continue;
          }
          const tpl = await this.template(kind, t.channel, p.id, lang);
          if (!tpl) rows.push({ ...base, status: S.SKIPPED, error: `Chưa bật mẫu ${kind} cho kênh ${t.channel}` });
          else rows.push({ ...base, status: S.QUEUED, scheduledFor: inSendingWindow(t.channel, now) });
        }
      }
      const res = await this.prisma.guestMessage.createMany({ data: rows, skipDuplicates: true });
      queued += rows.filter((x) => x.status === S.QUEUED).length;
      skipped += rows.filter((x) => x.status === S.SKIPPED).length;
      if (res.count !== rows.length) this.log.warn(`Bỏ qua ${rows.length - res.count} tin đã có (chạy song song)`);
    }
    return { queued, skipped };
  }

  /**
   * Phase 168: xếp một loại tin cho một đặt phòng ngoài lịch tự động (tin mời quay lại mang mã ở `milestone`).
   * Tin tiếp thị cần khách đã đồng ý và chưa từ chối; thiếu mẫu cho kênh thì ghi SKIPPED để quản lý thấy lý do.
   */
  async queue(
    r: { id: string; propertyId: string; guest: { phone: string | null; email: string | null; nationality: string | null; consentAt: Date | null; anonymizedAt: Date | null; marketingOptOutAt?: Date | null } },
    kind: K,
    milestone: string,
    now = new Date(),
  ): Promise<{ queued: number; skipped: number }> {
    if (r.guest.anonymizedAt) return { queued: 0, skipped: 0 };
    const lang = this.language(r.guest);
    const rows: Prisma.GuestMessageCreateManyInput[] = [];
    for (const t of this.recipients(r.guest, lang)) {
      const base = { propertyId: r.propertyId, reservationId: r.id, kind, channel: t.channel, recipient: t.to, language: lang, milestone };
      if (WINBACK_KINDS.includes(kind) && !r.guest.consentAt) rows.push({ ...base, status: S.SKIPPED, error: CONSENT_SKIP });
      else if (WINBACK_KINDS.includes(kind) && r.guest.marketingOptOutAt) rows.push({ ...base, status: S.SKIPPED, error: OPTOUT_SKIP });
      else if (!(await this.template(kind, t.channel, r.propertyId, lang))) rows.push({ ...base, status: S.SKIPPED, error: `Chưa bật mẫu ${kind} cho kênh ${t.channel}` });
      else rows.push({ ...base, status: S.QUEUED, scheduledFor: inSendingWindow(t.channel, now) });
    }
    if (!rows.length) return { queued: 0, skipped: 0 };
    await this.prisma.guestMessage.createMany({ data: rows, skipDuplicates: true });
    return { queued: rows.filter((x) => x.status === S.QUEUED).length, skipped: rows.filter((x) => x.status === S.SKIPPED).length };
  }

  // ------------------------------------------------------------ gửi

  async dispatch(now = new Date(), propertyId?: string) {
    const due = await this.prisma.guestMessage.findMany({
      where: { status: S.QUEUED, scheduledFor: { lte: now }, ...(propertyId ? { propertyId } : {}) },
      include: { reservation: { include: { guest: true, property: true, survey: true, prearrival: true, rooms: { take: 1, include: { room: { include: { roomType: true } } } } } } },
      orderBy: { scheduledFor: 'asc' },
      take: 100,
    });
    let sent = 0;
    let failed = 0;
    for (const m of due) {
      const r = m.reservation;
      const vars: TemplateVars = {
        guest_name: r.guest.fullName,
        property_name: r.property.name,
        reservation_code: r.code,
        check_in: dmy(r.checkIn),
        check_out: dmy(r.checkOut),
        nights: String(nightsBetween(fromDbDate(r.checkIn), fromDbDate(r.checkOut)).length),
        room_type: r.rooms[0]?.room.roomType.name ?? '',
        // Quy chuẩn thương hiệu: một số chung +84 792 932 666; số cũ 0972 932 666 in nhầm không bao giờ gửi khách
        hotline: brandPhone(process.env.GUEST_HOTLINE),
        survey_url: r.survey ? `${publicWeb()}/survey/${r.survey.token}` : '',
      };
      // Phase 167–168: biến riêng của tin nhận phòng trước / mời quay lại; thiếu dữ liệu thì không gửi
      let blocked: string | null = null;
      if (m.kind === K.PREARRIVAL_CHECKIN) {
        if (!r.prearrival || r.prearrival.expiresAt < now || r.status !== ReservationStatus.CONFIRMED) blocked = 'Liên kết nhận phòng trước không còn dùng được';
        else vars.checkin_url = prearrivalUrl(r.prearrival.token);
      } else if (WINBACK_KINDS.includes(m.kind)) {
        const offer = await this.prisma.winbackOffer.findUnique({ where: { code: m.milestone }, include: { promotion: { select: { name: true } } } });
        if (!offer || offer.status !== 'ISSUED') blocked = 'Mã mời quay lại đã dùng, hết hạn hoặc bị thu hồi';
        else if (!r.guest.consentAt || r.guest.marketingOptOutAt) blocked = r.guest.marketingOptOutAt ? OPTOUT_SKIP : CONSENT_SKIP;
        else Object.assign(vars, { promo_code: offer.code, promo_expires: dmy(offer.validUntil), promo_name: offer.promotion.name });
      }
      const tpl = await this.template(m.kind, m.channel, m.propertyId, m.language);
      let res: SendResult;
      if (blocked) res = { ok: false, error: blocked, permanent: true };
      else if (!tpl || !m.recipient) res = { ok: false, error: tpl ? 'Thiếu người nhận' : 'Mẫu tin đã bị tắt', permanent: true };
      else if (m.channel === C.ZNS) res = await this.zns.send(m.recipient, tpl.providerTemplate!, vars, m.id);
      else if (m.channel === C.WHATSAPP) res = await this.whatsapp.send(m.recipient, tpl.providerTemplate!, tpl.language, vars);
      else res = await this.email.send(m.recipient, stripDeepLinks(render(tpl.subject!, vars)), stripDeepLinks(render(tpl.body!, vars)));
      const attempts = m.attempts + 1;
      const data: Prisma.GuestMessageUpdateManyMutationInput = res.ok
        ? { status: S.SENT, sentAt: new Date(), providerId: res.providerId ?? null, error: null, attempts }
        : res.permanent || attempts >= MAX_ATTEMPTS
          ? { status: S.FAILED, error: res.error?.slice(0, 500), attempts }
          : { error: res.error?.slice(0, 500), attempts, scheduledFor: new Date(now.getTime() + 15 * 60_000 * attempts) };
      await this.prisma.guestMessage.updateMany({ where: { id: m.id, status: S.QUEUED }, data });
      if (res.ok) sent++;
      else if (data.status === S.FAILED) failed++;
    }
    return { sent, failed };
  }

  // ------------------------------------------------------------ hộp thư đi (nhân viên)

  async outbox(propertyId: string, status?: S, kind?: K) {
    const rows = await this.prisma.guestMessage.findMany({
      where: { propertyId, ...(status ? { status } : {}), ...(kind ? { kind } : {}) },
      include: { reservation: { select: { code: true, checkIn: true, checkOut: true, guest: { select: { fullName: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const counts = await this.prisma.guestMessage.groupBy({ by: ['status'], where: { propertyId }, _count: true });
    return {
      propertyId,
      channels: this.channels(),
      summary: Object.fromEntries(Object.values(S).map((s) => [s, counts.find((c) => c.status === s)?._count ?? 0])),
      items: rows.map((m) => ({
        id: m.id, kind: m.kind, channel: m.channel, status: m.status, recipient: mask(m.recipient, m.channel), language: m.language, error: m.error, attempts: m.attempts,
        scheduledFor: m.scheduledFor, sentAt: m.sentAt, createdAt: m.createdAt,
        reservationCode: m.reservation.code, guest: m.reservation.guest.fullName, checkIn: fromDbDate(m.reservation.checkIn), checkOut: fromDbDate(m.reservation.checkOut),
      })),
    };
  }

  async retry(id: string, user: AuthUser) {
    const m = await this.prisma.guestMessage.findUnique({ where: { id }, include: { reservation: { include: { guest: true } } } });
    if (!m) throw new NotFoundException('Không có tin');
    if (m.status !== S.FAILED && m.status !== S.SKIPPED) throw new ConflictException('Chỉ gửi lại tin lỗi hoặc bị bỏ qua');
    if ((m.kind === K.POST_STAY || WINBACK_KINDS.includes(m.kind)) && !m.reservation.guest.consentAt) throw new ConflictException(CONSENT_SKIP);
    if (WINBACK_KINDS.includes(m.kind) && m.reservation.guest.marketingOptOutAt) throw new ConflictException(OPTOUT_SKIP);
    if (m.error === PREARRIVAL_REPLACED) throw new ConflictException('Tin này đã được thay bằng tin liên kết nhận phòng trước');
    if (m.reservation.guest.anonymizedAt) throw new ConflictException('Khách đã được ẩn danh');
    // Lấy lại người nhận hiện tại (lễ tân có thể vừa sửa số điện thoại, email)
    const target = this.recipients(m.reservation.guest, m.language).find((t) => t.channel === m.channel);
    if (!target) throw new ConflictException('Khách không còn số điện thoại hoặc email cho kênh này');
    await this.prisma.$transaction(async (tx) => {
      await tx.guestMessage.update({ where: { id }, data: { status: S.QUEUED, recipient: target.to, attempts: 0, error: null, scheduledFor: inSendingWindow(m.channel, new Date()) } });
      await this.audit.log(tx, { actor: user.username, propertyId: m.propertyId, action: 'guest_message.retry', entity: 'guest_message', entityId: id });
    });
    await this.dispatch(new Date(), m.propertyId);
    return this.prisma.guestMessage.findUniqueOrThrow({ where: { id }, select: { id: true, status: true, error: true, scheduledFor: true, sentAt: true } });
  }

  // ------------------------------------------------------------ mẫu tin

  private assertTemplateScope(user: AuthUser, propertyId: string) {
    const ok = propertyId === '*' ? can(user, [], null) || user.roles.some((r) => r.role === Role.MANAGER && r.propertyId === null) : can(user, [Role.MANAGER], propertyId);
    if (!ok) throw new ForbiddenException(propertyId === '*' ? 'Mẫu dùng chung toàn chuỗi chỉ quản trị hoặc quản lý toàn chuỗi được sửa' : `Bạn không có quyền sửa mẫu tin của ${propertyId}`);
  }

  private validate(channel: C, t: { providerTemplate?: string | null; subject?: string | null; body?: string | null; isActive?: boolean }) {
    for (const text of [t.subject, t.body]) {
      const unknown = [...(text ?? '').matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]).filter((k) => !(TEMPLATE_VARS as readonly string[]).includes(k));
      if (unknown.length) throw new BadRequestException(`Biến không hỗ trợ: ${[...new Set(unknown)].join(', ')}. Dùng: ${TEMPLATE_VARS.join(', ')}`);
    }
    if (t.isActive) {
      if (channel === C.EMAIL && !(t.subject?.trim() && t.body?.trim())) throw new BadRequestException('Mẫu email cần tiêu đề và nội dung');
      if (channel !== C.EMAIL && !t.providerTemplate?.trim()) throw new BadRequestException(channel === C.ZNS ? 'Nhập template_id ZNS đã được Zalo duyệt' : 'Nhập tên mẫu WhatsApp đã được Meta duyệt');
    }
  }

  templates() {
    return this.prisma.messageTemplate.findMany({ orderBy: [{ propertyId: 'asc' }, { kind: 'asc' }, { channel: 'asc' }, { language: 'asc' }] });
  }

  async updateTemplate(id: string, dto: TemplateDto, user: AuthUser) {
    const t = await this.prisma.messageTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không có mẫu tin');
    this.assertTemplateScope(user, t.propertyId);
    const next = { providerTemplate: dto.providerTemplate ?? t.providerTemplate, subject: dto.subject ?? t.subject, body: dto.body ?? t.body, isActive: dto.isActive ?? t.isActive };
    this.validate(t.channel, next);
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.messageTemplate.update({ where: { id }, data: { ...next, updatedBy: user.username } });
      await this.audit.log(tx, { actor: user.username, propertyId: t.propertyId === '*' ? undefined : t.propertyId, action: 'message_template.update', entity: 'message_template', entityId: id, before: t, after: out });
      return out;
    });
  }

  async createTemplate(dto: CreateTemplateDto, user: AuthUser) {
    this.assertTemplateScope(user, dto.propertyId);
    if (dto.propertyId !== '*' && !(await this.prisma.property.findUnique({ where: { id: dto.propertyId } }))) throw new NotFoundException('Không có cơ sở');
    const data = { kind: dto.kind, channel: dto.channel, language: dto.language, propertyId: dto.propertyId, providerTemplate: dto.providerTemplate ?? null, subject: dto.subject ?? null, body: dto.body ?? null, isActive: dto.isActive ?? true };
    this.validate(dto.channel, data);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const out = await tx.messageTemplate.create({ data: { ...data, updatedBy: user.username } });
        await this.audit.log(tx, { actor: user.username, propertyId: dto.propertyId === '*' ? undefined : dto.propertyId, action: 'message_template.create', entity: 'message_template', entityId: out.id, after: out });
        return out;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Đã có mẫu cùng loại, kênh, ngôn ngữ cho phạm vi này');
      throw e;
    }
  }

  // ------------------------------------------------------------ khảo sát sau lưu trú

  private async surveyByToken(token: string) {
    if (!/^[a-f0-9]{24}$/.test(token)) throw new NotFoundException('Liên kết khảo sát không hợp lệ');
    const s = await this.prisma.staySurvey.findUnique({ where: { token }, include: { reservation: { select: { code: true, checkIn: true, checkOut: true, property: { select: { id: true, name: true } }, guest: { select: { nationality: true } } } } } });
    if (!s) throw new NotFoundException('Liên kết khảo sát không hợp lệ');
    return s;
  }

  async surveyView(token: string) {
    const s = await this.surveyByToken(token);
    return {
      property: s.reservation.property,
      stay: { checkIn: fromDbDate(s.reservation.checkIn), checkOut: fromDbDate(s.reservation.checkOut) },
      language: this.language({ nationality: s.reservation.guest.nationality, phone: null }),
      expired: s.expiresAt < new Date(),
      submitted: !!s.submittedAt,
    };
  }

  async surveySubmit(token: string, dto: SurveyDto) {
    const s = await this.surveyByToken(token);
    if (s.submittedAt) throw new ConflictException('Quý khách đã gửi khảo sát này. Cảm ơn quý khách!');
    if (s.expiresAt < new Date()) throw new GoneException('Khảo sát đã hết hạn');
    if (!(await this.redis.rateLimit(`survey:${token}`, 10, 600))) throw new ConflictException('Thử lại sau ít phút');
    const needsAttention = dto.rating < 4 || (dto.recommend !== undefined && dto.recommend <= 6);
    const submittedAt = new Date();
    const n = await this.prisma.$transaction(async (tx) => {
      const c = await tx.staySurvey.updateMany({ where: { id: s.id, submittedAt: null }, data: { rating: dto.rating, recommend: dto.recommend ?? null, comment: dto.comment?.trim() || null, submittedAt, needsAttention } });
      // Phase 142: khảo sát vào trung tâm danh tiếng (gắn đặt phòng); điểm thấp mở việc khôi phục 30 phút
      if (c.count) await recordSurveyReviewTx(tx, { id: s.id, propertyId: s.propertyId, reservationId: s.reservationId, rating: dto.rating, comment: dto.comment?.trim() || null, submittedAt });
      return c;
    });
    if (!n.count) throw new ConflictException('Quý khách đã gửi khảo sát này. Cảm ơn quý khách!');
    if (needsAttention) {
      // Phase 30: điểm thấp → báo riêng cho quản lý (realtime, nhật ký, webhook nếu cấu hình), không mời đánh giá công khai
      this.rt.emit([`property:${s.propertyId}`], 'guest.alert', { kind: 'survey', id: s.id, rating: dto.rating, recommend: dto.recommend ?? null, reservationCode: s.reservation.code });
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: 'guest', propertyId: s.propertyId, action: 'survey.escalated', entity: 'stay_survey', entityId: s.id, after: { rating: dto.rating, recommend: dto.recommend ?? null, reservation: s.reservation.code } }));
      void escalateLowScore(this.hooks, { propertyId: s.propertyId, property: s.reservation.property.name, reservationCode: s.reservation.code, rating: dto.rating, recommend: dto.recommend ?? null });
      return { thanks: true, needsAttention };
    }
    // điểm cao (4–5 sao và sẵn lòng giới thiệu 9–10 nếu có trả lời) → mời để lại đánh giá công khai
    const promoter = dto.rating >= 4 && (dto.recommend === undefined || dto.recommend >= 9);
    const links = promoter ? reviewLinks((await this.prisma.property.findUnique({ where: { id: s.propertyId }, select: { reviewLinks: true } }))?.reviewLinks) : [];
    return { thanks: true, needsAttention, reviewLinks: links };
  }

  async surveys(propertyId: string, from: string, to: string, attentionOnly: boolean) {
    if (from > to) throw new BadRequestException('Khoảng ngày không hợp lệ');
    const range = { gte: new Date(new Date(`${from}T00:00:00Z`).getTime() - TZ_MS), lt: new Date(new Date(`${addDays(to, 1)}T00:00:00Z`).getTime() - TZ_MS) };
    const [rows, sent] = await Promise.all([
      this.prisma.staySurvey.findMany({ where: { propertyId, submittedAt: range }, include: { reservation: { select: { code: true, checkOut: true, guest: { select: { fullName: true, nationality: true } } } } }, orderBy: { submittedAt: 'desc' } }),
      this.prisma.guestMessage.count({ where: { propertyId, kind: K.POST_STAY, status: S.SENT, sentAt: range } }),
    ]);
    const rated = rows.filter((r) => r.rating !== null);
    const recs = rows.filter((r) => r.recommend !== null).map((r) => r.recommend!);
    const nps = recs.length ? Math.round(((recs.filter((x) => x >= 9).length - recs.filter((x) => x <= 6).length) * 100) / recs.length) : null;
    const items = (attentionOnly ? rows.filter((r) => r.needsAttention && !r.handledAt) : rows).map((r) => ({
      id: r.id, submittedAt: r.submittedAt, rating: r.rating, recommend: r.recommend, comment: r.comment, needsAttention: r.needsAttention, handledAt: r.handledAt, handledBy: r.handledBy, handleNote: r.handleNote,
      reservationCode: r.reservation.code, checkOut: fromDbDate(r.reservation.checkOut), guest: r.reservation.guest.fullName, nationality: r.reservation.guest.nationality,
    }));
    return {
      propertyId, from, to,
      summary: { invitationsSent: sent, responses: rows.length, average: rated.length ? Math.round((rated.reduce((a, r) => a + r.rating!, 0) / rated.length) * 10) / 10 : null, nps, unhandled: rows.filter((r) => r.needsAttention && !r.handledAt).length },
      items,
    };
  }

  async getReviewLinks(propertyId: string) {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { reviewLinks: true } });
    return (p?.reviewLinks as Record<string, string> | null) ?? {};
  }

  async setReviewLinks(propertyId: string, dto: Record<string, string | undefined>, user: AuthUser) {
    const links = Object.fromEntries(Object.entries(dto).filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => [k, v!.trim()]));
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.property.findUniqueOrThrow({ where: { id: propertyId }, select: { reviewLinks: true } });
      await tx.property.update({ where: { id: propertyId }, data: { reviewLinks: links } });
      await this.audit.log(tx, { actor: user.username, propertyId, action: 'property.review_links', entity: 'property', entityId: propertyId, before: before.reviewLinks, after: links });
      return links;
    });
  }

  async handleSurvey(id: string, note: string, user: AuthUser) {
    const s = await this.prisma.staySurvey.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không có khảo sát');
    if (!s.needsAttention) throw new ConflictException('Khảo sát này không cần xử lý');
    if (s.handledAt) throw new ConflictException('Khảo sát đã được xử lý');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.staySurvey.update({ where: { id }, data: { handledAt: new Date(), handledBy: user.username, handleNote: note.trim() } });
      // Phase 142: việc khôi phục của khảo sát này đóng cùng (cần ghi cách xử lý từ 10 ký tự)
      if (note.trim().length >= 10) await tx.guestReview.updateMany({ where: { surveyId: id, recoveryStatus: { in: ['UNANSWERED', 'OUTREACH_SENT'] } }, data: { recoveryStatus: 'RESOLVED', resolvedAt: new Date(), resolvedBy: user.username, resolutionNote: note.trim() } });
      await this.audit.log(tx, { actor: user.username, propertyId: s.propertyId, action: 'stay_survey.handle', entity: 'stay_survey', entityId: id, after: { note } });
      return out;
    });
  }
}

/** Liên kết đánh giá công khai hợp lệ (https) từ cấu hình cơ sở: { google, tripadvisor, booking, ... } */
export function reviewLinks(v: unknown): { name: string; url: string }[] {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return [];
  return Object.entries(v as Record<string, unknown>)
    .filter(([, u]) => typeof u === 'string' && /^https:\/\/[^\s"<>]{4,300}$/.test(u))
    .slice(0, 5)
    .map(([name, url]) => ({ name, url: url as string }));
}

/** Gửi cảnh báo điểm thấp tới kênh quản lý (GUEST_ALERT_WEBHOOK_URL), không chặn khách nếu lỗi */
async function escalateLowScore(hooks: OutboundWebhookService | undefined, p: { propertyId: string; property: string; reservationCode: string; rating: number; recommend: number | null }) {
  const url = process.env.GUEST_ALERT_WEBHOOK_URL;
  if (!url) return;
  try {
    await hooks?.enqueue('guest.low_score', url, { kind: 'SURVEY_LOW_SCORE', ...p });
  } catch {
    /* kênh cảnh báo lỗi: vẫn còn trên PMS (mục Khảo sát) */
  }
}
