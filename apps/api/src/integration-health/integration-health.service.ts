import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { BankTransactionStatus, EInvoiceStatus, Prisma, ReservationStatus, Role, WebhookStatus } from '@lc/db';
import { connectorStatus, CONNECTOR_LABEL, failureRatePct, healthLimits, HEALTH_LABEL, minutesSince, needsResync, RESYNC_CONNECTORS, shouldEscalate, type ConnectorCode, type HealthStatus } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { EInvoiceService } from '../einvoice/einvoice.service';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import { readBackupStatus, type BackupItem } from './backup-status';

/** Khai báo tạm trú làm tay (xuất file, nhập cổng ASM): được phép chờ 12 giờ trước khi tính là trễ */
const RESIDENCE_ALLOW_MIN = 12 * 60;

export interface ConnectorHealth {
  connector: ConnectorCode;
  label: string;
  status: HealthStatus;
  statusLabel: string;
  configured: boolean;
  lastSuccessAt: Date | null;
  lagMinutes: number | null;
  pending: number;
  ok24h: number;
  failed24h: number;
  failureRatePct: number | null;
  note: string | null;
  resyncable: boolean;
}

/**
 * Phase 132: sức khoẻ các kết nối ngoài (hoá đơn điện tử, webhook, cổng báo có VietQR, khoá thông minh, khai báo tạm trú, OTA).
 * Mỗi phút (INTEGRATION_CHECK_INTERVAL_MS) đo độ trễ, lần thành công gần nhất, tỷ lệ lỗi 24 giờ; hàng đợi trong PMS trễ quá
 * INTEGRATION_LAG_MINUTES thì tự chạy lại có giới hạn (INTEGRATION_RESYNC_MAX việc mỗi lần); sự cố kéo dài quá
 * INTEGRATION_ESCALATE_MINUTES thì báo quản trị hệ thống (cảnh báo bảo mật, realtime, ALERT_WEBHOOK_URL).
 * OTA: OneCMS chỉ đọc, PMS không đồng bộ giá / phòng trống nên không có hàng đợi để chạy lại.
 */
@Injectable()
export class IntegrationHealthService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('IntegrationHealth');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly einvoice: EInvoiceService,
    @Optional() private readonly hooks?: OutboundWebhookService,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = +(process.env.INTEGRATION_CHECK_INTERVAL_MS ?? 60_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.monitor().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private limits() {
    return healthLimits(process.env);
  }

  /** Đo một lượt tất cả kết nối */
  async snapshot(now = new Date()): Promise<ConnectorHealth[]> {
    const lim = this.limits();
    const day = new Date(now.getTime() - 86_400_000);
    const out: ConnectorHealth[] = [];
    const push = (c: ConnectorCode, x: Omit<ConnectorHealth, 'connector' | 'label' | 'status' | 'statusLabel' | 'failureRatePct' | 'resyncable'>, cap?: HealthStatus) => {
      let status = connectorStatus({ configured: x.configured, lagMinutes: x.lagMinutes, ok24h: x.ok24h, failed24h: x.failed24h }, lim);
      if (cap === 'DEGRADED' && status === 'DOWN') status = 'DEGRADED';
      out.push({ connector: c, label: CONNECTOR_LABEL[c], status, statusLabel: HEALTH_LABEL[status], failureRatePct: failureRatePct(x.ok24h, x.failed24h), resyncable: RESYNC_CONNECTORS.includes(c), ...x });
    };

    // Hoá đơn điện tử: hàng chờ cấp mã, lỗi gửi 24 giờ
    {
      const configured = (await this.prisma.eInvoiceSeries.count({ where: { isActive: true } })) > 0;
      const [oldest, pending, ok, failed, last] = await Promise.all([
        this.prisma.eInvoice.findFirst({ where: { status: EInvoiceStatus.PENDING }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
        this.prisma.eInvoice.count({ where: { status: EInvoiceStatus.PENDING } }),
        this.prisma.eInvoice.count({ where: { status: EInvoiceStatus.ISSUED, issuedAt: { gte: day } } }),
        this.prisma.eInvoice.count({ where: { status: EInvoiceStatus.FAILED, createdAt: { gte: day } } }),
        this.prisma.eInvoice.findFirst({ where: { status: EInvoiceStatus.ISSUED, issuedAt: { not: null } }, orderBy: { issuedAt: 'desc' }, select: { issuedAt: true } }),
      ]);
      push('EINVOICE', { configured, lastSuccessAt: last?.issuedAt ?? null, lagMinutes: minutesSince(oldest?.createdAt, now), pending, ok24h: ok, failed24h: failed, note: configured ? null : 'Chưa khai báo ký hiệu hoá đơn' });
    }
    // Webhook gửi ra ngoài: bản tin đến hạn chưa gửi, vào hàng chết 24 giờ
    {
      const [due, pending, ok, dead, last, any] = await Promise.all([
        this.prisma.webhookDelivery.findFirst({ where: { status: WebhookStatus.PENDING, nextAttemptAt: { lte: now } }, orderBy: { nextAttemptAt: 'asc' }, select: { nextAttemptAt: true } }),
        this.prisma.webhookDelivery.count({ where: { status: WebhookStatus.PENDING } }),
        this.prisma.webhookDelivery.count({ where: { status: WebhookStatus.DELIVERED, deliveredAt: { gte: day } } }),
        this.prisma.webhookDelivery.count({ where: { status: WebhookStatus.DEAD, createdAt: { gte: day } } }),
        this.prisma.webhookDelivery.findFirst({ where: { status: WebhookStatus.DELIVERED }, orderBy: { deliveredAt: 'desc' }, select: { deliveredAt: true } }),
        this.prisma.webhookDelivery.count({ where: { createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } } }),
      ]);
      const configured = any > 0 || !!process.env.ALERT_WEBHOOK_URL;
      push('OUTBOUND_WEBHOOKS', { configured, lastSuccessAt: last?.deliveredAt ?? null, lagMinutes: minutesSince(due?.nextAttemptAt, now), pending, ok24h: ok, failed24h: dead, note: configured ? null : 'Chưa cấu hình địa chỉ nhận bản tin' });
    }
    // Cổng báo có VietQR: tiền về qua webhook ngân hàng (không kéo được), chỉ theo dõi lần nhận gần nhất và giao dịch không khớp
    {
      const configured = !!(process.env.SEPAY_WEBHOOK_SECRET || process.env.SEPAY_WEBHOOK_API_KEY || process.env.CASSO_WEBHOOK_SECRET);
      const [last, ok, unmatched] = await Promise.all([
        this.prisma.bankTransaction.findFirst({ orderBy: { receivedAt: 'desc' }, select: { receivedAt: true } }),
        this.prisma.bankTransaction.count({ where: { receivedAt: { gte: day }, status: BankTransactionStatus.MATCHED } }),
        this.prisma.bankTransaction.count({ where: { receivedAt: { gte: day }, status: BankTransactionStatus.UNMATCHED } }),
      ]);
      push('VIETQR_GATEWAY', { configured, lastSuccessAt: last?.receivedAt ?? null, lagMinutes: null, pending: unmatched, ok24h: ok, failed24h: 0, note: unmatched ? `${unmatched} giao dịch 24 giờ qua không khớp mã, kế toán gán tay` : null });
    }
    // Khoá thông minh: chưa chọn nhà cung cấp thì chỉ chạy bộ không thao tác
    {
      const provider = (process.env.SMART_LOCK_PROVIDER ?? 'none').toLowerCase();
      const configured = provider !== 'none' && provider !== '';
      const [last, ok] = await Promise.all([this.prisma.keyCredential.findFirst({ orderBy: { issuedAt: 'desc' }, select: { issuedAt: true } }), this.prisma.keyCredential.count({ where: { issuedAt: { gte: day } } })]);
      push('SMART_LOCK', { configured, lastSuccessAt: configured ? (last?.issuedAt ?? null) : null, lagMinutes: null, pending: 0, ok24h: configured ? ok : 0, failed24h: 0, note: configured ? null : 'Chưa chọn nhà cung cấp khoá (SMART_LOCK_PROVIDER=none)' });
    }
    // Khai báo tạm trú: khách đang ở chưa khai, quá 12 giờ thì trễ (làm tay nên tối đa "chậm", không báo quản trị)
    {
      const where: Prisma.StayOccupantWhereInput = { declaredAt: null, anonymizedAt: null, leftAt: null, reservation: { status: ReservationStatus.CHECKED_IN } };
      const [oldest, pending, ok, last] = await Promise.all([
        this.prisma.stayOccupant.findFirst({ where, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
        this.prisma.stayOccupant.count({ where }),
        this.prisma.stayOccupant.count({ where: { declaredAt: { gte: day } } }),
        this.prisma.stayOccupant.findFirst({ where: { declaredAt: { not: null } }, orderBy: { declaredAt: 'desc' }, select: { declaredAt: true } }),
      ]);
      const age = minutesSince(oldest?.createdAt, now);
      push('RESIDENCE_ASM', { configured: true, lastSuccessAt: last?.declaredAt ?? null, lagMinutes: age === null ? null : Math.max(0, age - RESIDENCE_ALLOW_MIN), pending, ok24h: ok, failed24h: 0, note: 'Xuất file và nhập cổng ASM làm tay; trễ tính sau 12 giờ' }, 'DEGRADED');
    }
    // OTA: theo quy tắc dự án OneCMS chỉ đọc, không đẩy giá / phòng trống; chỉ ghi nhận lần nhập giá đối thủ gần nhất
    {
      const last = await this.prisma.otaRateObservation.findFirst({ orderBy: { capturedAt: 'desc' }, select: { capturedAt: true } });
      push('OTA_CHANNEL', { configured: false, lastSuccessAt: last?.capturedAt ?? null, lagMinutes: null, pending: 0, ok24h: 0, failed24h: 0, note: 'OneCMS chỉ đọc: PMS không đồng bộ giá, phòng trống ra kênh OTA (không có hàng đợi để chạy lại)' });
    }
    return out;
  }

  /** Chạy lại có giới hạn một hàng đợi */
  async resync(connector: ConnectorCode, trigger: 'AUTO' | 'MANUAL', actor?: AuthUser, lagMinutes: number | null = null) {
    if (!RESYNC_CONNECTORS.includes(connector)) throw new BadRequestException(`${CONNECTOR_LABEL[connector] ?? connector}: không có hàng đợi trong PMS để chạy lại`);
    const lim = this.limits();
    const run = await this.prisma.integrationResyncRun.create({ data: { connector, trigger, actor: actor?.username ?? 'system', lagMinutes } });
    let attempted = 0;
    let succeeded = 0;
    let failed = 0;
    let error: string | null = null;
    try {
      if (connector === 'EINVOICE') {
        const cutoff = new Date(Date.now() - (trigger === 'AUTO' ? lim.lagMinutes : 0) * 60_000);
        const rows = await this.prisma.eInvoice.findMany({ where: { status: EInvoiceStatus.PENDING, createdAt: { lte: cutoff } }, orderBy: { createdAt: 'asc' }, take: lim.resyncMax, select: { id: true } });
        for (const r of rows) {
          attempted++;
          const st = await this.einvoice.dispatch(r.id).catch((e) => ((error = (e as Error).message.slice(0, 300)), EInvoiceStatus.FAILED));
          if (st === EInvoiceStatus.ISSUED) succeeded++;
          else if (st === EInvoiceStatus.FAILED) failed++;
        }
      } else if (connector === 'OUTBOUND_WEBHOOKS') {
        const before = await this.prisma.webhookDelivery.count({ where: { status: WebhookStatus.DELIVERED } });
        attempted = (await this.hooks?.drain(lim.resyncMax)) ?? 0;
        succeeded = Math.max(0, (await this.prisma.webhookDelivery.count({ where: { status: WebhookStatus.DELIVERED } })) - before);
        failed = Math.max(0, attempted - succeeded);
      }
    } catch (e) {
      error = (e as Error).message.slice(0, 300);
    }
    const done = await this.prisma.integrationResyncRun.update({ where: { id: run.id }, data: { attempted, succeeded, failed, error, finishedAt: new Date() } });
    if (actor) await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: actor.username, action: 'integration.resync', entity: 'integration_resync_run', entityId: run.id, after: { connector, attempted, succeeded, failed } }));
    return done;
  }

  /** Một lượt giám sát: đo, tự chạy lại khi trễ, mở / đóng sự cố, báo quản trị khi kéo dài */
  async monitor(now = new Date()) {
    const unlock = await this.redis.tryLock('integration-health', 55_000);
    if (!unlock) return { busy: true, resynced: 0, escalated: 0 };
    try {
      const lim = this.limits();
      let snap = await this.snapshot(now);
      let resynced = 0;
      for (const c of snap) {
        if (needsResync(c.connector, c.lagMinutes, lim)) {
          await this.resync(c.connector, 'AUTO', undefined, c.lagMinutes);
          resynced++;
        }
      }
      if (resynced) snap = await this.snapshot(new Date());
      let escalated = 0;
      for (const c of snap) {
        const open = await this.prisma.integrationIncident.findFirst({ where: { connector: c.connector, resolvedAt: null } });
        if (c.status === 'OK' || c.status === 'NOT_CONFIGURED') {
          if (open) await this.prisma.integrationIncident.update({ where: { id: open.id }, data: { resolvedAt: now, lastStatus: c.status, lastSeenAt: now } });
          continue;
        }
        const detail = { lagMinutes: c.lagMinutes, pending: c.pending, ok24h: c.ok24h, failed24h: c.failed24h, failureRatePct: c.failureRatePct } as Prisma.InputJsonValue;
        const inc = open
          ? await this.prisma.integrationIncident.update({ where: { id: open.id }, data: { lastStatus: c.status, lastSeenAt: now, worstStatus: open.worstStatus === 'DOWN' ? 'DOWN' : c.status, detail } })
          : await this.prisma.integrationIncident.create({ data: { connector: c.connector, worstStatus: c.status, lastStatus: c.status, openedAt: now, lastSeenAt: now, detail } }).catch(() => null);
        if (!inc) continue;
        if (c.connector !== 'RESIDENCE_ASM' && shouldEscalate(inc.openedAt, inc.escalatedAt, now, lim)) {
          await this.escalate(inc.id, c, now);
          escalated++;
        }
      }
      escalated += await this.checkBackups(now);
      return { resynced, escalated, snapshot: snap };
    } finally {
      await unlock();
    }
  }

  /** Báo quản trị hệ thống (vai trò ADMIN; dự án không có SUPER_ADMIN): cảnh báo bảo mật, realtime tới từng quản trị, webhook cảnh báo */
  private async escalate(incidentId: string, c: ConnectorHealth, now: Date) {
    const title = `Kết nối ${c.label} ${c.statusLabel.toLowerCase()} kéo dài${c.lagMinutes ? `, trễ ${c.lagMinutes} phút` : ''}${c.failed24h ? `, ${c.failed24h} lỗi trong 24 giờ` : ''}`;
    const key = `integration:${incidentId}`;
    const alert = await this.prisma.securityAlert
      .create({ data: { kind: 'INTEGRATION_OUTAGE', severity: c.status === 'DOWN' ? 'CRITICAL' : 'HIGH', title, detail: { connector: c.connector, lagMinutes: c.lagMinutes, pending: c.pending, failed24h: c.failed24h } as Prisma.InputJsonValue, dedupeKey: key } })
      .catch(async () => this.prisma.securityAlert.findUniqueOrThrow({ where: { dedupeKey: key } }));
    await this.prisma.integrationIncident.update({ where: { id: incidentId }, data: { escalatedAt: now, securityAlertId: alert.id } });
    await this.notifyAdmins({ kind: 'integration.outage', connector: c.connector, status: c.status, severity: c.status === 'DOWN' ? 'CRITICAL' : 'HIGH', title });
  }

  /**
   * Sao lưu 3-2-1 (backup-status.ts): việc nào DOWN (lỗi, quá hạn) thì báo quản trị một lần mỗi ngày cho mỗi việc
   * (cảnh báo bảo mật BACKUP_FAILURE, realtime, ALERT_WEBHOOK_URL). WARN (PITR tắt, chưa có bản ngoài máy) chỉ hiện trên trang.
   */
  async checkBackups(now = new Date(), dir?: string): Promise<number> {
    const { configured, items } = await readBackupStatus(dir, now);
    if (!configured) return 0;
    let n = 0;
    for (const it of items.filter((x) => x.status === 'DOWN')) {
      const key = `backup:${it.job}:${now.toISOString().slice(0, 10)}`;
      const created = await this.prisma.securityAlert
        .create({ data: { kind: 'BACKUP_FAILURE', severity: 'CRITICAL', title: `${it.label}: ${it.detail}`.slice(0, 300), detail: { job: it.job, at: it.at, ageHours: it.ageHours } as Prisma.InputJsonValue, dedupeKey: key } })
        .catch(() => null);
      if (!created) continue; // đã báo hôm nay
      n++;
      await this.notifyAdmins({ kind: 'backup.failure', job: it.job, severity: 'CRITICAL', title: created.title });
    }
    return n;
  }

  private async notifyAdmins(payload: Record<string, unknown> & { kind: string }) {
    const admins = await this.prisma.userRole.findMany({ where: { role: Role.ADMIN }, select: { userId: true }, distinct: ['userId'] });
    if (admins.length) this.rt?.emit(admins.map((a) => `user:${a.userId}`), 'security.alert', payload);
    const url = process.env.ALERT_WEBHOOK_URL;
    if (url) await this.hooks?.enqueue(payload.kind, url, payload).catch((e) => this.log.warn(`Không gửi được cảnh báo: ${(e as Error).message}`));
  }

  /** Bảng sức khoẻ: trạng thái hiện tại, sự cố đang mở và gần đây, các lần chạy lại gần nhất, sao lưu 3-2-1 */
  async dashboard(now = new Date()) {
    const [snapshot, incidents, runs, backup] = await Promise.all([
      this.snapshot(now),
      this.prisma.integrationIncident.findMany({ orderBy: { openedAt: 'desc' }, take: 30 }),
      this.prisma.integrationResyncRun.findMany({ orderBy: { startedAt: 'desc' }, take: 30 }),
      readBackupStatus(undefined, now),
    ]);
    return { at: now, limits: this.limits(), connectors: snapshot, backup: backup as { configured: boolean; items: BackupItem[] }, incidents: incidents.map((i) => ({ ...i, label: CONNECTOR_LABEL[i.connector as ConnectorCode] ?? i.connector })), runs: runs.map((r) => ({ ...r, label: CONNECTOR_LABEL[r.connector as ConnectorCode] ?? r.connector })) };
  }

}
