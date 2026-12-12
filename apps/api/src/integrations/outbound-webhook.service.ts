import { LockdownState } from '../common/lockdown-state';
import { Injectable, Logger, NotFoundException, Optional, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, WebhookStatus } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { PrismaService } from '../prisma/prisma.service';
import { backoffMs, delivered, signWebhook, webhookMaxAttempts } from './webhook-policy';

/**
 * Phase 68: mọi webhook gửi ra ngoài (cảnh báo bảo mật, giấy phép, điện nước, khách chấm thấp, ngoại lệ Night Audit, nhân sự)
 * đi qua bảng webhook_deliveries: gửi ngay một lần, lỗi thì thử lại theo lũy thừa 2, hết WEBHOOK_MAX_ATTEMPTS lần thì vào
 * hàng chết (DEAD) để quản trị xem lỗi và gửi lại tay / hàng loạt. Khởi động lại máy không mất bản tin.
 */
@Injectable()
export class OutboundWebhookService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('OutboundWebhook');
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, @Optional() private readonly lockdown?: LockdownState) {}

  onModuleInit() {
    if (!runsBackground()) return;
    const every = +(process.env.WEBHOOK_POLL_MS ?? 15_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.drain().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Xếp bản tin vào hàng đợi. url rỗng (chưa cấu hình) thì bỏ qua. Trả về id bản tin. */
  async enqueue(topic: string, url: string | undefined | null, payload: Record<string, unknown>, opt: { immediate?: boolean } = {}) {
    const u = url?.trim();
    if (!u || !/^https?:\/\//.test(u)) return null;
    const row = await this.prisma.webhookDelivery.create({ data: { topic, url: u, payload: JSON.parse(JSON.stringify({ ...payload, at: new Date().toISOString() })) as Prisma.InputJsonValue } });
    if (opt.immediate !== false) void this.attempt(row.id).catch((e) => this.log.warn(String(e)));
    return row.id;
  }

  /** Lấy các bản tin đến hạn (khoá SKIP LOCKED để nhiều worker không gửi trùng) rồi gửi */
  async drain(limit = 20) {
    // Phase 76: khoá khẩn cấp thì tạm ngừng gửi ra ngoài; bản tin vẫn nằm trong hàng đợi, gửi tiếp khi mở khoá
    if (this.lockdown && (await this.lockdown.active())) return 0;
    const ids = await this.claim(limit);
    for (const id of ids) await this.send(id);
    return ids.length;
  }

  private async claim(limit: number, only?: string) {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE webhook_deliveries SET next_attempt_at = now() + interval '5 minutes'
      WHERE id IN (
        SELECT id FROM webhook_deliveries
        WHERE status = 'PENDING' AND next_attempt_at <= now() ${only ? Prisma.sql`AND id = ${only}::uuid` : Prisma.empty}
        ORDER BY next_attempt_at LIMIT ${limit} FOR UPDATE SKIP LOCKED)
      RETURNING id`;
    return rows.map((r) => r.id);
  }

  /** Thử gửi ngay một bản tin (nếu đang đến hạn và chưa có ai cầm) */
  async attempt(id: string) {
    if (this.lockdown && (await this.lockdown.active())) return;
    const [got] = await this.claim(1, id);
    if (got) await this.send(got);
  }

  private async send(id: string) {
    const d = await this.prisma.webhookDelivery.findUnique({ where: { id } });
    if (!d || d.status !== WebhookStatus.PENDING) return;
    const body = JSON.stringify({ id: d.id, topic: d.topic, ...(d.payload as Record<string, unknown>) });
    const ts = Math.floor(Date.now() / 1000).toString();
    const headers: Record<string, string> = { 'content-type': 'application/json', 'x-lc-delivery': d.id, 'x-lc-topic': d.topic, 'x-lc-timestamp': ts };
    const secret = process.env.WEBHOOK_SIGNING_SECRET;
    if (secret) headers['x-lc-signature'] = signWebhook(secret, ts, body);
    let status: number | null = null;
    let error: string | null = null;
    try {
      const r = await fetch(d.url, { method: 'POST', headers, body, signal: AbortSignal.timeout(Number(process.env.WEBHOOK_TIMEOUT_MS ?? 5000)) });
      status = r.status;
      if (!delivered(r.status)) error = `HTTP ${r.status}`;
    } catch (e) {
      error = ((e as Error).message || 'lỗi kết nối').slice(0, 300);
    }
    const attempts = d.attempts + 1;
    if (!error) {
      await this.prisma.webhookDelivery.update({ where: { id }, data: { status: WebhookStatus.DELIVERED, attempts, deliveredAt: new Date(), lastHttpStatus: status, lastError: null } });
      return;
    }
    const dead = attempts >= webhookMaxAttempts();
    await this.prisma.webhookDelivery.update({
      where: { id },
      data: { attempts, lastError: error, lastHttpStatus: status, status: dead ? WebhookStatus.DEAD : WebhookStatus.PENDING, nextAttemptAt: new Date(Date.now() + (dead ? 0 : backoffMs(attempts))) },
    });
    if (dead) this.log.warn(`Webhook ${d.topic} ${id} vào hàng chết sau ${attempts} lần: ${error}`);
  }

  async list(q: { status?: WebhookStatus; topic?: string; page?: number }) {
    const where: Prisma.WebhookDeliveryWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.topic ? { topic: q.topic } : {}) };
    const page = Math.max(q.page ?? 1, 1);
    const [rows, total, groups] = await Promise.all([
      this.prisma.webhookDelivery.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50, skip: (page - 1) * 50, select: { id: true, topic: true, url: true, status: true, attempts: true, nextAttemptAt: true, lastError: true, lastHttpStatus: true, createdAt: true, deliveredAt: true, replayCount: true, replayedBy: true } }),
      this.prisma.webhookDelivery.count({ where }),
      this.prisma.webhookDelivery.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    // URL có thể mang mã bí mật trong query: chỉ hiện host + đường dẫn
    const safe = (u: string) => { try { const x = new URL(u); return `${x.protocol}//${x.host}${x.pathname}`; } catch { return '(URL lỗi)'; } };
    return { rows: rows.map((r) => ({ ...r, url: safe(r.url) })), total, page, counts: Object.fromEntries(groups.map((g) => [g.status, g._count._all])) };
  }

  /** Gửi lại: bản tin DEAD (hoặc PENDING đang chờ) về PENDING, đếm lại số lần thử từ 0 */
  async replay(ids: string[] | null, topic: string | undefined, u: AuthUser) {
    const where: Prisma.WebhookDeliveryWhereInput = ids?.length ? { id: { in: ids }, status: { in: [WebhookStatus.DEAD, WebhookStatus.PENDING] } } : { status: WebhookStatus.DEAD, ...(topic ? { topic } : {}) };
    const targets = await this.prisma.webhookDelivery.findMany({ where, select: { id: true }, take: 500, orderBy: { createdAt: 'asc' } });
    if (ids?.length === 1 && !targets.length) throw new NotFoundException('Không có bản tin chờ gửi lại');
    const tid = targets.map((t) => t.id);
    const r = await this.prisma.$transaction(async (tx) => {
      const r = await tx.webhookDelivery.updateMany({ where: { id: { in: tid } }, data: { status: WebhookStatus.PENDING, attempts: 0, nextAttemptAt: new Date(), replayCount: { increment: 1 }, replayedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'webhook.replay', entity: 'webhook_delivery', entityId: tid.length === 1 ? tid[0] : undefined, after: { count: r.count, topic: topic ?? null, ids: tid.slice(0, 20) } });
      return r;
    });
    void this.drain(Math.min(r.count, 50)).catch((e) => this.log.warn(String(e)));
    return { replayed: r.count };
  }
}
