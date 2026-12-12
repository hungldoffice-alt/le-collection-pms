import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { runsBackground } from '../common/runtime-role';
import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma, Role } from '@lc/db';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

/** Thao tác làm giảm doanh thu / tiền đã thu: đếm theo người trong một ca thu ngân */
export const MONEY_REDUCING_ACTIONS = ['folio.refund', 'folio.rebate', 'folio.adjustment', 'folio.payment_reversal', 'fnb.check.void', 'fnb.item.void', 'fnb.check.discount', 'voucher.void', 'sales.commission.void'];
/** Xuất dữ liệu cá nhân / khai báo lưu trú và cho ở nội bộ: cảnh báo khi làm ngoài giờ */
export const OFF_HOURS_ACTIONS = ['residence.export', 'privacy.export', 'reservation.house_use'];

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
export const anomalyConfig = () => ({
  loginFailMax: num(process.env.ALERT_LOGIN_FAIL_MAX, 5),
  loginFailWindowMin: num(process.env.ALERT_LOGIN_FAIL_WINDOW_MIN, 15),
  moneyActionMax: num(process.env.ALERT_VOID_REFUND_MAX, 5),
  /** giờ yên lặng theo giờ Việt Nam, dạng "22-6" (từ 22:00 đến trước 06:00) */
  quiet: (process.env.ALERT_QUIET_HOURS ?? '22-6').split('-').map((x) => Number(x)) as [number, number],
  webhook: process.env.ALERT_WEBHOOK_URL || null,
});

/** Giờ địa phương (Việt Nam, UTC+7, không đổi giờ mùa hè) */
export const vnHour = (d: Date) => (d.getUTCHours() + 7) % 24;
export function isQuietHour(d: Date, [from, to]: [number, number]) {
  const h = vnHour(d);
  return from > to ? h >= from || h < to : h >= from && h < to;
}

type Log = { id: bigint; at: Date; actor: string | null; propertyId: string | null; action: string; entity: string; entityId: string | null; after: Prisma.JsonValue };
type NewAlert = { kind: string; severity: 'HIGH' | 'MEDIUM'; actor: string | null; propertyId: string | null; title: string; detail: Record<string, unknown>; dedupeKey: string; auditLogId: bigint };

/**
 * Phase 23: bộ đánh giá bất thường chạy NGOÀI giao dịch nghiệp vụ.
 * Quét nhật ký đã ghi (chỉ những dòng đã commit, theo mốc id) mỗi 30 giây, nên không làm chậm hay làm hỏng thao tác gốc.
 * Mỗi cảnh báo có khoá chống trùng; gửi realtime cho cơ sở, và POST về ALERT_WEBHOOK_URL nếu cấu hình.
 */
@Injectable()
export class AnomalyService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(AnomalyService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground()) return; // Phase 52: bản sao chỉ phục vụ HTTP không chạy tác vụ nền
    if (process.env.NODE_ENV !== 'test') this.timer = setInterval(() => void this.scan().catch((e) => this.log.error(e)), 30_000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Quét các dòng nhật ký mới kể từ mốc; trả số dòng đã xét và cảnh báo mới */
  async scan(limit = 2000) {
    if (this.running) return { scanned: 0, alerts: 0 };
    this.running = true;
    try {
      const cur = await this.prisma.securityScanCursor.upsert({ where: { id: 1 }, create: { id: 1, lastId: 0n }, update: {} });
      const rows: Log[] = await this.prisma.auditLog.findMany({
        where: { id: { gt: cur.lastId } },
        orderBy: { id: 'asc' },
        take: limit,
        select: { id: true, at: true, actor: true, propertyId: true, action: true, entity: true, entityId: true, after: true },
      });
      if (!rows.length) return { scanned: 0, alerts: 0 };
      const cfg = anomalyConfig();
      const found: NewAlert[] = [];
      for (const r of rows) found.push(...(await this.evaluate(r, cfg)));
      let created = 0;
      for (const a of found) {
        const res = await this.prisma.securityAlert.createMany({ data: [{ ...a, detail: a.detail as Prisma.InputJsonValue }], skipDuplicates: true });
        if (res.count) {
          created++;
          await this.notify(a, cfg.webhook);
        }
      }
      await this.prisma.securityScanCursor.update({ where: { id: 1 }, data: { lastId: rows[rows.length - 1].id } });
      return { scanned: rows.length, alerts: created };
    } finally {
      this.running = false;
    }
  }

  private async evaluate(r: Log, cfg: ReturnType<typeof anomalyConfig>): Promise<NewAlert[]> {
    const out: NewAlert[] = [];
    const base = { actor: r.actor, propertyId: r.propertyId, auditLogId: r.id };
    // 1a. Sai mật khẩu liên tiếp
    if ((r.action === 'auth.login_failed' || r.action === 'auth.login_locked') && r.actor) {
      const since = new Date(r.at.getTime() - cfg.loginFailWindowMin * 60_000);
      const n = await this.prisma.auditLog.count({ where: { actor: r.actor, action: { in: ['auth.login_failed', 'auth.login_locked'] }, at: { gte: since, lte: r.at } } });
      if (n >= cfg.loginFailMax) {
        const bucket = Math.floor(r.at.getTime() / (cfg.loginFailWindowMin * 60_000));
        out.push({ ...base, kind: 'LOGIN_FAILED_REPEAT', severity: 'HIGH', title: `Tài khoản ${r.actor} nhập sai mật khẩu ${n} lần trong ${cfg.loginFailWindowMin} phút`, detail: { count: n, windowMin: cfg.loginFailWindowMin, ip: ip(r.after) }, dedupeKey: `login_fail:${r.actor}:${bucket}` });
      }
    }
    // 1b. Quản lý / quản trị đăng nhập từ thiết bị lạ (IP + trình duyệt chưa từng dùng)
    if (r.action === 'auth.login' && r.actor && r.entityId) {
      const roles = await this.prisma.userRole.findMany({ where: { userId: r.entityId, role: { in: [Role.MANAGER, Role.ADMIN] } }, select: { role: true } });
      const dev = r.after as { ip?: string; ua?: string } | null;
      if (roles.length && dev && (dev.ip || dev.ua)) {
        const prev = await this.prisma.auditLog.findMany({ where: { actor: r.actor, action: 'auth.login', id: { lt: r.id } }, select: { after: true }, orderBy: { id: 'desc' }, take: 500 });
        const known = prev.some((p) => { const d = p.after as { ip?: string; ua?: string } | null; return !!d && d.ip === dev.ip && d.ua === dev.ua; });
        // lần đăng nhập đầu tiên có ghi thiết bị thì chỉ ghi nhận, không cảnh báo
        const hadDevice = prev.some((p) => !!p.after);
        if (!known && hadDevice) out.push({ ...base, kind: 'LOGIN_NEW_DEVICE', severity: 'HIGH', title: `${r.actor} (${roles.map((x) => x.role).join(', ')}) đăng nhập từ thiết bị lạ`, detail: { ip: dev.ip, ua: dev.ua }, dedupeKey: `new_device:${r.id}` });
      }
    }
    // 2. Huỷ / hoàn / giảm giá dồn dập trong một ca
    if (MONEY_REDUCING_ACTIONS.includes(r.action) && r.actor) {
      const shift = await this.prisma.cashierShift.findFirst({ where: { username: r.actor, openedAt: { lte: r.at }, OR: [{ closedAt: null }, { closedAt: { gte: r.at } }] }, orderBy: { openedAt: 'desc' }, select: { id: true, openedAt: true } });
      const since = shift?.openedAt ?? new Date(r.at.getTime() - 12 * 3600_000);
      const n = await this.prisma.auditLog.count({ where: { actor: r.actor, action: { in: MONEY_REDUCING_ACTIONS }, at: { gte: since, lte: r.at } } });
      if (n >= cfg.moneyActionMax) {
        const scope = shift ? `shift:${shift.id}` : `12h:${Math.floor(r.at.getTime() / (12 * 3600_000))}`;
        out.push({ ...base, kind: 'VOID_REFUND_BURST', severity: 'HIGH', title: `${r.actor} đã huỷ / hoàn / giảm giá ${n} lần ${shift ? 'trong ca' : 'trong 12 giờ'}`, detail: { count: n, threshold: cfg.moneyActionMax, shiftId: shift?.id ?? null, lastAction: r.action }, dedupeKey: `money:${r.actor}:${scope}` });
      }
    }
    // 3. Xuất dữ liệu cá nhân / khai báo lưu trú, cho ở nội bộ ngoài giờ
    if (OFF_HOURS_ACTIONS.includes(r.action) && isQuietHour(r.at, cfg.quiet)) {
      out.push({ ...base, kind: 'OFF_HOURS_SENSITIVE', severity: r.action === 'reservation.house_use' ? 'MEDIUM' : 'HIGH', title: `${r.actor ?? '?'} thực hiện ${LABEL[r.action] ?? r.action} lúc ${String(vnHour(r.at)).padStart(2, '0')}h (ngoài giờ)`, detail: { action: r.action, entity: r.entity, entityId: r.entityId }, dedupeKey: `offhours:${r.id}` });
    }
    return out;
  }

  private async notify(a: NewAlert, webhook: string | null) {
    const payload = { kind: a.kind, severity: a.severity, title: a.title, actor: a.actor, propertyId: a.propertyId };
    if (a.propertyId) this.rt?.emit([`property:${a.propertyId}`], 'security.alert', payload);
    if (!webhook) return;
    // Phase 68: qua hàng đợi webhook (thử lại, hàng chết, gửi lại tay)
    await this.hooks?.enqueue('security.alert', webhook, payload).catch((e) => this.log.warn(`Xếp cảnh báo vào hàng đợi webhook lỗi: ${(e as Error).message}`));
  }

  async list(o: { open?: boolean; take?: number }) {
    const rows = await this.prisma.securityAlert.findMany({ where: o.open ? { ackAt: null } : {}, orderBy: { createdAt: 'desc' }, take: Math.min(o.take ?? 200, 500) });
    return rows.map((r) => ({ ...r, auditLogId: r.auditLogId?.toString() ?? null }));
  }

  openCount() {
    return this.prisma.securityAlert.count({ where: { ackAt: null } });
  }

  async ack(id: string, actor: string, note?: string) {
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.securityAlert.findUnique({ where: { id } });
      if (!a) throw new NotFoundException('Không tìm thấy cảnh báo');
      if (a.ackAt) return { ok: true, already: true };
      await tx.securityAlert.update({ where: { id }, data: { ackAt: new Date(), ackBy: actor, ackNote: note ?? null } });
      await this.audit.log(tx, { actor, propertyId: a.propertyId ?? undefined, action: 'security.alert_ack', entity: 'security_alert', entityId: id, after: { kind: a.kind, note } });
      return { ok: true };
    });
  }
}

const LABEL: Record<string, string> = { 'residence.export': 'xuất khai báo lưu trú', 'privacy.export': 'xuất dữ liệu cá nhân khách', 'reservation.house_use': 'cho ở nội bộ' };
const ip = (v: Prisma.JsonValue) => (v && typeof v === 'object' && !Array.isArray(v) ? ((v as { ip?: string }).ip ?? null) : null);
