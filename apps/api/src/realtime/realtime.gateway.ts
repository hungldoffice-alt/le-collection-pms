import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { Role } from '@lc/db';
import { AuthGuard } from '../auth/auth.guard';
import { can, type AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { createRealtimeEmitter, realtimeRedisEnabled } from './redis-io.adapter';
import { verifySpeakerKey } from './speaker-auth';
import { LockdownState } from '../common/lockdown-state';
import { Optional } from '@nestjs/common';

/**
 * Kênh realtime (socket.io, namespace /realtime). Màn hình lễ tân, màn hình QR của khách và app buồng phòng
 * đăng ký theo phòng ("folio:<id>", "pay:<payment_ref>", "property:<id>") để nhận sự kiện ngay khi có biến động.
 * Phase 52: chạy nhiều bản sao API thì đặt REALTIME_ADAPTER=redis: socket.io dùng Redis adapter (main.ts), tiến trình worker
 * (không mở socket) phát sự kiện qua Redis emitter để màn hình nối vào bản sao nào cũng nhận được.
 */
@WebSocketGateway({ namespace: '/realtime', cors: { origin: process.env.WEB_ORIGIN?.split(',') ?? ['http://localhost:3000'] } })
export class RealtimeGateway {
  @WebSocketServer() server?: Server;

  constructor(
    private readonly auth: AuthGuard,
    private readonly prisma: PrismaService,
    @Optional() private readonly lockdown?: LockdownState,
  ) {}

  /**
   * Máy loa thông báo (trang /loa) đăng ký bằng khoá riêng của máy, chỉ vào phòng "speaker:<id>" để nhận thông báo của
   * chính nó. Khoá khẩn cấp đang bật thì không nhận.
   */
  @SubscribeMessage('speaker')
  async speaker(@ConnectedSocket() socket: Socket, @MessageBody() body: { key?: string }) {
    if (this.lockdown && (await this.lockdown.active())) return { ok: false, error: 'LOCKDOWN' };
    const s = await verifySpeakerKey(this.prisma, body?.key);
    if (!s) return { ok: false, error: 'SPEAKER_KEY_INVALID' };
    await socket.join(`speaker:${s.id}`);
    await this.prisma.announcementSpeaker.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
    return { ok: true, speakerId: s.id };
  }

  /** Thu hồi máy loa: ngắt ngay kết nối của máy đó */
  disconnectSpeaker(speakerId: string) {
    this.disconnectRoom(`speaker:${speakerId}`);
  }

  /**
   * Phòng "pay:<ref>" và "stay:<mã QR phòng>" công khai (trang QR của khách; mã đủ dài để không đoán được). Phòng "folio:" và "property:" cần token đăng nhập
   * (socket.io auth: { token }) và vai trò tại cơ sở đó.
   */
  @SubscribeMessage('subscribe')
  async subscribe(@ConnectedSocket() socket: Socket, @MessageBody() body: { rooms?: string[] }) {
    const wanted = (body?.rooms ?? []).filter((r) => typeof r === 'string' && /^(folio|pay|property|stay):[A-Za-z0-9_-]{1,64}$/.test(r)).slice(0, 10);
    let user: AuthUser | null | undefined;
    const joined: string[] = [];
    for (const room of wanted) {
      const [kind, id] = room.split(':');
      if (kind !== 'pay' && kind !== 'stay') {
        if (user === undefined) user = await this.auth.authenticate(socket.handshake.auth?.token ? `Bearer ${socket.handshake.auth.token}` : undefined, true).catch(() => null);
        if (!user) continue;
        const pid = kind === 'property' ? id : (await this.prisma.folio.findUnique({ where: { id }, select: { propertyId: true } }).catch(() => null))?.propertyId;
        if (!pid || !can(user, kind === 'property' ? [Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER, Role.HOUSEKEEPING, Role.FNB, Role.SPA] : [Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER], pid)) continue;
      }
      joined.push(room);
    }
    // Phase 66: socket đã đăng nhập vào phòng riêng "user:<id>" để ngắt ngay khi tài khoản bị khoá / nghỉ việc
    if (user) await socket.join(user.sessionId ? [`user:${user.id}`, `session:${user.sessionId}`] : `user:${user.id}`);
    await socket.join(joined);
    return { joined };
  }

  private emitter?: ReturnType<typeof createRealtimeEmitter>;

  /** Phase 66: ngắt mọi kết nối realtime của một tài khoản (khoá, đình chỉ, nghỉ việc). Token cũ đã hết hiệu lực nhờ tokenVersion. */
  disconnectUser(userId: string) {
    this.disconnectRoom(`user:${userId}`);
  }

  /** Phase 70: ngắt kết nối realtime của một phiên đăng nhập (thu hồi thiết bị) */
  disconnectSession(sessionId: string) {
    this.disconnectRoom(`session:${sessionId}`);
  }

  /** Phase 76: khoá khẩn cấp: ngắt mọi kết nối realtime (người được phép sẽ tự kết nối lại bằng token còn hiệu lực) */
  disconnectAll() {
    try {
      if (this.server) {
        this.server.disconnectSockets(true);
        return;
      }
      if (!realtimeRedisEnabled()) return;
      this.emitter ??= createRealtimeEmitter();
      this.emitter.disconnectSockets(true);
    } catch {
      /* bỏ qua */
    }
  }

  private disconnectRoom(room: string) {
    try {
      if (this.server) {
        this.server.in(room).disconnectSockets(true);
        return;
      }
      if (!realtimeRedisEnabled()) return;
      this.emitter ??= createRealtimeEmitter();
      this.emitter.in(room).disconnectSockets(true);
    } catch {
      /* không có socket nào: bỏ qua */
    }
  }

  emit(rooms: string[], event: string, payload: unknown) {
    if (rooms.length === 0) return;
    const body = JSON.parse(JSON.stringify(payload));
    if (this.server) {
      this.server.to(rooms).emit(event, body);
      return;
    }
    if (!realtimeRedisEnabled()) return;
    this.emitter ??= createRealtimeEmitter();
    this.emitter.to(rooms).emit(event, body);
  }
}
