import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Headers, HttpCode, HttpException, HttpStatus, Injectable, Ip, Logger, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ConvoChannel, Prisma, Role } from '@lc/db';
import { CONVO_STATUSES, fromDbDate, hasRooms, isStopKeyword, replyWindow, type ConvoStatus } from '@lc/shared';
import { Type } from 'class-transformer';
import { Equals, IsBoolean, IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { createHash, randomBytes } from 'crypto';
import type { Request } from 'express';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Public } from '../auth/decorators';
import { BookingService } from '../booking/booking.service';
import { AuditService } from '../common/audit.service';
import { goldenProfile } from '../guests/identity';
import { MessagingService } from '../messaging/messaging.service';
import { stripDeepLinks, toE164 } from '../messaging/render';
import { PrismaService, isUniqueViolation, type Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import { parseWhatsApp, parseZalo, sendWhatsAppText, sendZaloText, verifyWhatsApp, verifyZalo, type InboundMessage } from './channels';

const STAFF = [Role.FRONT_OFFICE, Role.MANAGER, Role.SALES];
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

export class ReplyDto {
  @IsString() @Length(1, 2000) text!: string;
}
export class LinkDto {
  @IsUUID() guestId!: string;
}
export class StatusDto {
  @IsIn(CONVO_STATUSES) status!: ConvoStatus;
}
export class AssignDto {
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string | null;
  @IsOptional() @IsBoolean() toMe?: boolean;
}
export class WebStartDto {
  @IsString() @MaxLength(40) propertyId!: string;
  @IsString() @Length(2, 80) name!: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(120) email?: string;
  @IsString() @Length(1, 2000) text!: string;
  @Type(() => Boolean) @Equals(true, { message: 'Cần đồng ý chính sách xử lý dữ liệu cá nhân để nhắn tin' }) consent!: boolean;
  @IsOptional() @IsIn(['vi', 'en']) language?: 'vi' | 'en';
}
export class WebSendDto {
  @IsString() @Length(1, 2000) text!: string;
}
export class AvailabilityQuery {
  @IsString() @MaxLength(40) propertyId!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) checkIn!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) checkOut!: string;
}

type Inbound = Omit<InboundMessage, 'channel'> & { channel: ConvoChannel; email?: string | null; propertyId?: string | null; consent?: boolean; language?: string };
/** Tin khách mới (không trùng) đã ghi: lễ tân AI (Bộ AI phần 4) đăng ký nghe để trả lời */
export type InboundListener = (e: { conversationId: string; stop: boolean }) => void;

/**
 * Phase 165: hộp thư khách hợp nhất. Tin khách nhắn Zalo OA, WhatsApp và khung chat trên trang đặt phòng về một chỗ; mỗi người một cuộc
 * trò chuyện, tự gắn hồ sơ khách khi số điện thoại / email khớp đúng một hồ sơ. Nhân viên trả lời ngay trong PMS (trong khung giờ kênh cho phép),
 * xem lịch sử ở, giá trị trọn đời của khách và phòng trống, rồi giữ phòng 15 phút kèm mã cọc (Phase 166).
 */
@Injectable()
export class GuestInboxService {
  private readonly log = new Logger('GuestInbox');
  private readonly listeners: InboundListener[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly rt: RealtimeGateway,
    private readonly messaging: MessagingService,
    private readonly booking: BookingService,
  ) {}

  // ------------------------------------------------------------ nhận tin

  /** Đăng ký nghe tin khách mới (lễ tân AI); lỗi của bên nghe không làm hỏng việc nhận tin */
  onInbound(fn: InboundListener) {
    this.listeners.push(fn);
  }

  /** Ghi một tin khách gửi. Tin trùng (kênh gửi lại webhook) bỏ qua. */
  async ingest(m: Inbound): Promise<{ conversationId: string; duplicate: boolean }> {
    const phoneE164 = toE164(m.phone ?? null);
    const out = await this.prisma.$transaction(async (tx) => {
      const c = await tx.guestConversation.upsert({
        where: { channel_externalId: { channel: m.channel, externalId: m.externalId } },
        create: {
          channel: m.channel, externalId: m.externalId, propertyId: m.propertyId ?? null, displayName: m.displayName ?? null, phoneE164, email: m.email?.trim().toLowerCase() || null,
          language: m.language ?? (phoneE164 && !phoneE164.startsWith('+84') ? 'en' : 'vi'), consentAt: m.consent ? new Date() : null,
        },
        update: {},
      });
      await tx.$queryRaw`SELECT id FROM guest_conversations WHERE id = ${c.id}::uuid FOR UPDATE`;
      try {
        await tx.guestConversationMessage.create({ data: { conversationId: c.id, direction: 'IN', body: m.text, providerMessageId: m.providerMessageId || null, status: 'RECEIVED', createdAt: m.at } });
      } catch (e) {
        if (isUniqueViolation(e)) return { c, duplicate: true, stop: false };
        throw e;
      }
      const stop = isStopKeyword(m.text);
      await tx.guestConversation.update({
        where: { id: c.id },
        data: {
          lastMessageAt: new Date(), lastInboundAt: m.at, unread: { increment: 1 }, status: 'OPEN',
          displayName: c.displayName ?? m.displayName ?? null, phoneE164: c.phoneE164 ?? phoneE164, ...(stop && !c.optOutAt ? { optOutAt: new Date() } : {}),
        },
      });
      const guestId = c.guestId ?? (await this.autoLinkTx(tx, c.id, { phoneE164: c.phoneE164 ?? phoneE164, email: c.email }));
      if (stop && guestId) await this.optOutTx(tx, guestId, 'guest-message', c.propertyId);
      return { c, duplicate: false, stop };
    });
    if (!out.duplicate) {
      await this.notify(out.c.propertyId, 'guest-inbox.message', { conversationId: out.c.id, channel: m.channel, preview: m.text.slice(0, 80) });
      for (const l of this.listeners) {
        try {
          l({ conversationId: out.c.id, stop: out.stop });
        } catch (e) {
          this.log.error(`Bên nghe tin khách lỗi: ${(e as Error).message}`);
        }
      }
    }
    return { conversationId: out.c.id, duplicate: out.duplicate };
  }

  /** Gắn tự động khi số điện thoại (hoặc email) khớp đúng một hồ sơ còn dùng; nhiều hồ sơ thì để nhân viên chọn */
  private async autoLinkTx(tx: Tx, id: string, k: { phoneE164: string | null; email: string | null }): Promise<string | null> {
    const or: Prisma.GuestWhereInput[] = [];
    if (k.phoneE164) or.push({ phoneE164: k.phoneE164 });
    if (k.email) or.push({ emailNorm: k.email.trim().toLowerCase() });
    if (!or.length) return null;
    const found = await tx.guest.findMany({ where: { OR: or, mergedIntoId: null, anonymizedAt: null }, select: { id: true }, take: 2 });
    if (found.length !== 1) return null;
    await tx.guestConversation.update({ where: { id }, data: { guestId: found[0].id, linkedBy: 'auto', linkedAt: new Date() } });
    return found[0].id;
  }

  private async optOutTx(tx: Tx, guestId: string, actor: string, propertyId: string | null) {
    const g = await tx.guest.findUnique({ where: { id: guestId }, select: { marketingOptOutAt: true } });
    if (!g || g.marketingOptOutAt) return;
    await tx.guest.update({ where: { id: guestId }, data: { marketingOptOutAt: new Date() } });
    await this.audit.log(tx, { actor, propertyId: propertyId ?? undefined, action: 'guest.marketing_opt_out', entity: 'guest', entityId: guestId, after: { source: actor === 'guest-message' ? 'Khách nhắn ngừng nhận tin' : 'Nhân viên đánh dấu' } });
  }

  private async notify(propertyId: string | null, event: string, payload: unknown) {
    const rooms = propertyId ? [`property:${propertyId}`] : (await this.prisma.property.findMany({ where: { status: { in: ['ACTIVE', 'SETUP'] } }, select: { id: true, kind: true } })).filter((p) => hasRooms(p.kind)).map((p) => `property:${p.id}`);
    if (rooms.length) this.rt.emit(rooms, event, payload);
  }

  // ------------------------------------------------------------ nhân viên

  /** Cuộc trò chuyện chưa phân cơ sở: ai có quyền hộp thư ở cơ sở nào cũng thấy; đã phân: chỉ người có quyền tại cơ sở đó */
  private can(u: AuthUser, propertyId: string | null) {
    return hasPerm(u, 'FO.INBOX', propertyId);
  }

  private async load(u: AuthUser, id: string) {
    const c = await this.prisma.guestConversation.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không có cuộc trò chuyện');
    if (!this.can(u, c.propertyId)) throw new ForbiddenException('Bạn chưa được cấp quyền hộp thư khách tại cơ sở này (FO.INBOX)');
    return c;
  }

  async list(u: AuthUser, q: { status?: string; propertyId?: string; mine?: string }) {
    const status = CONVO_STATUSES.includes(q.status as ConvoStatus) ? q.status : undefined;
    const rows = await this.prisma.guestConversation.findMany({
      where: { ...(status ? { status } : { status: { not: 'CLOSED' } }), ...(q.propertyId ? { OR: [{ propertyId: q.propertyId }, { propertyId: null }] } : {}), ...(q.mine === '1' ? { assignedTo: u.username } : {}) },
      orderBy: { lastMessageAt: 'desc' },
      take: 200,
      include: {
        guest: { select: { id: true, fullName: true, vip: true, blacklisted: true } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { direction: true, body: true, createdAt: true, sentBy: true } },
        softHolds: { where: { status: 'ACTIVE' }, select: { id: true, expiresAt: true } },
      },
    });
    const now = new Date();
    const visible = rows.filter((c) => this.can(u, c.propertyId));
    const counts = await this.prisma.guestConversation.groupBy({ by: ['status'], _count: true, where: q.propertyId ? { OR: [{ propertyId: q.propertyId }, { propertyId: null }] } : {} });
    return {
      counts: Object.fromEntries(CONVO_STATUSES.map((s) => [s, counts.find((x) => x.status === s)?._count ?? 0])),
      conversations: visible.map((c) => ({
        id: c.id, channel: c.channel, status: c.status, propertyId: c.propertyId, displayName: c.displayName, phone: c.phoneE164, unread: c.unread, assignedTo: c.assignedTo,
        lastMessageAt: c.lastMessageAt, last: c.messages[0] ?? null, guest: c.guest, optOut: !!c.optOutAt, activeHold: c.softHolds[0]?.expiresAt ?? null,
        aiMode: c.aiMode, aiModeBy: c.aiModeBy, aiHandoffAt: c.aiHandoffAt,
        window: replyWindow(c.channel, c.lastInboundAt, now),
      })),
    };
  }

  async view(u: AuthUser, id: string) {
    const c = await this.load(u, id);
    if (c.unread) await this.prisma.guestConversation.update({ where: { id }, data: { unread: 0 } });
    const [messages, holds, guest] = await Promise.all([
      this.prisma.guestConversationMessage.findMany({ where: { conversationId: id }, orderBy: { createdAt: 'asc' }, take: 300 }),
      this.prisma.softHold.findMany({ where: { conversationId: id }, orderBy: { createdAt: 'desc' }, take: 20, include: { reservation: { select: { code: true, status: true, checkIn: true, checkOut: true, propertyId: true } } } }),
      c.guestId ? this.prisma.guest.findUnique({ where: { id: c.guestId }, select: { id: true, fullName: true, phone: true, email: true, nationality: true, vip: true, blacklisted: true, blacklistReason: true, marketingOptOutAt: true, consentAt: true, mergedIntoId: true } }) : null,
    ]);
    const profile = guest ? await goldenProfile(this.prisma, guest.id) : null;
    const upcoming = guest
      ? await this.prisma.reservation.findMany({ where: { guestId: guest.id, status: { in: ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN'] } }, orderBy: { checkIn: 'asc' }, take: 5, select: { id: true, code: true, status: true, checkIn: true, checkOut: true, propertyId: true, property: { select: { shortName: true, name: true } } } })
      : [];
    const candidates = guest ? [] : await this.candidates(c);
    return {
      conversation: { ...c, window: replyWindow(c.channel, c.lastInboundAt) },
      messages,
      guest: guest ? { ...guest, profile, upcoming: upcoming.map((r) => ({ ...r, checkIn: fromDbDate(r.checkIn), checkOut: fromDbDate(r.checkOut), property: r.property.shortName ?? r.property.name })) } : null,
      candidates,
      holds: holds.map((h) => ({ id: h.id, status: h.status, deposit: h.deposit, total: h.total, expiresAt: h.expiresAt, paymentRef: h.paymentRef, reservation: { ...h.reservation, checkIn: fromDbDate(h.reservation.checkIn), checkOut: fromDbDate(h.reservation.checkOut) } })),
    };
  }

  /** Gợi ý hồ sơ để gắn tay: cùng số điện thoại / email (kể cả nhiều hồ sơ), hoặc trùng tên hiển thị */
  private async candidates(c: { phoneE164: string | null; email: string | null; displayName: string | null }) {
    const or: Prisma.GuestWhereInput[] = [];
    if (c.phoneE164) or.push({ phoneE164: c.phoneE164 });
    if (c.email) or.push({ emailNorm: c.email });
    if (c.displayName && c.displayName.trim().length >= 4) or.push({ fullName: { contains: c.displayName.trim(), mode: 'insensitive' } });
    if (!or.length) return [];
    const rows = await this.prisma.guest.findMany({ where: { OR: or, mergedIntoId: null, anonymizedAt: null }, take: 6, select: { id: true, fullName: true, phone: true, email: true, nationality: true, vip: true, _count: { select: { reservations: true } } } });
    return rows.map((g) => ({ id: g.id, fullName: g.fullName, phone: g.phone, email: g.email, nationality: g.nationality, vip: g.vip, reservations: g._count.reservations }));
  }

  /** Trả lời khách qua đúng kênh. Ngoài khung giờ kênh cho phép (Zalo 48 giờ, WhatsApp 24 giờ) thì chặn trước khi gọi kênh. */
  async reply(u: AuthUser, id: string, text: string) {
    const c = await this.load(u, id);
    return this.sendOut(c, text.trim(), u.username);
  }

  /**
   * Gửi một tin đi (dùng chung cho trả lời tay, tin giữ phòng / mã cọc và lễ tân AI).
   * Nhân viên gửi (người gửi không bắt đầu bằng "ai:") thì cuộc trò chuyện chuyển sang nhân viên: AI thôi trả lời.
   * assign: false = không nhận cuộc trò chuyện về người gửi (tin của AI).
   */
  async sendOut(c: { id: string; channel: ConvoChannel; externalId: string; phoneE164: string | null; lastInboundAt: Date | null; propertyId: string | null; assignedTo: string | null }, text: string, actor: string, opts: { assign?: boolean } = {}) {
    if (!text) throw new BadRequestException('Nhập nội dung tin');
    text = stripDeepLinks(text); // không lộ đường dẫn màn hình nhân viên ra ngoài (Phase 42)
    const w = replyWindow(c.channel, c.lastInboundAt);
    if (c.channel !== 'WEBCHAT' && !w.open) throw new ConflictException({ statusCode: 409, code: 'INBOX_WINDOW_CLOSED', message: `Đã quá ${c.channel === 'ZALO' ? '48' : '24'} giờ từ tin cuối của khách: kênh không cho nhắn tự do. Gọi điện cho khách hoặc chờ khách nhắn lại.` });
    const res = c.channel === 'ZALO' ? await sendZaloText(this.messaging.zns, c.externalId, text) : c.channel === 'WHATSAPP' ? await sendWhatsAppText(c.phoneE164 ?? '+' + c.externalId, text) : { ok: true as const, providerId: undefined, error: undefined };
    const msg = await this.prisma.$transaction(async (tx) => {
      const m = await tx.guestConversationMessage.create({ data: { conversationId: c.id, direction: 'OUT', body: text, providerMessageId: res.providerId ?? null, status: res.ok ? 'SENT' : 'FAILED', error: res.ok ? null : (res.error ?? 'Gửi lỗi').slice(0, 500), sentBy: actor } });
      const human = !actor.startsWith('ai:');
      await tx.guestConversation.update({ where: { id: c.id }, data: { lastMessageAt: new Date(), ...(res.ok ? { status: 'WAITING', unread: 0 } : {}), assignedTo: opts.assign === false ? c.assignedTo : (c.assignedTo ?? actor), ...(human ? { aiMode: 'HUMAN', aiModeBy: actor } : {}) } });
      return m;
    });
    if (!res.ok) throw new HttpException({ statusCode: 502, code: 'INBOX_SEND_FAILED', message: `Gửi không được: ${res.error ?? 'lỗi kênh'}. Tin đã lưu lại với trạng thái lỗi.`, messageId: msg.id }, HttpStatus.BAD_GATEWAY);
    return msg;
  }

  async note(u: AuthUser, id: string, text: string) {
    const c = await this.load(u, id);
    return this.prisma.guestConversationMessage.create({ data: { conversationId: c.id, direction: 'NOTE', body: text.trim(), status: 'NOTE', sentBy: u.username } });
  }

  async link(u: AuthUser, id: string, guestId: string) {
    const c = await this.load(u, id);
    let g = await this.prisma.guest.findUnique({ where: { id: guestId }, select: { id: true, fullName: true, mergedIntoId: true, anonymizedAt: true } });
    if (g?.mergedIntoId) g = await this.prisma.guest.findUnique({ where: { id: g.mergedIntoId }, select: { id: true, fullName: true, mergedIntoId: true, anonymizedAt: true } });
    if (!g) throw new NotFoundException('Không có hồ sơ khách');
    if (g.anonymizedAt) throw new ConflictException('Hồ sơ khách đã được ẩn danh');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.guestConversation.update({ where: { id }, data: { guestId: g.id, linkedBy: u.username, linkedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId ?? undefined, action: 'guest_inbox.link', entity: 'guest_conversation', entityId: id, before: { guestId: c.guestId }, after: { guestId: g.id, guest: g.fullName } });
      if (c.optOutAt) await this.optOutTx(tx, g.id, 'guest-message', c.propertyId);
      return r;
    });
  }

  async unlink(u: AuthUser, id: string) {
    const c = await this.load(u, id);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.guestConversation.update({ where: { id }, data: { guestId: null, linkedBy: null, linkedAt: null } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId ?? undefined, action: 'guest_inbox.unlink', entity: 'guest_conversation', entityId: id, before: { guestId: c.guestId } });
      return r;
    });
  }

  async setStatus(u: AuthUser, id: string, status: ConvoStatus) {
    await this.load(u, id);
    // Đánh dấu xong: lần sau khách nhắn, cuộc trò chuyện theo lại công tắc lễ tân AI của cơ sở
    return this.prisma.guestConversation.update({ where: { id }, data: { status, ...(status === 'CLOSED' ? { unread: 0, aiMode: 'HUMAN', aiModeBy: null } : {}) } });
  }

  async assign(u: AuthUser, id: string, dto: AssignDto) {
    const c = await this.load(u, id);
    const data: Prisma.GuestConversationUpdateInput = {};
    if (dto.propertyId !== undefined) {
      if (dto.propertyId !== null) {
        const p = await this.prisma.property.findUnique({ where: { id: dto.propertyId }, select: { kind: true } });
        if (!p || !hasRooms(p.kind)) throw new BadRequestException('Không có cơ sở lưu trú này');
        if (!this.can(u, dto.propertyId)) throw new ForbiddenException('Bạn chưa có quyền hộp thư khách tại cơ sở được chọn');
      }
      data.propertyId = dto.propertyId;
    }
    if (dto.toMe !== undefined) data.assignedTo = dto.toMe ? u.username : null;
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.guestConversation.update({ where: { id }, data });
      await this.audit.log(tx, { actor: u.username, propertyId: (dto.propertyId ?? c.propertyId) ?? undefined, action: 'guest_inbox.assign', entity: 'guest_conversation', entityId: id, before: { propertyId: c.propertyId, assignedTo: c.assignedTo }, after: { propertyId: r.propertyId, assignedTo: r.assignedTo } });
      return r;
    });
  }

  /** Phòng trống và giá công bố cho khoảng ngày khách hỏi (cùng nguồn với trang đặt phòng) */
  async availability(u: AuthUser, id: string, q: AvailabilityQuery) {
    await this.load(u, id);
    if (!this.can(u, q.propertyId)) throw new ForbiddenException('Bạn chưa có quyền hộp thư khách tại cơ sở này');
    if (q.checkOut <= q.checkIn) throw new BadRequestException('Ngày đi phải sau ngày đến');
    const types = await this.booking.availability(q.propertyId, q.checkIn, q.checkOut);
    return types.map(({ images: _i, ...t }) => t);
  }

  async optOut(u: AuthUser, id: string) {
    const c = await this.load(u, id);
    if (!c.guestId) throw new ConflictException('Gắn hồ sơ khách trước khi đánh dấu ngừng nhận tin');
    await this.prisma.$transaction(async (tx) => {
      await tx.guestConversation.update({ where: { id }, data: { optOutAt: c.optOutAt ?? new Date() } });
      await this.optOutTx(tx, c.guestId!, u.username, c.propertyId);
    });
    return { ok: true };
  }

  // ------------------------------------------------------------ chat web (khách, không đăng nhập)

  private async webLimit(key: string, limit: number) {
    const ok = await this.redis.rateLimit(`webchat:${key}`, limit, 60).catch(() => true);
    if (!ok) throw new HttpException({ statusCode: 429, message: 'Quý khách nhắn nhanh quá, vui lòng thử lại sau ít phút' }, HttpStatus.TOO_MANY_REQUESTS);
  }

  async webStart(ip: string, dto: WebStartDto) {
    await this.webLimit(`start:${ip}`, +(process.env.WEBCHAT_START_LIMIT ?? 5));
    const p = await this.prisma.property.findUnique({ where: { id: dto.propertyId }, select: { id: true, kind: true, status: true } });
    if (!p || !hasRooms(p.kind) || p.status !== 'ACTIVE') throw new NotFoundException('Không có cơ sở này');
    const phone = dto.phone?.trim() || null;
    if (phone && !toE164(phone)) throw new BadRequestException('Số điện thoại chưa đúng (số nước ngoài ghi kèm mã nước, vd +44…)');
    const token = randomBytes(24).toString('base64url');
    const r = await this.ingest({ channel: 'WEBCHAT', externalId: sha(token).slice(0, 40), propertyId: p.id, displayName: dto.name.trim(), phone, email: dto.email ?? null, text: dto.text.trim(), providerMessageId: '', at: new Date(), consent: true, language: dto.language });
    return { token, conversationId: r.conversationId };
  }

  private async byToken(token: string) {
    if (!TOKEN_RE.test(token)) throw new NotFoundException('Phiên chat không hợp lệ');
    const c = await this.prisma.guestConversation.findUnique({ where: { channel_externalId: { channel: 'WEBCHAT', externalId: sha(token).slice(0, 40) } } });
    if (!c) throw new NotFoundException('Phiên chat không hợp lệ');
    if (c.lastMessageAt.getTime() < Date.now() - 30 * 86_400_000) throw new NotFoundException('Phiên chat đã đóng, vui lòng mở phiên mới');
    return c;
  }

  async webGet(token: string) {
    const c = await this.byToken(token);
    await this.webLimit(`get:${c.id}`, 60);
    const [messages, property] = await Promise.all([
      this.prisma.guestConversationMessage.findMany({ where: { conversationId: c.id, direction: { in: ['IN', 'OUT'] }, status: { not: 'FAILED' } }, orderBy: { createdAt: 'asc' }, take: 200, select: { id: true, direction: true, body: true, createdAt: true } }),
      c.propertyId ? this.prisma.property.findUnique({ where: { id: c.propertyId }, select: { id: true, name: true } }) : null,
    ]);
    return { property, status: c.status, language: c.language, messages: messages.map((m) => ({ ...m, mine: m.direction === 'IN' })) };
  }

  async webSend(ip: string, token: string, text: string) {
    const c = await this.byToken(token);
    await this.webLimit(`send:${ip}`, +(process.env.WEBCHAT_SEND_LIMIT ?? 20));
    await this.ingest({ channel: 'WEBCHAT', externalId: c.externalId, text: text.trim(), providerMessageId: '', at: new Date() });
    return { ok: true };
  }
}

@Controller()
export class GuestInboxController {
  constructor(
    private readonly svc: GuestInboxService,
    private readonly redis: RedisService,
  ) {}

  /** Giới hạn webhook theo IP như webhook ngân hàng */
  private async limit(ip: string) {
    const ok = await this.redis.rateLimit(`webhook:${ip}`, +(process.env.WEBHOOK_RATE_LIMIT ?? 120), 60).catch(() => true);
    if (!ok) throw new HttpException({ statusCode: 429, message: 'Quá nhiều yêu cầu webhook' }, HttpStatus.TOO_MANY_REQUESTS);
  }

  /** Webhook Zalo OA: https://<api>/api/webhooks/zalo-oa, khoá bí mật OA đặt ở ZALO_OA_SECRET_KEY */
  @Public()
  @Post('webhooks/zalo-oa')
  @HttpCode(200)
  async zalo(@Ip() ip: string, @Req() req: RawBodyRequest<Request>, @Body() body: Record<string, unknown>, @Headers('x-zevent-signature') sig?: string) {
    await this.limit(ip);
    body ??= {}; // gọi không có thân: không để rơi vào lỗi 500
    const cfg = { appId: process.env.ZALO_APP_ID, secret: process.env.ZALO_OA_SECRET_KEY };
    if (!cfg.secret || !cfg.appId) throw new ServiceUnavailableException('Chưa cấu hình webhook Zalo OA (ZALO_APP_ID, ZALO_OA_SECRET_KEY)');
    if (!verifyZalo(sig, req.rawBody ?? Buffer.from(JSON.stringify(body)), body as { app_id?: string; timestamp?: string }, cfg)) throw new UnauthorizedException('Sai chữ ký webhook');
    const m = parseZalo(body);
    if (!m) return { ok: true, ignored: true };
    const r = await this.svc.ingest(m);
    return { ok: true, duplicate: r.duplicate };
  }

  /** Meta gọi GET để xác minh URL webhook (hub.verify_token = WHATSAPP_VERIFY_TOKEN) */
  @Public()
  @Get('webhooks/whatsapp')
  verifyWa(@Query('hub.mode') mode?: string, @Query('hub.verify_token') token?: string, @Query('hub.challenge') challenge?: string) {
    const want = process.env.WHATSAPP_VERIFY_TOKEN;
    if (!want || mode !== 'subscribe' || token !== want || !challenge) throw new UnauthorizedException('Sai mã xác minh');
    return challenge;
  }

  /** Webhook WhatsApp Cloud API: https://<api>/api/webhooks/whatsapp, chữ ký X-Hub-Signature-256 bằng WHATSAPP_APP_SECRET */
  @Public()
  @Post('webhooks/whatsapp')
  @HttpCode(200)
  async whatsapp(@Ip() ip: string, @Req() req: RawBodyRequest<Request>, @Body() body: Record<string, unknown>, @Headers('x-hub-signature-256') sig?: string) {
    await this.limit(ip);
    body ??= {};
    const secret = process.env.WHATSAPP_APP_SECRET;
    if (!secret) throw new ServiceUnavailableException('Chưa cấu hình webhook WhatsApp (WHATSAPP_APP_SECRET)');
    if (!verifyWhatsApp(sig, req.rawBody ?? Buffer.from(JSON.stringify(body)), secret)) throw new UnauthorizedException('Sai chữ ký webhook');
    let n = 0;
    for (const m of parseWhatsApp(body)) if (!(await this.svc.ingest(m)).duplicate) n++;
    return { ok: true, received: n };
  }

  @Public()
  @Post('webchat/start')
  webStart(@Ip() ip: string, @Body() dto: WebStartDto) {
    return this.svc.webStart(ip, dto);
  }

  @Public()
  @Get('webchat/:token')
  webGet(@Param('token') token: string) {
    return this.svc.webGet(token);
  }

  @Public()
  @Post('webchat/:token/messages')
  webSend(@Ip() ip: string, @Param('token') token: string, @Body() dto: WebSendDto) {
    return this.svc.webSend(ip, token, dto.text);
  }

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Get('guest-conversations')
  list(@CurrentUser() u: AuthUser, @Query('status') status?: string, @Query('propertyId') propertyId?: string, @Query('mine') mine?: string) {
    return this.svc.list(u, { status, propertyId, mine });
  }

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Get('guest-conversations/:id')
  view(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.view(u, id);
  }

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Post('guest-conversations/:id/reply')
  reply(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplyDto) {
    return this.svc.reply(u, id, dto.text);
  }

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Post('guest-conversations/:id/note')
  note(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplyDto) {
    return this.svc.note(u, id, dto.text);
  }

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Post('guest-conversations/:id/link')
  link(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: LinkDto) {
    return this.svc.link(u, id, dto.guestId);
  }

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Post('guest-conversations/:id/unlink')
  unlink(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.unlink(u, id);
  }

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Post('guest-conversations/:id/status')
  status(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto) {
    return this.svc.setStatus(u, id, dto.status);
  }

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Post('guest-conversations/:id/assign')
  assign(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDto) {
    return this.svc.assign(u, id, dto);
  }

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Get('guest-conversations/:id/availability')
  availability(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() q: AvailabilityQuery) {
    return this.svc.availability(u, id, q);
  }

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Post('guest-conversations/:id/opt-out')
  optOut(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.optOut(u, id);
  }
}
