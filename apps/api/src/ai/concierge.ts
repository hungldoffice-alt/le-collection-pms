import { BadRequestException, Body, ConflictException, Controller, Get, HttpException, Injectable, Logger, NotFoundException, OnModuleInit, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { IsIn } from 'class-validator';
import { Role } from '@lc/db';
import {
  AI_MODES,
  BRAND_PHONE,
  CONCIERGE_ACTOR,
  CONCIERGE_HISTORY,
  CONCIERGE_MAX_DAYS_AHEAD,
  CONCIERGE_MAX_NIGHTS,
  CONCIERGE_MAX_ROUNDS,
  addDays,
  conciergeDisclosure,
  conciergeHandoffText,
  conciergeSystemPrompt,
  effectiveAiMode,
  fromDbDate,
  hasRooms,
  nightsBetween,
  scrubPii,
  vnToday,
  wantsHuman,
  type AiMode,
} from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BookingService } from '../booking/booking.service';
import { AuditService } from '../common/audit.service';
import { GuestInboxService } from '../omnichannel/guest-inbox';
import { SoftHoldService } from '../omnichannel/soft-hold';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import { AiGatewayService } from './gateway.service';
import type { AiMessage, AiPart, AiToolCall, AiToolDef } from './providers';

export class AiModeDto {
  @IsIn(AI_MODES as unknown as string[]) mode: AiMode;
}

const STAFF = [Role.FRONT_OFFICE, Role.MANAGER, Role.SALES];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/;
const vnd = (v: bigint) => v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const hhmm = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(11, 16);
const intEnv = (k: string, d: number) => {
  const n = Number(process.env[k]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : d;
};

/** Lỗi công cụ trả cho AI đọc (AI nói lại với khách hoặc chuyển nhân viên) */
class ToolError extends Error {}

type Convo = NonNullable<Awaited<ReturnType<PrismaService['guestConversation']['findUnique']>>>;
interface Run {
  handoff: string | null;
  held: { code: string; sent: boolean } | null;
  tools: { name: string; ok: boolean }[];
}

/** Tài khoản giả của lễ tân AI: chỉ giữ phòng chờ cọc và gửi tin trong hộp thư của đúng cơ sở, không có quyền nào khác */
export function conciergeUser(propertyId: string): AuthUser {
  return {
    id: '00000000-0000-0000-0000-000000000000',
    username: CONCIERGE_ACTOR,
    fullName: 'Lễ tân AI',
    roles: [{ role: Role.FRONT_OFFICE, propertyId }],
    perms: [{ propertyId, codes: ['FO.INBOX', 'FO.SOFTHOLD', 'FO.RES.NEW'] }],
  };
}

/**
 * Bộ AI phần 4 (13/12/2026): lễ tân AI trên hộp thư khách (chat web; Zalo OA, WhatsApp khi có khoá và cuộc trò chuyện đã phân cơ sở).
 * - Chỉ trả lời khi cơ sở bật lễ tân AI, AI dùng được và cuộc trò chuyện đang ở chế độ AI. Nhân viên gửi tin tay thì AI dừng.
 * - Công cụ: xem phòng trống và giá công bố của đúng cơ sở, giữ phòng 15 phút kèm VietQR (SoftHoldService, tài khoản AI chỉ có
 *   FO.SOFTHOLD / FO.INBOX / FO.RES.NEW tại cơ sở đó), chuyển nhân viên. Không đọc hồ sơ khách, đặt phòng cũ hay folio.
 * - Gửi AI: tin khách đã che số điện thoại, email, số giấy tờ, số thẻ; không gửi tên khách (hệ thống tự điền khi giữ phòng).
 * - Khách xin gặp người, AI lỗi, hết giới hạn token, quá số tin mỗi giờ: chuyển nhân viên, báo khách một câu cố định.
 */
@Injectable()
export class AiConciergeService implements OnModuleInit {
  private readonly log = new Logger('AiConcierge');
  private readonly running = new Map<string, Promise<void>>();
  private readonly again = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gw: AiGatewayService,
    private readonly inbox: GuestInboxService,
    private readonly holds: SoftHoldService,
    private readonly booking: BookingService,
    private readonly rt: RealtimeGateway,
    private readonly redis: RedisService,
  ) {}

  onModuleInit() {
    this.inbox.onInbound((e) => {
      if (!e.stop) this.kick(e.conversationId);
    });
  }

  /** Lễ tân AI có chạy được ở cơ sở không (bật, có khoá, AI chưa tắt khẩn cấp) */
  async propertyState(propertyId: string | null): Promise<{ on: boolean; reason: string | null }> {
    if (!propertyId) return { on: false, reason: 'Cuộc trò chuyện chưa phân cơ sở' };
    const st = await this.gw.state(propertyId);
    const why = this.gw.unavailable(st);
    if (why) return { on: false, reason: why };
    if (!st.conciergeEnabled) return { on: false, reason: 'Lễ tân AI đang tắt ở cơ sở này (Quản trị > Trí tuệ nhân tạo)' };
    return { on: true, reason: null };
  }

  /** Đưa cuộc trò chuyện vào hàng trả lời (không chờ). Đang trả lời thì đánh dấu trả lời tiếp khi xong. */
  kick(conversationId: string) {
    if (this.running.has(conversationId)) {
      this.again.add(conversationId);
      return;
    }
    const p = (async () => {
      try {
        for (let i = 0; i < 4; i++) {
          this.again.delete(conversationId);
          await this.respondLocked(conversationId);
          if (!this.again.has(conversationId)) break;
        }
      } catch (e) {
        this.log.error(`Lễ tân AI ${conversationId}: ${(e as Error).message}`);
      } finally {
        this.running.delete(conversationId);
        this.again.delete(conversationId);
      }
    })();
    this.running.set(conversationId, p);
  }

  /** Kiểm thử: chờ mọi lượt trả lời đang chạy xong */
  async drain() {
    while (this.running.size) await Promise.all([...this.running.values()]);
  }

  /** Nhiều máy chủ API: chỉ một máy trả lời một cuộc trò chuyện một lúc (máy kia thử lại sau ít giây) */
  private async respondLocked(id: string, attempt = 0): Promise<void> {
    const unlock = await this.redis.tryLock(`ai-concierge:${id}`, 180_000).catch(() => null);
    if (!unlock) {
      if (attempt < 20) {
        await new Promise((r) => setTimeout(r, 3000));
        return this.respondLocked(id, attempt + 1);
      }
      return;
    }
    try {
      await this.respond(id);
    } finally {
      await unlock().catch(() => null);
    }
  }

  /** Tin khách cuối cùng chưa được trả lời (tin cuối IN / OUT là IN) */
  private async lastInbound(id: string) {
    const last = await this.prisma.guestConversationMessage.findFirst({ where: { conversationId: id, direction: { in: ['IN', 'OUT'] }, status: { not: 'FAILED' } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    return last?.direction === 'IN' ? last : null;
  }

  async respond(id: string): Promise<void> {
    const c = await this.prisma.guestConversation.findUnique({ where: { id } });
    if (!c || !c.propertyId || c.optOutAt || c.status === 'CLOSED') return;
    const ps = await this.propertyState(c.propertyId);
    if (effectiveAiMode(c, ps.on) !== 'AI') return;
    const pending = await this.lastInbound(id);
    if (!pending) return;
    const prop = await this.prisma.property.findUnique({ where: { id: c.propertyId }, select: { id: true, name: true, address: true, kind: true, status: true, businessDate: true } });
    if (!prop || !hasRooms(prop.kind) || prop.status !== 'ACTIVE') return;
    const lang = c.language === 'en' ? 'en' : 'vi';

    if (wantsHuman(pending.body)) return this.handoff(c, 'Khách xin gặp nhân viên', conciergeHandoffText(lang));
    const since = new Date(Date.now() - 3_600_000);
    const perHour = intEnv('CONCIERGE_MAX_REPLIES_PER_HOUR', 20);
    if ((await this.prisma.guestConversationMessage.count({ where: { conversationId: id, direction: 'OUT', sentBy: CONCIERGE_ACTOR, createdAt: { gte: since } } })) >= perHour) {
      return this.handoff(c, `AI đã trả lời ${perHour} tin trong 1 giờ`, conciergeHandoffText(lang));
    }

    // Lịch sử gần nhất: tin khách là "user" (đã che), tin khách sạn (AI hoặc nhân viên) là "assistant"
    const rows = (await this.prisma.guestConversationMessage.findMany({ where: { conversationId: id, direction: { in: ['IN', 'OUT'] }, status: { not: 'FAILED' } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: CONCIERGE_HISTORY })).reverse();
    let pii = 0;
    const turns: { role: 'user' | 'assistant'; text: string }[] = [];
    for (const m of rows) {
      const role = m.direction === 'IN' ? 'user' : 'assistant';
      let text = m.body.trim().slice(0, 2000);
      if (!text) continue;
      if (role === 'user') {
        const s = scrubPii(text);
        pii += s.hits;
        text = s.text;
      }
      const last = turns[turns.length - 1];
      if (last?.role === role) last.text = `${last.text}\n\n${text}`.slice(0, 4000);
      else turns.push({ role, text });
    }
    while (turns.length && turns[0]!.role !== 'user') turns.shift();
    if (!turns.length || turns[turns.length - 1]!.role !== 'user') return;
    const messages: AiMessage[] = turns.map((t) => (t.role === 'user' ? { role: 'user', content: [{ type: 'text', text: t.text }] } : { role: 'assistant', text: t.text, toolCalls: [] }));

    const firstAi = !(await this.prisma.guestConversationMessage.count({ where: { conversationId: id, direction: 'OUT', sentBy: CONCIERGE_ACTOR } }));
    const known = c.guestId ? await this.prisma.guest.findUnique({ where: { id: c.guestId }, select: { fullName: true } }) : null;
    const system = conciergeSystemPrompt({ today: vnToday(), businessDate: fromDbDate(prop.businessDate), property: { id: prop.id, name: prop.name, address: prop.address, phone: BRAND_PHONE }, hasGuestName: !!(known?.fullName || c.displayName?.trim()) });
    const tools = this.tools();
    const run: Run = { handoff: null, held: null, tools: [] };
    let answer = '';
    let rounds = 0;
    try {
      for (;;) {
        rounds++;
        const r = await this.gw.call({ feature: 'CONCIERGE', tier: 'fast', propertyId: prop.id, actor: `guest:${id}`, system, messages, tools, maxTokens: 4000, effort: 'medium', piiRedacted: pii });
        pii = 0;
        messages.push(r.assistant);
        if (r.text.trim()) answer = r.text.trim();
        if (!r.toolCalls.length || run.handoff) break;
        if (rounds >= CONCIERGE_MAX_ROUNDS) break;
        const parts: AiPart[] = [];
        for (const call of r.toolCalls.slice(0, 4)) parts.push(await this.runTool(c, prop, call, run));
        for (const call of r.toolCalls.slice(4)) parts.push({ type: 'tool_result', id: call.id, name: call.name, content: 'Quá nhiều công cụ trong một lượt', isError: true });
        if (rounds === CONCIERGE_MAX_ROUNDS - 1) parts.push({ type: 'text', text: 'Lượt cuối: trả lời khách ngay bằng thông tin đã có.' });
        messages.push({ role: 'user', content: parts });
      }
    } catch (e) {
      const code = e instanceof HttpException ? ((e.getResponse() as { code?: string })?.code ?? String(e.getStatus())) : 'ERROR';
      if (!(e instanceof HttpException)) this.log.error(`Lễ tân AI ${id}: ${(e as Error).message}`);
      return this.handoff(c, code === 'AI_DAILY_BUDGET_EXCEEDED' ? 'Cơ sở đã hết giới hạn AI hôm nay' : `AI không trả lời được (${code})`, run.held ? null : conciergeHandoffText(lang));
    }

    // Trong lúc AI nghĩ, nhân viên đã trả lời hoặc đổi sang nhân viên: bỏ câu trả lời của AI
    const fresh = await this.prisma.guestConversation.findUnique({ where: { id } });
    if (!fresh || effectiveAiMode(fresh, (await this.propertyState(fresh.propertyId)).on) !== 'AI') return;
    // Khách nhắn thêm trong lúc AI nghĩ: bỏ câu trả lời này, trả lời lại với đủ tin (phòng đã giữ vẫn giữ, tin mã cọc đã gửi)
    if (!run.handoff && (await this.prisma.guestConversationMessage.count({ where: { conversationId: id, direction: 'IN', createdAt: { gt: pending.createdAt } } }))) {
      this.again.add(id);
      return;
    }

    answer = answer.slice(0, 1500).trim();
    if (!answer && !run.held && !run.handoff) return this.handoff(fresh, 'AI không đưa ra câu trả lời', conciergeHandoffText(lang));
    if (!answer && run.handoff) answer = conciergeHandoffText(lang);
    if (answer || firstAi) {
      const text = firstAi ? `${conciergeDisclosure(prop.name, lang)}${answer ? `\n\n${answer}` : ''}` : answer;
      try {
        await this.inbox.sendOut(fresh, text, CONCIERGE_ACTOR, { assign: false });
      } catch (e) {
        return this.handoff(fresh, `Gửi tin AI lỗi: ${(e as Error).message}`.slice(0, 300), null);
      }
    }
    await this.audit.log(this.prisma, {
      actor: CONCIERGE_ACTOR,
      propertyId: prop.id,
      action: 'ai.concierge_reply',
      entity: 'guest_conversation',
      entityId: id,
      after: { rounds, tools: run.tools, held: run.held?.code ?? null, handoff: run.handoff },
    });
    if (run.handoff) await this.handoff(fresh, run.handoff, null);
  }

  tools(): AiToolDef[] {
    const date = (d: string) => ({ type: 'string', description: `${d} (YYYY-MM-DD)` });
    return [
      {
        name: 'check_availability',
        description: `Hạng phòng còn trống của cơ sở cho cả kỳ ở, kèm giá công bố mỗi đêm và tổng tiền (VND, đã gồm phí phục vụ và VAT). Tối đa ${CONCIERGE_MAX_NIGHTS} đêm, đặt trước tối đa ${CONCIERGE_MAX_DAYS_AHEAD} ngày.`,
        schema: { type: 'object', properties: { checkIn: date('Ngày đến'), checkOut: date('Ngày đi'), adults: { type: 'integer', description: 'Số người lớn mỗi phòng', minimum: 1, maximum: 10 } }, required: ['checkIn', 'checkOut'], additionalProperties: false },
      },
      {
        name: 'hold_room',
        description: 'Giữ một phòng 15 phút chờ cọc và tự gửi khách tin giữ phòng kèm liên kết đặt cọc VietQR. Chỉ gọi khi khách đã nói rõ muốn đặt hạng phòng đó cho đúng ngày đó. Mỗi khách giữ một phòng một lúc.',
        schema: {
          type: 'object',
          properties: {
            roomTypeId: { type: 'string', description: 'roomTypeId lấy từ check_availability' },
            checkIn: date('Ngày đến'),
            checkOut: date('Ngày đi'),
            adults: { type: 'integer', minimum: 1, maximum: 10 },
            children: { type: 'integer', minimum: 0, maximum: 10 },
            guestName: { type: 'string', description: 'Tên người đặt, khi hệ thống chưa có tên khách' },
          },
          required: ['roomTypeId', 'checkIn', 'checkOut', 'adults'],
          additionalProperties: false,
        },
      },
      {
        name: 'handoff_to_agent',
        description: 'Chuyển cuộc trò chuyện cho nhân viên lễ tân (AI thôi trả lời). Viết lý do ngắn cho nhân viên đọc.',
        schema: { type: 'object', properties: { reason: { type: 'string', description: 'Lý do, tối đa 200 ký tự' } }, required: ['reason'], additionalProperties: false },
      },
    ];
  }

  private checkDates(prop: { businessDate: Date }, checkIn: unknown, checkOut: unknown) {
    if (typeof checkIn !== 'string' || typeof checkOut !== 'string' || !ISO.test(checkIn) || !ISO.test(checkOut)) throw new ToolError('Ngày phải theo dạng YYYY-MM-DD');
    if (checkOut <= checkIn) throw new ToolError('Ngày đi phải sau ngày đến');
    const bd = fromDbDate(prop.businessDate);
    if (checkIn < bd) throw new ToolError(`Ngày đến đã qua: sớm nhất ${bd}`);
    if (checkIn > addDays(bd, CONCIERGE_MAX_DAYS_AHEAD)) throw new ToolError(`Chỉ nhận đặt trước tối đa ${CONCIERGE_MAX_DAYS_AHEAD} ngày: chuyển nhân viên`);
    if (nightsBetween(checkIn, checkOut).length > CONCIERGE_MAX_NIGHTS) throw new ToolError(`Ở trên ${CONCIERGE_MAX_NIGHTS} đêm: chuyển nhân viên`);
    return { checkIn, checkOut };
  }

  private async runTool(c: Convo, prop: { id: string; name: string; businessDate: Date }, call: AiToolCall, run: Run): Promise<AiPart> {
    const ok = (content: unknown): AiPart => {
      run.tools.push({ name: call.name, ok: true });
      return { type: 'tool_result', id: call.id, name: call.name, content: JSON.stringify(content) };
    };
    try {
      const a = call.input ?? {};
      if (call.name === 'check_availability') {
        const d = this.checkDates(prop, a.checkIn, a.checkOut);
        const adults = Number.isInteger(a.adults) ? Number(a.adults) : null;
        const types = (await this.booking.availability(prop.id, d.checkIn, d.checkOut)).filter((t) => adults === null || t.maxAdults >= adults);
        return ok({
          checkIn: d.checkIn,
          checkOut: d.checkOut,
          nights: nightsBetween(d.checkIn, d.checkOut).length,
          roomTypes: types.map((t) => ({ roomTypeId: t.roomTypeId, name: t.name, maxAdults: t.maxAdults, maxChildren: t.maxChildren ?? undefined, ratePerNightVnd: vnd(t.ratePerNight), totalVnd: vnd(t.total), roomsLeft: t.available >= 5 ? '5+' : String(t.available) })),
          note: types.length ? undefined : 'Không còn hạng phòng phù hợp cho ngày này',
        });
      }
      if (call.name === 'hold_room') {
        const d = this.checkDates(prop, a.checkIn, a.checkOut);
        if (typeof a.roomTypeId !== 'string' || !UUID.test(a.roomTypeId)) throw new ToolError('roomTypeId không hợp lệ: lấy từ check_availability');
        const adults = Number(a.adults);
        if (!Number.isInteger(adults) || adults < 1 || adults > 10) throw new ToolError('Số người lớn từ 1 đến 10');
        const children = a.children === undefined || a.children === null ? undefined : Number(a.children);
        if (children !== undefined && (!Number.isInteger(children) || children < 0 || children > 10)) throw new ToolError('Số trẻ em từ 0 đến 10');
        const name = typeof a.guestName === 'string' ? a.guestName.trim().slice(0, 120) : '';
        const type = (await this.booking.availability(prop.id, d.checkIn, d.checkOut)).find((t) => t.roomTypeId === a.roomTypeId);
        if (!type) throw new ToolError('Hạng phòng này không còn trống cho ngày đã chọn: kiểm lại bằng check_availability');
        if (adults > type.maxAdults) throw new ToolError(`Hạng phòng này tối đa ${type.maxAdults} người lớn`);
        const h = await this.holds.create(
          conciergeUser(prop.id),
          { propertyId: prop.id, roomTypeId: type.roomTypeId, checkIn: d.checkIn, checkOut: d.checkOut, adults, children, guestName: name.length >= 2 ? name : undefined, conversationId: c.id, sendToGuest: true },
          { maxActive: intEnv('CONCIERGE_MAX_ACTIVE_HOLDS', 20) },
        );
        run.held = { code: h.reservationCode, sent: !!h.sent };
        if (!h.sent) run.handoff = 'Đã giữ phòng nhưng gửi tin mã cọc cho khách bị lỗi';
        return ok({ held: true, reservationCode: h.reservationCode, holdUntil: `${hhmm(new Date(h.expiresAt))} (giờ Việt Nam)`, depositVnd: vnd(BigInt(h.deposit)), totalVnd: vnd(BigInt(h.total)), messageSentToGuest: !!h.sent });
      }
      if (call.name === 'handoff_to_agent') {
        const reason = typeof a.reason === 'string' && a.reason.trim() ? a.reason.trim().slice(0, 200) : 'AI chuyển nhân viên';
        run.handoff = scrubPii(reason).text;
        return ok({ ok: true, note: 'Đã chuyển nhân viên. Báo khách một câu ngắn là nhân viên sẽ trả lời.' });
      }
      throw new ToolError(`Không có công cụ ${call.name}`);
    } catch (e) {
      run.tools.push({ name: call.name, ok: false });
      const msg = e instanceof ToolError ? e.message : e instanceof HttpException ? httpMessage(e) : 'Lỗi hệ thống';
      if (!(e instanceof ToolError) && !(e instanceof HttpException)) this.log.error(`Công cụ ${call.name}: ${(e as Error).message}`);
      return { type: 'tool_result', id: call.id, name: call.name, content: msg.slice(0, 500), isError: true };
    }
  }

  /**
   * Chuyển nhân viên: gửi khách một câu (nếu có), chế độ về nhân viên, cuộc trò chuyện về "Chờ trả lời" có tin mới,
   * ghi chú nội bộ lý do và báo màn hình hộp thư.
   */
  async handoff(c: Convo, reason: string, guestText: string | null) {
    if (guestText) await this.inbox.sendOut(c, guestText, CONCIERGE_ACTOR, { assign: false }).catch((e) => this.log.warn(`Gửi câu chuyển nhân viên lỗi: ${(e as Error).message}`));
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const cur = await tx.guestConversation.findUnique({ where: { id: c.id }, select: { unread: true } });
      await tx.guestConversation.update({ where: { id: c.id }, data: { aiMode: 'HUMAN', aiModeBy: 'ai-handoff', aiHandoffAt: now, aiHandoffReason: reason.slice(0, 300), status: 'OPEN', unread: Math.max(1, cur?.unread ?? 0) } });
      await tx.guestConversationMessage.create({ data: { conversationId: c.id, direction: 'NOTE', body: `Lễ tân AI chuyển cho nhân viên: ${reason}`.slice(0, 2000), status: 'NOTE', sentBy: CONCIERGE_ACTOR } });
      await this.audit.log(tx, { actor: CONCIERGE_ACTOR, propertyId: c.propertyId ?? undefined, action: 'ai.concierge_handoff', entity: 'guest_conversation', entityId: c.id, after: { reason: reason.slice(0, 300) } });
    });
    if (c.propertyId) this.rt.emit([`property:${c.propertyId}`], 'guest-inbox.handoff', { conversationId: c.id, reason: reason.slice(0, 120) });
  }

  // ------------------------------------------------------------ nhân viên

  private async load(u: AuthUser, id: string) {
    const c = await this.prisma.guestConversation.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không có cuộc trò chuyện');
    if (!hasPerm(u, 'FO.INBOX', c.propertyId)) throw new NotFoundException('Không có cuộc trò chuyện');
    return c;
  }

  async mode(u: AuthUser, id: string) {
    const c = await this.load(u, id);
    const ps = await this.propertyState(c.propertyId);
    return { mode: effectiveAiMode(c, ps.on), explicit: !!c.aiModeBy, by: c.aiModeBy, handoffAt: c.aiHandoffAt, handoffReason: c.aiHandoffReason, available: ps.on, reason: ps.reason };
  }

  async setMode(u: AuthUser, id: string, mode: AiMode) {
    const c = await this.load(u, id);
    const ps = await this.propertyState(c.propertyId);
    if (mode === 'AI' && !ps.on) throw new ConflictException({ statusCode: 409, code: 'AI_CONCIERGE_OFF', message: ps.reason ?? 'Lễ tân AI chưa dùng được ở cơ sở này' });
    if (mode === 'AI' && c.optOutAt) throw new BadRequestException('Khách đã nhắn ngừng nhận tin: không bật AI cho cuộc trò chuyện này');
    const before = effectiveAiMode(c, ps.on);
    await this.prisma.$transaction(async (tx) => {
      await tx.guestConversation.update({ where: { id }, data: { aiMode: mode, aiModeBy: u.username, ...(mode === 'AI' ? { aiHandoffAt: null, aiHandoffReason: null } : {}) } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId ?? undefined, action: 'ai.concierge_mode', entity: 'guest_conversation', entityId: id, before: { mode: before, by: c.aiModeBy }, after: { mode } });
    });
    // Bật lại AI khi khách còn tin chưa trả lời: AI trả lời luôn
    if (mode === 'AI' && (await this.lastInbound(id))) this.kick(id);
    return this.mode(u, id);
  }
}

function httpMessage(e: HttpException): string {
  const r = e.getResponse() as string | { message?: string | string[] };
  const m = typeof r === 'string' ? r : r?.message;
  return (Array.isArray(m) ? m.join(', ') : m) || e.message;
}

@Controller()
export class AiConciergeController {
  constructor(private readonly svc: AiConciergeService) {}

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Get('guest-conversations/:id/ai-mode')
  mode(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.mode(u, id);
  }

  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Post('guest-conversations/:id/ai-mode')
  setMode(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AiModeDto) {
    return this.svc.setMode(u, id, dto.mode);
  }

  /** Hộp thư: cơ sở có lễ tân AI chạy được không (hiện nhãn AI trong danh sách) */
  @Allow(STAFF, 'any')
  @Perm('FO.INBOX')
  @Get('properties/:pid/ai-concierge')
  async state(@CurrentUser() u: AuthUser, @Param('pid') pid: string) {
    if (!hasPerm(u, 'FO.INBOX', pid)) throw new NotFoundException('Không có cơ sở này');
    return this.svc.propertyState(pid);
  }
}
