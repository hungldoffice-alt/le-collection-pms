import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ArDunningStage, ArInvoiceStatus, Role } from '@lc/db';
import { addDays, agingBucket, daysPastDue, DUNNING_LABEL, dunningStage, fmtDate, fromDbDate, shouldCreditHold, toDbDate, type AgingBucket, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { legalEntityFor } from '../common/legal-entity';
import { runsBackground } from '../common/runtime-role';
import { EmailProvider } from '../messaging/providers';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { creditHoldDays } from './ar-invoice';

const vnToday = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
const vnd = (n: bigint) => n.toLocaleString('vi-VN');
const BUCKETS: AgingBucket[] = ['current', 'd0_30', 'd31_60', 'd61_90', 'd90_plus'];
type Bk = Record<AgingBucket | 'total', bigint>;
const zero = (): Bk => ({ current: 0n, d0_30: 0n, d31_60: 0n, d61_90: 0n, d90_plus: 0n, total: 0n });

/**
 * Phase 89: tuổi nợ theo pháp nhân / cơ sở, nhắc nợ theo mốc và khoá tín dụng.
 * - Nhắc nợ (sao kê SOA qua email billing_email / email của đối tác) ở mốc T-3, T+1, T+15; mỗi hoá đơn mỗi mốc một lần
 *   (UNIQUE invoice_id + stage). Thư lỗi / chưa có email được thử lại ở lượt sau.
 * - Đối tác còn hoá đơn quá hạn > AR_CREDIT_HOLD_DAYS (mặc định 30) => đánh dấu CREDIT_HOLD; chặn thật nằm ở assertAgentCreditTx
 *   (chuyển công nợ, đặt phòng trả sau), tính theo dữ liệu hiện tại. Thu đủ là tự gỡ.
 * - Quản trị hệ thống (ADMIN) cho vượt có thời hạn (tối đa 30 ngày), có lý do, ghi nhật ký.
 */
@Injectable()
export class DunningService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Dunning');
  private timer?: NodeJS.Timeout;
  readonly email = new EmailProvider();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = Number(process.env.AR_DUNNING_INTERVAL_MS ?? 6 * 3600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.run().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Hoá đơn công nợ còn mở (đến ngày asOf) kèm số còn nợ và số ngày quá hạn */
  private async openInvoices(asOf: IsoDate, where: { propertyId?: string; agentId?: string } = {}) {
    const inv = await this.prisma.arInvoice.findMany({
      where: { status: { not: ArInvoiceStatus.VOID }, issueDate: { lte: toDbDate(asOf) }, ...where },
      include: { agent: { select: { id: true, code: true, name: true, email: true, billingEmail: true } }, allocations: { where: { unappliedAt: null }, select: { amount: true } } },
      orderBy: { dueDate: 'asc' },
    });
    return inv
      .map((i) => ({ ...i, open: i.amount - i.allocations.reduce((a, x) => a + x.amount, 0n), late: daysPastDue(fromDbDate(i.dueDate), asOf) }))
      .filter((i) => i.open > 0n);
  }

  /** Tuổi nợ phải thu theo pháp nhân, cơ sở, đối tác: 0–30, 31–60, 61–90, trên 90 ngày quá hạn (và phần chưa đến hạn) */
  async aging(asOf?: string, propertyId?: string) {
    const d = (asOf ?? vnToday()) as IsoDate;
    const open = await this.openInvoices(d, propertyId ? { propertyId } : {});
    const props = new Map((await this.prisma.property.findMany({ select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const entities = new Map<string, Awaited<ReturnType<typeof legalEntityFor>>>();
    for (const pid of new Set(open.map((i) => i.propertyId))) entities.set(pid, await legalEntityFor(this.prisma, pid));
    const rows = new Map<string, { entity: string; entityTaxCode: string; propertyId: string; property: string; agentCode: string; agent: string } & Bk>();
    const byEntity = new Map<string, { entity: string; taxCode: string } & Bk>();
    const byProperty = new Map<string, { propertyId: string; property: string; entity: string } & Bk>();
    const total = zero();
    const add = (b: Bk, k: AgingBucket, v: bigint) => { b[k] += v; b.total += v; };
    for (const i of open) {
      const e = entities.get(i.propertyId)!;
      const k = agingBucket(i.late);
      const key = `${i.propertyId}|${i.agentId}`;
      const r = rows.get(key) ?? { entity: e.name, entityTaxCode: e.taxCode, propertyId: i.propertyId, property: props.get(i.propertyId) ?? i.propertyId, agentCode: i.agent.code, agent: i.agent.name, ...zero() };
      add(r, k, i.open);
      rows.set(key, r);
      const ek = e.taxCode || e.name;
      const er = byEntity.get(ek) ?? { entity: e.name, taxCode: e.taxCode, ...zero() };
      add(er, k, i.open);
      byEntity.set(ek, er);
      const pr = byProperty.get(i.propertyId) ?? { propertyId: i.propertyId, property: props.get(i.propertyId) ?? i.propertyId, entity: e.name, ...zero() };
      add(pr, k, i.open);
      byProperty.set(i.propertyId, pr);
      add(total, k, i.open);
    }
    const sort = <T extends { total: bigint }>(xs: T[]) => xs.sort((a, b) => (b.total > a.total ? 1 : b.total < a.total ? -1 : 0));
    return { asOf: d, buckets: BUCKETS, rows: sort([...rows.values()]), byEntity: sort([...byEntity.values()]), byProperty: sort([...byProperty.values()]), total };
  }

  /** Đối tác có nợ quá hạn: số ngày quá hạn lâu nhất, đang khoá, được vượt đến khi nào, các lần nhắc gần nhất */
  async holds(asOf?: string) {
    const d = (asOf ?? vnToday()) as IsoDate;
    const open = await this.openInvoices(d);
    const agents = await this.prisma.salesAgent.findMany({
      where: { OR: [{ id: { in: [...new Set(open.map((i) => i.agentId))] } }, { creditHoldAt: { not: null } }] },
      select: { id: true, code: true, name: true, creditHoldAt: true, creditHoldReason: true, creditOverrideUntil: true, creditOverrideBy: true, creditOverrideReason: true, billingEmail: true, email: true, dunningNotices: { orderBy: { createdAt: 'desc' }, take: 5, select: { stage: true, status: true, sentTo: true, error: true, createdAt: true, invoiceId: true } } },
      orderBy: { name: 'asc' },
    });
    const limit = creditHoldDays();
    return {
      asOf: d,
      holdDays: limit,
      agents: agents.map((a) => {
        const mine = open.filter((i) => i.agentId === a.id);
        const maxLate = mine.reduce((m, i) => Math.max(m, i.late), 0);
        const overridden = !!a.creditOverrideUntil && a.creditOverrideUntil > new Date();
        return {
          id: a.id, code: a.code, name: a.name, hasEmail: !!(a.billingEmail || a.email),
          outstanding: mine.reduce((s, i) => s + i.open, 0n), overdue: mine.filter((i) => i.late > 0).reduce((s, i) => s + i.open, 0n), maxLate,
          onHold: shouldCreditHold(maxLate, limit), holdSince: a.creditHoldAt, holdReason: a.creditHoldReason,
          override: overridden ? { until: a.creditOverrideUntil, by: a.creditOverrideBy, reason: a.creditOverrideReason } : null,
          notices: a.dunningNotices,
        };
      }).filter((a) => a.outstanding > 0n || a.holdSince),
    };
  }

  /** Lượt quét: gửi sao kê theo mốc và cập nhật cờ khoá tín dụng. asOf dùng cho kiểm thử / chạy lại. */
  async run(asOf?: string, actor = 'system') {
    const unlock = await this.redis.tryLock('ar-dunning', 300_000);
    if (!unlock) return { busy: true, sent: 0, skipped: 0, failed: 0, held: 0, released: 0 };
    try {
      const d = (asOf ?? vnToday()) as IsoDate;
      // hoá đơn đến hạn trong 3 ngày tới hoặc đã quá hạn
      const open = (await this.openInvoices(d)).filter((i) => fromDbDate(i.dueDate) <= addDays(d, 3));
      const existing = await this.prisma.arDunningNotice.findMany({ where: { invoiceId: { in: open.map((i) => i.id) } }, select: { id: true, invoiceId: true, stage: true, status: true } });
      const groups = new Map<string, { agent: (typeof open)[number]['agent']; stage: ArDunningStage; items: typeof open }>();
      for (const i of open) {
        const st = dunningStage(i.late) as ArDunningStage | null;
        if (!st) continue;
        const ex = existing.find((x) => x.invoiceId === i.id && x.stage === st);
        if (ex?.status === 'SENT') continue;
        const key = `${i.agentId}|${st}`;
        const g = groups.get(key) ?? { agent: i.agent, stage: st, items: [] };
        g.items.push(i);
        groups.set(key, g);
      }
      let sent = 0, skipped = 0, failed = 0;
      for (const g of groups.values()) {
        const to = g.agent.billingEmail || g.agent.email;
        const all = await this.openInvoices(d, { agentId: g.agent.id });
        let status: 'SENT' | 'SKIPPED' | 'FAILED';
        let error: string | null = null;
        if (!to) { status = 'SKIPPED'; error = 'Đối tác chưa có email nhận sao kê'; }
        else if (!this.email.configured()) { status = 'SKIPPED'; error = 'Chưa cấu hình máy chủ gửi email (SMTP_URL)'; }
        else {
          const r = await this.email.send(to, this.subject(g.stage, g.agent.name), this.soaText(g.stage, g.agent.name, d, g.items, all));
          status = r.ok ? 'SENT' : 'FAILED';
          error = r.ok ? null : r.error ?? 'Gửi lỗi';
        }
        if (status === 'SENT') sent++; else if (status === 'FAILED') failed++; else skipped++;
        for (const i of g.items) {
          await this.prisma.arDunningNotice.upsert({
            where: { invoiceId_stage: { invoiceId: i.id, stage: g.stage } },
            create: { invoiceId: i.id, agentId: g.agent.id, stage: g.stage, status, sentTo: to ?? null, error },
            update: { status, sentTo: to ?? null, error, createdAt: new Date() },
          });
        }
      }
      // Cờ khoá tín dụng: đặt khi quá ngưỡng, gỡ khi đã hết hoá đơn quá ngưỡng
      const limit = creditHoldDays();
      const maxLate = new Map<string, number>();
      for (const i of await this.openInvoices(d)) maxLate.set(i.agentId, Math.max(maxLate.get(i.agentId) ?? 0, i.late));
      let held = 0, released = 0;
      const flagged = await this.prisma.salesAgent.findMany({ where: { OR: [{ id: { in: [...maxLate.keys()] } }, { creditHoldAt: { not: null } }] }, select: { id: true, name: true, creditHoldAt: true } });
      for (const a of flagged) {
        const late = maxLate.get(a.id) ?? 0;
        const hold = shouldCreditHold(late, limit);
        if (hold && !a.creditHoldAt) {
          const reason = `Hoá đơn công nợ quá hạn ${late} ngày (ngưỡng ${limit} ngày)`;
          await this.prisma.$transaction(async (tx) => {
            await tx.salesAgent.update({ where: { id: a.id }, data: { creditHoldAt: new Date(), creditHoldReason: reason } });
            await this.audit.log(tx, { actor, action: 'ar.credit_hold', entity: 'sales_agent', entityId: a.id, after: { reason, maxLate: late } });
          });
          held++;
        } else if (!hold && a.creditHoldAt) {
          await this.prisma.$transaction(async (tx) => {
            await tx.salesAgent.update({ where: { id: a.id }, data: { creditHoldAt: null, creditHoldReason: null } });
            await this.audit.log(tx, { actor, action: 'ar.credit_release', entity: 'sales_agent', entityId: a.id, before: { creditHoldAt: a.creditHoldAt }, after: { maxLate: late } });
          });
          released++;
        }
      }
      return { busy: false, asOf: d, sent, skipped, failed, held, released };
    } finally {
      await unlock();
    }
  }

  private subject(stage: ArDunningStage, agent: string) {
    return stage === 'T_MINUS_3' ? `[Le Collection] Sao kê công nợ sắp đến hạn - ${agent}` : `[Le Collection] Nhắc thanh toán công nợ quá hạn - ${agent}`;
  }

  private soaText(stage: ArDunningStage, agent: string, asOf: IsoDate, due: { invoiceNo: string; guestName: string | null; issueDate: Date; dueDate: Date; open: bigint; late: number }[], all: { invoiceNo: string; dueDate: Date; open: bigint; late: number }[]) {
    const lines = due.map((i) => `- ${i.invoiceNo} | ${i.guestName ?? ''} | ngày ${fmtDate(fromDbDate(i.issueDate))} | hạn ${fmtDate(fromDbDate(i.dueDate))} | còn ${vnd(i.open)} VND${i.late > 0 ? ` | quá hạn ${i.late} ngày` : ''}`);
    const total = all.reduce((a, i) => a + i.open, 0n);
    const overdue = all.filter((i) => i.late > 0).reduce((a, i) => a + i.open, 0n);
    return [
      `Kính gửi ${agent},`,
      '',
      `${DUNNING_LABEL[stage]}: Le Collection gửi sao kê công nợ tính đến ngày ${fmtDate(asOf)}.`,
      '',
      'Hoá đơn cần thanh toán:',
      ...lines,
      '',
      `Tổng dư nợ: ${vnd(total)} VND, trong đó quá hạn ${vnd(overdue)} VND.`,
      stage === 'T_PLUS_15' ? `Lưu ý: công nợ quá hạn trên ${creditHoldDays()} ngày sẽ tạm ngừng nhận đặt phòng trả sau cho đến khi thanh toán.` : '',
      '',
      'Nếu quý đối tác đã thanh toán, xin bỏ qua thư này và gửi chứng từ để chúng tôi đối chiếu.',
      'Trân trọng,',
      'Phòng Kế toán - Le Collection',
    ].filter((x, i, a) => !(x === '' && a[i - 1] === '')).join('\n');
  }

  /** Quản trị hệ thống cho đối tác bị khoá tạm vượt đến một ngày (tối đa 30 ngày), bắt buộc lý do */
  async override(agentId: string, dto: { until: string; reason: string }, u: AuthUser) {
    if (!u.roles.some((r) => r.role === Role.ADMIN && r.propertyId === null)) throw new ForbiddenException('Chỉ quản trị hệ thống được cho vượt khoá tín dụng');
    const reason = (dto.reason ?? '').trim();
    if (reason.length < 10) throw new BadRequestException('Nhập lý do cho vượt (ít nhất 10 ký tự)');
    const today = vnToday();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.until) || dto.until < today || dto.until > addDays(today, 30)) throw new BadRequestException('Hạn cho vượt từ hôm nay đến tối đa 30 ngày');
    const a = await this.prisma.salesAgent.findUnique({ where: { id: agentId } });
    if (!a) throw new NotFoundException('Không có đối tác');
    // hết ngày cho vượt theo giờ Việt Nam
    const until = new Date(`${dto.until}T23:59:59+07:00`);
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.salesAgent.update({ where: { id: agentId }, data: { creditOverrideUntil: until, creditOverrideBy: u.username, creditOverrideReason: reason }, select: { id: true, name: true, creditOverrideUntil: true } });
      await this.audit.log(tx, { actor: u.username, action: 'ar.credit_override', entity: 'sales_agent', entityId: agentId, before: { creditOverrideUntil: a.creditOverrideUntil }, after: { creditOverrideUntil: until, reason }, sensitive: true });
      return out;
    });
  }

  /** Huỷ cho vượt sớm */
  async endOverride(agentId: string, u: AuthUser) {
    if (!u.roles.some((r) => r.role === Role.ADMIN && r.propertyId === null)) throw new ForbiddenException('Chỉ quản trị hệ thống');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.salesAgent.update({ where: { id: agentId }, data: { creditOverrideUntil: null }, select: { id: true } });
      await this.audit.log(tx, { actor: u.username, action: 'ar.credit_override_end', entity: 'sales_agent', entityId: agentId, sensitive: true });
      return out;
    });
  }
}
