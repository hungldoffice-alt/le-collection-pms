import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { runsBackground } from '../common/runtime-role';
import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma, Role } from '@lc/db';
import { promoConcentration } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { NON_CASH_SETTLEMENTS } from '../folio/folio.service';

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
  /** Phase 157: thu ngân giảm giá tay trên quá N% số folio / bill đã thanh toán trong ca */
  promoPct: num(process.env.PROMO_CONCENTRATION_PCT, 5),
  promoMinSettled: num(process.env.PROMO_CONCENTRATION_MIN_SETTLED, 20),
});
/** Phase 157: giảm giá tay theo người (giảm trừ folio, giảm giá bill, áp mã khuyến mãi khi đặt phòng) */
export const MANUAL_DISCOUNT_ACTIONS = ['folio.rebate', 'fnb.check.discount', 'reservation.promo'];
/** Folio / bill đã thanh toán xong trong ca */
export const SETTLE_ACTIONS = ['folio.close', 'fnb.check.settle'];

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
    // 2b. Hoàn tiền theo số tiền: chỉ chạy khi cơ sở đã đặt mức (mặc định tắt). Hoàn cọc ghi nhật ký là folio.deposit số âm
    if ((r.action === 'folio.refund' || r.action === 'folio.deposit') && r.actor && r.propertyId && r.entityId) out.push(...(await this.refundAmount({ ...r, actor: r.actor, propertyId: r.propertyId, entityId: r.entityId }, base)));
    // 3. Xuất dữ liệu cá nhân / khai báo lưu trú, cho ở nội bộ ngoài giờ
    if (OFF_HOURS_ACTIONS.includes(r.action) && isQuietHour(r.at, cfg.quiet)) {
      out.push({ ...base, kind: 'OFF_HOURS_SENSITIVE', severity: r.action === 'reservation.house_use' ? 'MEDIUM' : 'HIGH', title: `${r.actor ?? '?'} thực hiện ${LABEL[r.action] ?? r.action} lúc ${String(vnHour(r.at)).padStart(2, '0')}h (ngoài giờ)`, detail: { action: r.action, entity: r.entity, entityId: r.entityId }, dedupeKey: `offhours:${r.id}` });
    }
    // 4. Phase 157: lúc đóng ca: tỷ lệ folio / bill có giảm giá tay của thu ngân trên số đã thanh toán trong ca
    if (r.action === 'shift.close' && r.entityId) {
      const sh = await this.prisma.cashierShift.findUnique({ where: { id: r.entityId }, select: { id: true, username: true, propertyId: true, openedAt: true, closedAt: true } });
      if (sh) {
        const win = { gte: sh.openedAt, lte: sh.closedAt ?? r.at };
        const settledRows = await this.prisma.auditLog.findMany({ where: { actor: sh.username, propertyId: sh.propertyId, action: { in: SETTLE_ACTIONS }, at: win }, select: { entityId: true } });
        const settled = new Set(settledRows.map((x) => x.entityId).filter(Boolean)).size;
        const disc = await this.prisma.auditLog.findMany({ where: { actor: sh.username, propertyId: sh.propertyId, action: { in: MANUAL_DISCOUNT_ACTIONS }, at: win }, select: { action: true, entityId: true } });
        // giảm trừ folio ghi theo dòng folio: quy về folio
        const lineIds = disc.filter((d) => d.action === 'folio.rebate' && d.entityId).map((d) => d.entityId!);
        const lines = lineIds.length ? await this.prisma.folioLine.findMany({ where: { id: { in: lineIds } }, select: { folioId: true } }) : [];
        const docs = new Set([...lines.map((l) => `folio:${l.folioId}`), ...disc.filter((d) => d.action !== 'folio.rebate' && d.entityId).map((d) => `${d.action}:${d.entityId}`)]);
        const c = promoConcentration({ settled, discounted: docs.size, thresholdPct: cfg.promoPct, minSettled: cfg.promoMinSettled });
        if (c.breach) {
          out.push({ ...base, actor: sh.username, propertyId: sh.propertyId, kind: 'CASHIER_PROMO_CONCENTRATION_ALERT', severity: 'HIGH', title: `${sh.username} giảm giá tay trên ${docs.size}/${settled} folio / bill trong ca (${c.ratioPct}%, ngưỡng ${cfg.promoPct}%)`, detail: { shiftId: sh.id, settled, discounted: docs.size, ratioPct: c.ratioPct, thresholdPct: cfg.promoPct, minSettled: cfg.promoMinSettled }, dedupeKey: `promo_conc:${sh.id}` });
        }
      }
    }
    // 5. Phase 157: mã khuyến mãi có giới hạn bị dùng lại (phát hiện khi nhận phòng bằng giấy tờ đã xác minh)
    if (r.action === 'promo.identity_flag') {
      const a = (r.after ?? {}) as { code?: string; flags?: { code: string; reason: string }[] };
      out.push({ ...base, kind: 'PROMO_IDENTITY_DUPLICATE', severity: 'MEDIUM', title: `Đặt phòng ${a.code ?? ''}: ${(a.flags ?? []).map((f) => `${f.code}: ${f.reason}`).join('; ')}`.slice(0, 300), detail: { reservationId: r.entityId, flags: a.flags ?? [] }, dedupeKey: `promo_ident:${r.id}` });
    }
    return out;
  }

  /**
   * Cảnh báo theo số tiền hoàn: một khoản, hoặc tổng của một người trong ca (không mở ca thì 12 giờ gần nhất), chạm mức cơ sở đặt.
   * Chỉ báo sau khi đã hoàn, không chặn. Không tính huỷ phiếu thu ghi nhầm và khoản không phải tiền thật (công nợ, phiếu quà, điểm).
   */
  private async refundAmount(r: Log & { actor: string; propertyId: string; entityId: string }, base: Pick<NewAlert, 'actor' | 'propertyId' | 'auditLogId'>): Promise<NewAlert[]> {
    const set = await this.prisma.refundAlertSetting.findUnique({ where: { propertyId: r.propertyId } });
    if (!set || (set.singleLimit === null && set.shiftLimit === null)) return [];
    const real = { amount: { lt: 0n }, reversalOfId: null, method: { notIn: NON_CASH_SETTLEMENTS } };
    const p = await this.prisma.payment.findFirst({ where: { id: r.entityId, ...real }, select: { id: true, amount: true, method: true, createdAt: true, folioId: true } });
    if (!p) return [];
    const out: NewAlert[] = [];
    const vnd = (v: bigint) => `${v.toLocaleString('vi-VN')} ₫`;
    const amount = -p.amount;
    if (set.singleLimit !== null && amount >= set.singleLimit) {
      out.push({ ...base, kind: 'REFUND_AMOUNT', severity: 'HIGH', title: `${r.actor} hoàn một khoản ${vnd(amount)} (mức báo ${vnd(set.singleLimit)})`, detail: { paymentId: p.id, folioId: p.folioId, method: p.method, amount: amount.toString(), limit: set.singleLimit.toString() }, dedupeKey: `refund_one:${p.id}` });
    }
    if (set.shiftLimit !== null) {
      const shift = await this.prisma.cashierShift.findFirst({ where: { username: r.actor, propertyId: r.propertyId, openedAt: { lte: p.createdAt }, OR: [{ closedAt: null }, { closedAt: { gt: p.createdAt } }] }, orderBy: { openedAt: 'desc' }, select: { id: true, openedAt: true } });
      const since = shift?.openedAt ?? new Date(p.createdAt.getTime() - 12 * 3600_000);
      const total = -((await this.prisma.payment.aggregate({ where: { ...real, propertyId: r.propertyId, createdBy: r.actor, createdAt: { gte: since, lte: p.createdAt } }, _sum: { amount: true } }))._sum.amount ?? 0n);
      if (total >= set.shiftLimit) {
        const scope = shift ? `shift:${shift.id}` : `12h:${Math.floor(p.createdAt.getTime() / (12 * 3600_000))}`;
        out.push({ ...base, kind: 'REFUND_SHIFT_TOTAL', severity: 'HIGH', title: `${r.actor} đã hoàn tổng ${vnd(total)} ${shift ? 'trong ca' : 'trong 12 giờ'} (mức báo ${vnd(set.shiftLimit)})`, detail: { shiftId: shift?.id ?? null, total: total.toString(), limit: set.shiftLimit.toString(), lastPaymentId: p.id }, dedupeKey: `refund_sum:${r.propertyId}:${r.actor}:${scope}` });
      }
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
