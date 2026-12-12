import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { PropertyStatus } from '@lc/db';
import { RESIDENCE_ALERT_DEFAULT_AT, briefingDue, hasRooms } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import { ResidenceService } from './residence.service';

/**
 * Phase 105: 21:30 (RESIDENCE_ALERT_AT, giờ Việt Nam) mỗi tối nhắc lễ tân các khách đang ở chưa khai báo lưu trú trên cổng
 * của Bộ Công an, để khai xong trước nửa đêm. Mỗi cơ sở một lần mỗi ngày: báo màn hình lễ tân (realtime) và webhook
 * RESIDENCE_ALERT_WEBHOOK_URL (hoặc ALERT_WEBHOOK_URL). PMS không tự gửi lên cổng công an: lễ tân xuất file, khai, rồi đánh dấu.
 */
@Injectable()
export class ResidenceAlertService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ResidenceAlert');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly residence: ResidenceService,
    @Optional() private readonly realtime?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.runIfDue().catch((e) => this.log.error(e)), 5 * 60_000);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  at() {
    const v = process.env.RESIDENCE_ALERT_AT ?? '';
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : RESIDENCE_ALERT_DEFAULT_AT;
  }

  /** Chạy khi đã tới giờ; mỗi cơ sở chỉ nhắc một lần trong ngày */
  async runIfDue(now = new Date(), force = false, onlyPropertyId?: string) {
    const { day, due } = briefingDue(now, this.at());
    if (!due && !force) return { day, due: false, alerted: [] as { propertyId: string; total: number }[] };
    const unlock = await this.redis.tryLock('residence-alert', 120_000);
    if (!unlock) return { day, due: true, alerted: [], busy: true };
    try {
      const props = (await this.prisma.property.findMany({ where: { status: PropertyStatus.ACTIVE, ...(onlyPropertyId ? { id: onlyPropertyId } : {}) }, select: { id: true, kind: true, name: true } })).filter((p) => hasRooms(p.kind));
      const alerted: { propertyId: string; total: number }[] = [];
      for (const p of props) {
        const key = `${p.id}:${day}`;
        if (!force && (await this.prisma.auditLog.findFirst({ where: { action: 'residence.alert_sent', entityId: key }, select: { id: true } }))) continue;
        const r = await this.residence.pending(p.id, day);
        if (r.total > 0) {
          const payload = { propertyId: p.id, property: p.name, date: day, total: r.total, byStatus: r.byStatus, reservations: r.items.map((x) => ({ code: x.code, rooms: x.rooms, pending: x.pending, exported: x.exported, notEntered: x.notEntered })) };
          try {
            this.realtime?.emit([`property:${p.id}`], 'residence.pending', payload);
          } catch {
            /* realtime không bắt buộc */
          }
          const url = process.env.RESIDENCE_ALERT_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
          if (url) await this.hooks?.enqueue('residence.pending', url, payload).catch((e) => this.log.warn((e as Error).message));
          alerted.push({ propertyId: p.id, total: r.total });
        }
        await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: 'system:residence-alert', propertyId: p.id, action: 'residence.alert_sent', entity: 'property', entityId: key, after: { total: r.total, byStatus: r.byStatus } }));
      }
      return { day, due: true, alerted };
    } finally {
      await unlock();
    }
  }
}
