import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@lc/db';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { sessionTtlMs, type DeviceInfo } from './session-store';

export { cleanDeviceId, revokeAllSessionsTx, type DeviceInfo } from './session-store';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { AuthUser } from './auth.types';


/**
 * Phase 70: phiên đăng nhập theo thiết bị. Mỗi lần đăng nhập tạo một phiên; token mang sid.
 * Thu hồi một phiên (máy mất, máy dùng chung) không đăng xuất các máy khác của cùng người.
 * Khoá tài khoản / đổi mật khẩu vẫn huỷ toàn bộ (tokenVersion) và đánh dấu mọi phiên đã thu hồi.
 */
@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async create(userId: string, d: DeviceInfo | undefined) {
    const s = await this.prisma.userSession.create({
      data: { userId, deviceId: d?.deviceId ?? null, userAgent: d?.ua?.slice(0, 300) || null, lastIp: d?.ip ?? null, expiresAt: new Date(Date.now() + sessionTtlMs()) },
    });
    return s.id;
  }

  async list(userId: string, currentSid?: string) {
    const now = Date.now();
    const rows = await this.prisma.userSession.findMany({ where: { userId, createdAt: { gte: new Date(now - 30 * 86_400_000) } }, orderBy: { lastActiveAt: 'desc' }, take: 100 });
    return rows.map((s) => ({
      id: s.id,
      deviceId: s.deviceId ? `…${s.deviceId.slice(-6)}` : null,
      userAgent: s.userAgent,
      lastIp: s.lastIp,
      createdAt: s.createdAt,
      lastActiveAt: s.lastActiveAt,
      expiresAt: s.expiresAt,
      revokedAt: s.revokedAt,
      revokedBy: s.revokedBy,
      revokeReason: s.revokeReason,
      status: s.revokedAt ? 'REVOKED' : s.expiresAt.getTime() < now ? 'EXPIRED' : 'ACTIVE',
      current: s.id === currentSid,
    }));
  }

  async revoke(actor: AuthUser, userId: string, sid: string, reason: string) {
    const s = await this.prisma.userSession.findUnique({ where: { id: sid } });
    if (!s || s.userId !== userId) throw new NotFoundException('Không có phiên này');
    if (s.revokedAt) return { ok: true, already: true };
    await this.prisma.$transaction(async (tx) => {
      await tx.userSession.update({ where: { id: sid }, data: { revokedAt: new Date(), revokedBy: actor.username, revokeReason: reason.trim() } });
      await this.audit.log(tx, { actor: actor.username, action: actor.id === userId ? 'auth.session_revoke_own' : 'auth.session_revoke', entity: 'user_session', entityId: sid, after: { userId, reason: reason.trim(), userAgent: s.userAgent }, sensitive: true });
    });
    this.realtime.disconnectSession(sid);
    return { ok: true };
  }

  /** Đăng xuất mọi thiết bị khác của chính mình (giữ phiên đang dùng) */
  async revokeOthers(actor: AuthUser, keepSid: string | undefined, reason: string) {
    const rows = await this.prisma.userSession.findMany({ where: { userId: actor.id, revokedAt: null, expiresAt: { gt: new Date() }, ...(keepSid ? { id: { not: keepSid } } : {}) }, select: { id: true } });
    if (!rows.length) return { revoked: 0 };
    await this.prisma.$transaction(async (tx) => {
      await tx.userSession.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { revokedAt: new Date(), revokedBy: actor.username, revokeReason: reason.trim() } });
      await this.audit.log(tx, { actor: actor.username, action: 'auth.session_revoke_others', entity: 'user', entityId: actor.id, after: { count: rows.length }, sensitive: true });
    });
    for (const r of rows) this.realtime.disconnectSession(r.id);
    return { revoked: rows.length };
  }

  /** Quản trị chỉ xem / thu hồi phiên của tài khoản quản trị khi chính mình là quản trị */
  async assertTarget(actor: AuthUser, userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
    if (!u) throw new NotFoundException('Không có tài khoản');
    const actorAdmin = actor.roles.some((r) => r.role === Role.ADMIN);
    if (u.roles.some((r) => r.role === Role.ADMIN) && !actorAdmin) throw new ForbiddenException('Chỉ quản trị toàn chuỗi được thu hồi phiên của tài khoản quản trị');
    return u;
  }
}

