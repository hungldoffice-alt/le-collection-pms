import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { GuestRequestStatus as S, Role } from '@lc/db';
import { conciergePreset } from '@lc/shared';
import { hasPerm } from '../auth/auth.types';
import { toAuthUser } from '../auth/auth.guard';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

/**
 * Phase 116: yêu cầu của khách quá hạn tiếp nhận (mặc định 15 phút) mà chưa ai bấm "Đã nhận" thì báo quản lý trực:
 * realtime tới tài khoản có quyền FO.GUEST.SLA tại cơ sở (không có ai thì người có quyền toàn chuỗi), bảng yêu cầu hiện đỏ,
 * webhook GUEST_REQUEST_ESCALATION_WEBHOOK_URL. Mỗi yêu cầu báo một lần (khoá bằng escalated_at); chỉ xét yêu cầu trong 24 giờ.
 */
@Injectable()
export class GuestRequestSlaService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(GuestRequestSlaService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rt: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground()) return;
    const every = Number(process.env.GUEST_REQUEST_SLA_SCAN_MS ?? 60_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scan().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Quản lý trực nhận báo: tài khoản đang hoạt động có FO.GUEST.SLA tại cơ sở; quản trị hệ thống thuần không tính */
  async dutyManagers(propertyId: string) {
    const users = await this.prisma.user.findMany({
      where: { isActive: true, lockedAt: null, OR: [{ roles: { some: { OR: [{ propertyId }, { propertyId: null }] } } }, { positions: { some: { OR: [{ propertyId }, { propertyId: null }] } } }] },
      include: { roles: true, positions: { include: { position: true } } },
    });
    const holders = users
      .map((u) => ({ u, au: toAuthUser(u) }))
      .filter(({ au }) => au.roles.some((r) => r.role !== Role.ADMIN) && hasPerm({ ...au, roles: au.roles.filter((r) => r.role !== Role.ADMIN) }, 'FO.GUEST.SLA', propertyId));
    const local = holders.filter(({ au }) => au.roles.some((r) => r.propertyId === propertyId && r.role !== Role.ADMIN));
    return (local.length ? local : holders).map(({ u }) => ({ id: u.id, username: u.username, fullName: u.fullName }));
  }

  async scan(now = new Date()) {
    const due = await this.prisma.guestRequest.findMany({
      where: { status: S.NEW, escalatedAt: null, slaDueAt: { lt: now }, createdAt: { gte: new Date(now.getTime() - 24 * 3600_000) } },
      include: { room: { select: { number: true } } },
      orderBy: { slaDueAt: 'asc' },
      take: 200,
    });
    let escalated = 0;
    const managersCache = new Map<string, Awaited<ReturnType<GuestRequestSlaService['dutyManagers']>>>();
    for (const r of due) {
      if (!managersCache.has(r.propertyId)) managersCache.set(r.propertyId, await this.dutyManagers(r.propertyId));
      const managers = managersCache.get(r.propertyId)!;
      const ok = await this.prisma.$transaction(async (tx) => {
        const n = await tx.guestRequest.updateMany({ where: { id: r.id, status: S.NEW, escalatedAt: null }, data: { escalatedAt: now, escalatedTo: managers.map((m) => m.username) } });
        if (n.count !== 1) return false;
        await this.audit.log(tx, { actor: 'system', propertyId: r.propertyId, action: 'guest_request.sla_breach', entity: 'guest_request', entityId: r.id, after: { room: r.room.number, kind: r.kind, preset: r.preset, minutesLate: Math.round((now.getTime() - r.slaDueAt.getTime()) / 60_000), to: managers.map((m) => m.username) } });
        return true;
      });
      if (!ok) continue;
      escalated++;
      const minutesOpen = Math.floor((now.getTime() - r.createdAt.getTime()) / 60_000);
      const payload = { id: r.id, propertyId: r.propertyId, room: r.room.number, kind: r.kind, label: conciergePreset(r.preset ?? '')?.vi ?? r.preset, minutesOpen, slaDueAt: r.slaDueAt };
      this.rt.emit([`property:${r.propertyId}`, ...managers.map((m) => `user:${m.id}`)], 'guest.request.escalated', payload);
      await this.hooks?.enqueue('guest_request.sla_breach', process.env.GUEST_REQUEST_ESCALATION_WEBHOOK_URL, payload).catch(() => undefined);
    }
    return { checked: due.length, escalated };
  }
}
