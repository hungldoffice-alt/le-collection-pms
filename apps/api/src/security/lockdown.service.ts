import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { LockdownState } from '../common/lockdown-state';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { AuditChainService } from './audit-chain.service';

/**
 * Phase 76: khoá khẩn cấp khi nghi bị xâm nhập. Chỉ quản trị hệ thống (ADMIN).
 * Bật: ảnh chụp pháp chứng (kiểm chuỗi audit, số phiên, khoá API, cảnh báo gần nhất) lưu vào bảng, rồi trong cùng transaction
 * tăng tokenVersion mọi tài khoản trừ người bật, thu hồi mọi phiên đăng nhập trừ phiên đang dùng; sau đó ngắt mọi socket.
 * Trong lúc khoá: chỉ ADMIN đăng nhập / gọi API; khoá API đối tác, webhook vào (thanh toán, đặt phòng công khai) trả 503;
 * hàng đợi webhook ra ngoài tạm dừng. Mở khoá không tự khôi phục phiên: mọi người đăng nhập lại.
 */
@Injectable()
export class LockdownService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly state: LockdownState,
    private readonly chain: AuditChainService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async status() {
    const active = await this.prisma.systemLockdown.findFirst({ where: { endedAt: null } });
    const history = await this.prisma.systemLockdown.findMany({ orderBy: { startedAt: 'desc' }, take: 20, select: { id: true, reason: true, startedBy: true, startedAt: true, endedAt: true, endedBy: true, endNote: true } });
    return { active, history };
  }

  private async snapshot() {
    const since = new Date(Date.now() - 24 * 3600_000);
    const [verify, users, sessions, apiKeys, pendingHooks, alerts, logins, exports] = await Promise.all([
      this.chain.verify().catch((e: Error) => ({ ok: false, error: e.message })),
      this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.userSession.count({ where: { revokedAt: null } }),
      this.prisma.apiKey.findMany({ where: { revokedAt: null }, select: { prefix: true, name: true, lastUsedAt: true } }),
      this.prisma.webhookDelivery.count({ where: { status: 'PENDING' } }),
      this.prisma.securityAlert.findMany({ orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, kind: true, severity: true, actor: true, title: true, createdAt: true, ackAt: true } }),
      this.prisma.auditLog.groupBy({ by: ['action'], where: { at: { gte: since }, action: { in: ['auth.login', 'auth.login_failed', 'auth.login_locked'] } }, _count: { _all: true } }),
      this.prisma.auditLog.count({ where: { at: { gte: since }, action: 'export.download' } }),
    ]);
    return {
      takenAt: new Date().toISOString(),
      auditChain: verify,
      activeUsers: users,
      openSessions: sessions,
      apiKeys,
      pendingWebhooks: pendingHooks,
      recentAlerts: alerts,
      last24h: { logins: Object.fromEntries(logins.map((l) => [l.action, l._count._all])), exports },
    };
  }

  async start(reason: string, u: AuthUser) {
    if (u.apiKeyId) throw new BadRequestException('Khoá API không được bật khoá khẩn cấp');
    if (await this.prisma.systemLockdown.findFirst({ where: { endedAt: null }, select: { id: true } })) throw new ConflictException('Đang khoá khẩn cấp rồi');
    const snapshot = await this.snapshot();
    const res = await this.prisma.$transaction(async (tx) => {
      const l = await tx.systemLockdown.create({ data: { reason, startedBy: u.username, snapshot: snapshot as unknown as Prisma.InputJsonValue } });
      const bumped = await tx.user.updateMany({ where: { id: { not: u.id } }, data: { tokenVersion: { increment: 1 } } });
      const revoked = await tx.userSession.updateMany({ where: { revokedAt: null, ...(u.sessionId ? { id: { not: u.sessionId } } : { userId: { not: u.id } }) }, data: { revokedAt: new Date(), revokedBy: u.username, revokeReason: 'Khoá khẩn cấp' } });
      await this.audit.log(tx, { actor: u.username, action: 'security.lockdown.start', entity: 'system_lockdown', entityId: l.id, after: { reason, usersLoggedOut: bumped.count, sessionsRevoked: revoked.count, auditChainOk: (snapshot.auditChain as { ok: boolean }).ok } });
      await tx.securityAlert.create({ data: { kind: 'LOCKDOWN', severity: 'CRITICAL', actor: u.username, title: 'Bật khoá khẩn cấp toàn hệ thống', detail: { reason }, dedupeKey: `lockdown:${l.id}` } });
      return { id: l.id, usersLoggedOut: bumped.count, sessionsRevoked: revoked.count };
    });
    this.state.invalidate();
    this.realtime.disconnectAll();
    return { ...res, snapshot };
  }

  async end(note: string, u: AuthUser) {
    const l = await this.prisma.systemLockdown.findFirst({ where: { endedAt: null } });
    if (!l) throw new NotFoundException('Không có khoá khẩn cấp đang bật');
    await this.prisma.$transaction(async (tx) => {
      await tx.systemLockdown.update({ where: { id: l.id }, data: { endedAt: new Date(), endedBy: u.username, endNote: note } });
      await this.audit.log(tx, { actor: u.username, action: 'security.lockdown.end', entity: 'system_lockdown', entityId: l.id, after: { note, minutes: Math.round((Date.now() - l.startedAt.getTime()) / 60000) } });
    });
    this.state.invalidate();
    return { id: l.id, ended: true };
  }
}
