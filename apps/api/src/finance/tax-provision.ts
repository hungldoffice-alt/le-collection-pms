import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Prisma, Role, StatutoryStatus } from '@lc/db';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import {
  addDays, allocateByWeight, attributePayments, citAnnualCheck, citProvisionalSchedule, citQuartersOfYear, citRateBp, fiscalYearOf, fiscalYearRange, fmtDate, fromDbDate, parseHolidays, periodLabel,
  statutoryDue, STATUTORY_LABEL, TAX_FUNDING_ALERT_DAYS_DEFAULT, taxFundingAlertDue, toDbDate, vatPeriodsOfYear, vatSchedule, type IsoDate, type StatutoryKindCode, type TaxPeriod,
} from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { OutboundWebhookService } from '../integrations/outbound-webhook.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { RedisService } from '../redis/redis.service';
import { StatutoryService, type EntityScope } from '../statutory/statutory.service';

const FIN = [Role.ACCOUNTANT, Role.MANAGER];
const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
const holidays = () => parseHolidays(process.env.STATUTORY_HOLIDAYS);
export const taxAlertDays = () => {
  const n = Number(process.env.TAX_FUNDING_ALERT_DAYS ?? TAX_FUNDING_ALERT_DAYS_DEFAULT);
  return Number.isInteger(n) && n >= 1 && n <= 60 ? n : TAX_FUNDING_ALERT_DAYS_DEFAULT;
};
const sumMap = (m: Map<string, bigint>, k: string, v: bigint) => m.set(k, (m.get(k) ?? 0n) + v);
const monthOf = (d: Date | string) => (typeof d === 'string' ? d : fromDbDate(d)).slice(0, 7);

export class TaxAdjustmentDto {
  @IsString() @MaxLength(60) entityKey!: string;
  @Type(() => Number) @IsInt() @Min(2000) @Max(2100) fiscalYear!: number;
  @IsIn(['ADD_BACK', 'DEDUCT']) kind!: 'ADD_BACK' | 'DEDUCT';
  @Matches(/^[1-9]\d{0,14}$/, { message: 'Số tiền là số nguyên dương (đồng)' }) amount!: string;
  @IsString() @MinLength(10) @MaxLength(500) reason!: string;
  @IsOptional() @IsString() @MaxLength(120) ref?: string;
}
export class TaxVoidDto {
  @IsString() @MinLength(10) @MaxLength(500) reason!: string;
}
class TaxProvisionQuery {
  @IsOptional() @IsString() @MaxLength(60) entityKey?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year?: number;
}

type Profile = { vatPeriod: 'MONTHLY' | 'QUARTERLY'; fiscalYearEndMonth: number; citRateBp: number | null; isActive: boolean };
interface MonthRow { month: string; pid: string; vat_out: bigint; vat_in: bigint; profit: bigint; revenue: bigint }
interface PayRow { d: Date; code: string; pid: string; amount: bigint }

export interface TaxEarmark {
  entityKey: string;
  entity: string;
  kind: 'VAT' | 'CIT_PROVISIONAL';
  period: string;
  dueDate: IsoDate;
  amount: bigint;
  /** kỳ còn đang chạy: số tạm tính đến hôm nay */
  estimated: boolean;
  byProperty: Map<string, bigint>;
}

/**
 * Phase 152: dự phòng thuế theo pháp nhân.
 * GTGT phải nộp từng kỳ theo sổ cái (Có 3331x − Nợ 3331x không phải nộp tiền; Nợ 133x − Có 133x, đã gồm phần đầu vào không được khấu trừ
 * do trả tiền mặt Phase 96), có chuyển số còn được khấu trừ sang kỳ sau. TNDN tạm tính luỹ kế từ đầu năm tài chính:
 * lợi nhuận kế toán (đầu 5–8, không gồm 821, bỏ kết chuyển) + chi phí không được trừ (hoá đơn trả tiền mặt từ ngưỡng, bảng kê thu mua
 * không được trừ) ± điều chỉnh của kế toán. Số phải nộp các kỳ chưa hoàn tất được giữ tiền trong dự báo dòng tiền 13 tuần và nhắc T−10.
 */
@Injectable()
export class TaxProvisionService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('TaxProvision');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly statutory: StatutoryService,
    @Optional() private readonly rt?: RealtimeGateway,
    @Optional() private readonly hooks?: OutboundWebhookService,
  ) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = +(process.env.TAX_FUNDING_CHECK_INTERVAL_MS ?? 6 * 3600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.runFundingCheck().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Pháp nhân người dùng xem được: phải có quyền TAX.PROVISION ở MỌI cơ sở của pháp nhân (số thuế là số toàn pháp nhân) */
  async scopes(u: AuthUser) {
    return (await this.statutory.entities()).filter((e) => e.propertyIds.every((pid) => can(u, FIN, pid) && hasPerm(u, 'TAX.PROVISION', pid)));
  }
  private async scopeOf(u: AuthUser, entityKey: string) {
    const e = (await this.statutory.entities()).find((x) => x.entityKey === entityKey);
    if (!e) throw new NotFoundException('Không có pháp nhân này');
    if (!e.propertyIds.every((pid) => can(u, FIN, pid) && hasPerm(u, 'TAX.PROVISION', pid))) throw new ForbiddenException('Cần quyền dự phòng thuế (TAX.PROVISION) tại mọi cơ sở của pháp nhân');
    return e;
  }

  private async profileOf(entityKey: string): Promise<Profile> {
    const p = await this.prisma.statutoryProfile.findUnique({ where: { entityKey } });
    return { vatPeriod: (p?.vatPeriod ?? 'MONTHLY') as Profile['vatPeriod'], fiscalYearEndMonth: p?.fiscalYearEndMonth ?? 12, citRateBp: p?.citRateBp ?? null, isActive: p?.isActive ?? true };
  }

  private async months(pids: string[], from: IsoDate, to: IsoDate) {
    return this.prisma.$queryRaw<MonthRow[]>`
      WITH cash AS (
        SELECT DISTINCT entry_id FROM gl_lines
         WHERE (account_code LIKE '111%' OR account_code LIKE '112%') AND posting_date BETWEEN ${toDbDate(from)}::date AND ${toDbDate(to)}::date
      )
      SELECT to_char(l.posting_date, 'YYYY-MM') AS month, l.property_id AS pid,
             coalesce(sum(CASE WHEN l.account_code LIKE '3331%' THEN l.credit - CASE WHEN c.entry_id IS NULL THEN l.debit ELSE 0 END ELSE 0 END), 0)::bigint AS vat_out,
             coalesce(sum(CASE WHEN l.account_code LIKE '133%' THEN l.debit - l.credit ELSE 0 END), 0)::bigint AS vat_in,
             coalesce(sum(CASE WHEN l.account_code ~ '^[5-8]' AND l.account_code NOT LIKE '821%' THEN l.credit - l.debit ELSE 0 END), 0)::bigint AS profit,
             coalesce(sum(CASE WHEN l.account_code LIKE '511%' OR l.account_code LIKE '515%' OR l.account_code LIKE '711%' THEN l.credit - l.debit ELSE 0 END), 0)::bigint AS revenue
        FROM gl_lines l
        JOIN gl_entries e ON e.id = l.entry_id
        LEFT JOIN cash c ON c.entry_id = l.entry_id
       WHERE l.posting_date BETWEEN ${toDbDate(from)}::date AND ${toDbDate(to)}::date
         AND l.property_id IN (${Prisma.join(pids)})
         AND e.source NOT IN ('VAT_OFFSET', 'CLOSING')
         AND e.reversal_of_id IS NULL AND NOT EXISTS (SELECT 1 FROM gl_entries r WHERE r.reversal_of_id = e.id)
       GROUP BY 1, 2`;
  }

  /** Tiền nộp ngân sách: Nợ 3331x / 3334 trong chứng từ có dòng tiền 111x / 112x (bỏ cặp chứng từ đã đảo) */
  private async payments(pids: string[], from: IsoDate, to: IsoDate) {
    return this.prisma.$queryRaw<PayRow[]>`
      SELECT l.posting_date AS d, left(l.account_code, 4) AS code, l.property_id AS pid, sum(l.debit)::bigint AS amount
        FROM gl_lines l JOIN gl_entries e ON e.id = l.entry_id
       WHERE l.posting_date BETWEEN ${toDbDate(from)}::date AND ${toDbDate(to)}::date
         AND l.property_id IN (${Prisma.join(pids)})
         AND l.debit > 0 AND (l.account_code LIKE '3331%' OR l.account_code LIKE '3334%')
         AND e.source NOT IN ('VAT_OFFSET', 'CLOSING')
         AND e.reversal_of_id IS NULL AND NOT EXISTS (SELECT 1 FROM gl_entries r WHERE r.reversal_of_id = e.id)
         AND EXISTS (SELECT 1 FROM gl_lines c WHERE c.entry_id = l.entry_id AND (c.account_code LIKE '111%' OR c.account_code LIKE '112%'))
       GROUP BY 1, 2, 3`;
  }

  /** Bảng dự phòng thuế của một pháp nhân cho một năm tài chính */
  async compute(e: EntityScope, year: number, today: IsoDate, prof?: Profile) {
    const p = prof ?? (await this.profileOf(e.entityKey));
    const em = p.fiscalYearEndMonth;
    const hol = holidays();
    const fy = fiscalYearRange(year, em);
    const prevFy = fiscalYearRange(year - 1, em);
    const vatPrev = vatPeriodsOfYear(year - 1, em, p.vatPeriod);
    const vatCur = vatPeriodsOfYear(year, em, p.vatPeriod);
    const quarters = citQuartersOfYear(year, em);
    const vatDue = (x: TaxPeriod) => statutoryDue('VAT', x.period, em, hol);
    const citDue = (x: TaxPeriod) => statutoryDue('CIT_PROVISIONAL', x.period, em, hol);
    const lastDue = [...vatCur.map(vatDue), ...quarters.map(citDue)].sort().at(-1)!;
    const pids = e.propertyIds;

    const [rows, pays, invs, locals, adjs, obls] = await Promise.all([
      this.months(pids, prevFy.from, fy.to),
      // nộp GTGT tính từ sau kỳ đầu của năm trước; nộp TNDN tạm tính tính từ sau quý 1 (trước đó là quyết toán / quý 4 năm trước)
      this.payments(pids, addDays(vatPrev[0].to, 1), lastDue),
      this.prisma.purchaseInvoice.findMany({ where: { propertyId: { in: pids }, status: 'POSTED', taxDeductibility: 'NON_DEDUCTIBLE_TAX_ADJUSTMENT', paidAt: { gte: toDbDate(fy.from), lte: toDbDate(fy.to) } }, select: { propertyId: true, paidAt: true, net: true, vat: true } }),
      this.prisma.localPurchase.findMany({ where: { propertyId: { in: pids }, status: 'POSTED', deductible: false, purchaseDate: { gte: toDbDate(fy.from), lte: toDbDate(fy.to) } }, select: { propertyId: true, purchaseDate: true, total: true } }),
      this.prisma.taxProvisionAdjustment.findMany({ where: { entityKey: e.entityKey, fiscalYear: year }, orderBy: { createdAt: 'asc' } }),
      this.prisma.statutoryObligation.findMany({ where: { entityKey: e.entityKey, kind: { in: ['VAT', 'CIT_PROVISIONAL'] }, period: { in: [...vatPrev, ...vatCur, ...quarters].map((x) => x.period) } }, select: { id: true, kind: true, period: true, status: true, dueDate: true } }),
    ]);
    const obl = (kind: string, period: string) => obls.find((o) => o.kind === kind && o.period === period) ?? null;
    const inPeriod = (ps: TaxPeriod[], month: string) => ps.find((x) => x.from <= `${month}-01` && `${month}-01` <= x.to);

    // ---------------- GTGT
    const allVat = [...vatPrev, ...vatCur];
    const vOut = new Map<string, bigint>();
    const vIn = new Map<string, bigint>();
    const vNetByProp = new Map<string, Map<string, bigint>>();
    for (const r of rows) {
      const per = inPeriod(allVat, r.month);
      if (!per) continue;
      sumMap(vOut, per.period, r.vat_out);
      sumMap(vIn, per.period, r.vat_in);
      const m = vNetByProp.get(per.period) ?? new Map<string, bigint>();
      sumMap(m, r.pid, r.vat_out - r.vat_in);
      vNetByProp.set(per.period, m);
    }
    const sched = vatSchedule(allVat.map((x) => ({ period: x.period, output: vOut.get(x.period) ?? 0n, input: vIn.get(x.period) ?? 0n })));
    const vatPays = attributePayments(allVat.map(vatDue), pays.filter((x) => x.code === '3331').map((x) => ({ date: fromDbDate(x.d) as IsoDate, amount: x.amount })));
    const vat = allVat.map((x, i) => {
      const s = sched[i];
      const o = obl('VAT', x.period);
      const paid = vatPays.perPeriod[i];
      return {
        ...s, label: periodLabel(x.period), from: x.from, to: x.to, dueDate: vatDue(x), paid,
        outstanding: s.payable > paid ? s.payable - paid : 0n,
        closed: x.to < today, started: x.from <= today,
        obligation: o ? { id: o.id, status: o.status } : null,
        byProperty: Object.fromEntries(vNetByProp.get(x.period) ?? []),
        prior: i < vatPrev.length,
      };
    });

    // ---------------- TNDN
    const fyMonths = new Set(fy.months);
    const qProfit = new Map<string, bigint>();
    const qAdd = new Map<string, bigint>();
    const qAdj = new Map<string, bigint>();
    const qByProp = new Map<string, Map<string, bigint>>();
    let priorRevenue = 0n;
    let priorRows = 0;
    const addProp = (q: string, pid: string, v: bigint) => {
      const m = qByProp.get(q) ?? new Map<string, bigint>();
      sumMap(m, pid, v);
      qByProp.set(q, m);
    };
    for (const r of rows) {
      if (!fyMonths.has(r.month)) {
        if (prevFy.months.includes(r.month)) {
          priorRevenue += r.revenue;
          priorRows++;
        }
        continue;
      }
      const q = inPeriod(quarters, r.month)!;
      sumMap(qProfit, q.period, r.profit);
      addProp(q.period, r.pid, r.profit);
    }
    let ndInv = 0n;
    let ndLocal = 0n;
    for (const i of invs) {
      const q = inPeriod(quarters, monthOf(i.paidAt!));
      if (!q) continue;
      sumMap(qAdd, q.period, i.net + i.vat);
      addProp(q.period, i.propertyId, i.net + i.vat);
      ndInv += i.net + i.vat;
    }
    for (const l of locals) {
      const q = inPeriod(quarters, monthOf(l.purchaseDate));
      if (!q) continue;
      sumMap(qAdd, q.period, l.total);
      addProp(q.period, l.propertyId, l.total);
      ndLocal += l.total;
    }
    for (const a of adjs) {
      if (a.voidedAt) continue;
      const d = todayVN(a.createdAt);
      const q = d < fy.from ? quarters[0] : d > fy.to ? quarters[3] : inPeriod(quarters, d.slice(0, 7))!;
      sumMap(qAdj, q.period, a.kind === 'ADD_BACK' ? a.amount : -a.amount);
    }
    const rate = citRateBp(priorRows ? priorRevenue : null, p.citRateBp);
    const rateSource = p.citRateBp !== null ? 'OVERRIDE' : priorRows ? 'PRIOR_REVENUE' : 'DEFAULT';
    const citPays = attributePayments(quarters.map(citDue), pays.filter((x) => x.code === '3334' && fromDbDate(x.d) > quarters[0].to).map((x) => ({ date: fromDbDate(x.d) as IsoDate, amount: x.amount })));
    let cum = 0n;
    const cumProp = new Map<string, bigint>();
    const qInputs = quarters.map((q, i) => {
      cum += (qProfit.get(q.period) ?? 0n) + (qAdd.get(q.period) ?? 0n) + (qAdj.get(q.period) ?? 0n);
      for (const [pid, v] of qByProp.get(q.period) ?? []) sumMap(cumProp, pid, v);
      return { period: q.period, cumTaxable: cum, paid: citPays.perPeriod[i], closed: q.to < today, byProperty: new Map(cumProp) };
    });
    const citRows = citProvisionalSchedule(qInputs, rate);
    const cit = quarters.map((q, i) => {
      const r = citRows[i];
      const o = obl('CIT_PROVISIONAL', q.period);
      return {
        period: q.period, label: periodLabel(q.period), from: q.from, to: q.to, dueDate: citDue(q),
        profit: qProfit.get(q.period) ?? 0n, addBack: qAdd.get(q.period) ?? 0n, adjustments: qAdj.get(q.period) ?? 0n,
        cumTaxable: r.cumTaxable, cumCit: r.cumCit, cumPaidBefore: r.cumPaidBefore, suggested: r.suggested, paid: r.paid,
        outstanding: r.suggested > r.paid ? r.suggested - r.paid : 0n,
        closed: r.closed, started: q.from <= today,
        obligation: o ? { id: o.id, status: o.status } : null,
        byProperty: Object.fromEntries(qInputs[i].byProperty),
      };
    });
    const elapsed = fy.months.filter((m) => `${m}-01` <= today).length;
    const ytdTaxable = qInputs[qInputs.length - 1].cumTaxable;
    const paidTotal = citPays.perPeriod.reduce((a, x) => a + x, 0n);
    const annual = elapsed ? citAnnualCheck(ytdTaxable, elapsed, rate, paidTotal) : null;

    return {
      entityKey: e.entityKey, name: e.name, taxCode: e.taxCode, propertyIds: e.propertyIds,
      fiscalYear: year, from: fy.from, to: fy.to, asOf: today,
      profile: { vatPeriod: p.vatPeriod, fiscalYearEndMonth: em, citRateBp: p.citRateBp },
      rate: { bp: rate, source: rateSource, priorRevenue: priorRows ? priorRevenue : null },
      vat: vat.filter((v) => !v.prior).map(({ prior: _p, ...v }) => v),
      vatOpeningCredit: vat.find((v) => !v.prior)?.creditBroughtForward ?? 0n,
      cit: {
        quarters: cit,
        ytd: {
          profit: [...qProfit.values()].reduce((a, x) => a + x, 0n),
          addBack: [...qAdd.values()].reduce((a, x) => a + x, 0n),
          adjustments: [...qAdj.values()].reduce((a, x) => a + x, 0n),
          taxable: ytdTaxable,
          cit: citRows[citRows.length - 1].cumCit,
          paid: paidTotal,
        },
        annual: annual && { ...annual, monthsElapsed: elapsed },
        nonDeductible: { invoices: { count: invs.length, amount: ndInv }, localPurchases: { count: locals.length, amount: ndLocal } },
      },
      adjustments: adjs.map((a) => ({ ...a, amount: a.amount })),
    };
  }

  /** Màn hình dự phòng thuế: danh sách pháp nhân và bảng của pháp nhân được chọn */
  async view(u: AuthUser, entityKey?: string, year?: number) {
    const scopes = await this.scopes(u);
    if (!scopes.length) throw new ForbiddenException('Cần quyền dự phòng thuế (TAX.PROVISION) tại mọi cơ sở của một pháp nhân');
    const e = entityKey ? scopes.find((s) => s.entityKey === entityKey) : scopes[0];
    if (!e) throw new ForbiddenException('Cần quyền dự phòng thuế (TAX.PROVISION) tại mọi cơ sở của pháp nhân này');
    const today = todayVN();
    const p = await this.profileOf(e.entityKey);
    const y = year ?? fiscalYearOf(today, p.fiscalYearEndMonth);
    const [data, alerts] = await Promise.all([
      this.compute(e, y, today, p),
      this.prisma.taxFundingAlert.findMany({ where: { entityKey: e.entityKey }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    return { entities: scopes.map((s) => ({ entityKey: s.entityKey, name: s.name, taxCode: s.taxCode })), alertDays: taxAlertDays(), ...data, alerts: alerts.map((a) => ({ ...a, dueDate: fromDbDate(a.dueDate) })) };
  }

  /**
   * Khoản giữ tiền nộp thuế cho dự báo dòng tiền: các kỳ GTGT / TNDN tạm nộp chưa hoàn tất trên lịch nghĩa vụ, còn phải nộp, hạn đến "end"
   * (kỳ quá hạn còn mở cũng giữ). Kỳ chưa bắt đầu không giữ; kỳ đang chạy giữ theo số tạm tính đến hôm nay.
   */
  async earmarks(today: IsoDate, end: IsoDate, onlyPids?: string[]): Promise<TaxEarmark[]> {
    const out: TaxEarmark[] = [];
    for (const e of await this.statutory.entities()) {
      if (onlyPids && !e.propertyIds.some((p) => onlyPids.includes(p))) continue;
      const p = await this.profileOf(e.entityKey);
      if (!p.isActive) continue;
      const y = fiscalYearOf(today, p.fiscalYearEndMonth);
      const seen = new Set<string>();
      for (const year of [y - 1, y]) {
        const c = await this.compute(e, year, today, p);
        const push = (kind: TaxEarmark['kind'], r: { period: string; dueDate: IsoDate; outstanding: bigint; closed: boolean; started: boolean; obligation: { status: string } | null; byProperty: Record<string, bigint> }) => {
          const key = `${kind}:${r.period}`;
          if (seen.has(key) || !r.started || r.outstanding <= 0n || r.dueDate > end) return;
          if (r.obligation && r.obligation.status !== StatutoryStatus.OPEN) return;
          seen.add(key);
          const props = e.propertyIds;
          const parts = allocateByWeight(r.outstanding, props.map((pid) => r.byProperty[pid] ?? 0n));
          out.push({ entityKey: e.entityKey, entity: e.name, kind, period: r.period, dueDate: r.dueDate, amount: r.outstanding, estimated: !r.closed, byProperty: new Map(props.map((pid, i) => [pid, parts[i]])) });
        };
        for (const v of c.vat) push('VAT', v);
        for (const q of c.cit.quarters) push('CIT_PROVISIONAL', q);
      }
    }
    return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }

  /** Nhắc chuẩn bị tiền T−10: mỗi kỳ nghĩa vụ một lần, kèm tiền hiện có (111x + 112x của pháp nhân) và số thiếu nếu nộp hết các kỳ đến hạn đó */
  async runFundingCheck(now = new Date()) {
    const unlock = await this.redis.tryLock('tax-funding-check', 120_000);
    if (!unlock) return { alerted: 0, busy: true };
    try {
      await this.statutory.generate(now);
      const today = todayVN(now);
      const days = taxAlertDays();
      const marks = await this.earmarks(today, addDays(today, days));
      const ents = await this.statutory.entities();
      let alerted = 0;
      for (const m of marks) {
        if (!taxFundingAlertDue(m.dueDate, today, days)) continue;
        const o = await this.prisma.statutoryObligation.findUnique({ where: { entityKey_kind_period: { entityKey: m.entityKey, kind: m.kind, period: m.period } } });
        if (!o || o.status !== StatutoryStatus.OPEN) continue;
        if (await this.prisma.taxFundingAlert.findUnique({ where: { obligationId: o.id }, select: { id: true } })) continue;
        const ent = ents.find((x) => x.entityKey === m.entityKey)!;
        const [cash] = await this.prisma.$queryRaw<{ bal: bigint }[]>`
          SELECT coalesce(sum(debit - credit), 0)::bigint AS bal FROM gl_lines
           WHERE property_id IN (${Prisma.join(ent.propertyIds)}) AND (account_code LIKE '111%' OR account_code LIKE '112%') AND posting_date <= ${toDbDate(today)}::date`;
        const dueBy = marks.filter((x) => x.entityKey === m.entityKey && x.dueDate <= m.dueDate).reduce((a, x) => a + x.amount, 0n);
        const projected = cash.bal - dueBy;
        const shortfall = projected < 0n ? -projected : 0n;
        const r = await this.prisma.taxFundingAlert.createMany({
          data: [{ obligationId: o.id, entityKey: m.entityKey, kind: m.kind, period: m.period, dueDate: toDbDate(m.dueDate), amount: m.amount, cashAvailable: cash.bal, projectedCash: projected, shortfall, severity: shortfall > 0n ? 'HIGH' : 'INFO' }],
          skipDuplicates: true,
        });
        if (!r.count) continue;
        alerted++;
        const left = m.dueDate >= today ? Math.round((Date.parse(m.dueDate) - Date.parse(today)) / 86400000) : -Math.round((Date.parse(today) - Date.parse(m.dueDate)) / 86400000);
        const title = `${STATUTORY_LABEL[m.kind as StatutoryKindCode]} kỳ ${periodLabel(m.period)}: chuẩn bị ${m.amount.toLocaleString('vi-VN')} ₫ trước ${fmtDate(m.dueDate)}${left >= 0 ? ` (còn ${left} ngày)` : ` (quá hạn ${-left} ngày)`}${shortfall > 0n ? `, thiếu ${shortfall.toLocaleString('vi-VN')} ₫` : ''}`;
        const payload = { kind: 'tax.funding', obligationId: o.id, entityKey: m.entityKey, entity: m.entity, obligation: m.kind, period: m.period, dueDate: m.dueDate, amount: m.amount.toString(), cashAvailable: cash.bal.toString(), shortfall: shortfall.toString(), estimated: m.estimated, severity: shortfall > 0n ? 'HIGH' : 'MEDIUM', title };
        this.rt?.emit(ent.propertyIds.map((p) => `property:${p}`), 'tax.funding', payload);
        const url = process.env.TREASURY_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
        const sent = url ? await this.hooks?.enqueue('tax.funding', url, payload).catch((err) => (this.log.warn(`Không gửi được nhắc giữ tiền thuế: ${(err as Error).message}`), null)) : null;
        if (sent) await this.prisma.taxFundingAlert.update({ where: { obligationId: o.id }, data: { notifiedAt: new Date() } });
      }
      return { alerted };
    } finally {
      await unlock();
    }
  }

  async addAdjustment(dto: TaxAdjustmentDto, u: AuthUser) {
    const e = await this.scopeOf(u, dto.entityKey);
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.taxProvisionAdjustment.create({ data: { entityKey: e.entityKey, fiscalYear: dto.fiscalYear, kind: dto.kind, amount: BigInt(dto.amount), reason: dto.reason.trim(), ref: dto.ref?.trim() || null, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyIds[0], action: 'tax_provision.adjustment', entity: 'tax_provision_adjustment', entityId: a.id, after: { entityKey: a.entityKey, fiscalYear: a.fiscalYear, kind: a.kind, amount: a.amount, reason: a.reason, ref: a.ref }, sensitive: true });
      return a;
    });
  }

  async voidAdjustment(id: string, reason: string, u: AuthUser) {
    const a = await this.prisma.taxProvisionAdjustment.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không có khoản điều chỉnh');
    const e = await this.scopeOf(u, a.entityKey);
    if (a.voidedAt) throw new ConflictException({ statusCode: 409, code: 'TAX_ADJUSTMENT_VOIDED', message: 'Khoản điều chỉnh đã huỷ' });
    if (reason.trim().length < 10) throw new BadRequestException('Lý do huỷ tối thiểu 10 ký tự');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.taxProvisionAdjustment.updateMany({ where: { id, voidedAt: null }, data: { voidedAt: new Date(), voidedBy: u.username, voidReason: reason.trim() } });
      if (n.count !== 1) throw new ConflictException({ statusCode: 409, code: 'TAX_ADJUSTMENT_VOIDED', message: 'Khoản điều chỉnh vừa được huỷ' });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyIds[0], action: 'tax_provision.adjustment_void', entity: 'tax_provision_adjustment', entityId: id, before: { kind: a.kind, amount: a.amount }, after: { reason: reason.trim() }, sensitive: true });
      return { ok: true };
    });
  }

  async ackAlert(id: string, u: AuthUser) {
    const a = await this.prisma.taxFundingAlert.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Không có nhắc này');
    const e = await this.scopeOf(u, a.entityKey);
    if (a.ackAt) return { ok: true, already: true };
    await this.prisma.$transaction(async (tx) => {
      await tx.taxFundingAlert.updateMany({ where: { id, ackAt: null }, data: { ackAt: new Date(), ackBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyIds[0], action: 'tax_funding.ack', entity: 'tax_funding_alert', entityId: id, after: { kind: a.kind, period: a.period } });
    });
    return { ok: true };
  }
}

/** Phase 152: dự phòng thuế GTGT / TNDN tạm nộp theo pháp nhân, giữ tiền trong dự báo dòng tiền, nhắc T−10 */
@Controller()
export class TaxProvisionController {
  constructor(private readonly svc: TaxProvisionService) {}

  @Allow(FIN, 'any')
  @Perm('TAX.PROVISION')
  @Get('finance/tax-provision')
  view(@Query() q: TaxProvisionQuery, @CurrentUser() u: AuthUser) {
    return this.svc.view(u, q.entityKey, q.year);
  }

  @Allow(FIN, 'any')
  @Perm('TAX.PROVISION')
  @Post('finance/tax-provision/adjustments')
  add(@Body() dto: TaxAdjustmentDto, @CurrentUser() u: AuthUser) {
    return this.svc.addAdjustment(dto, u);
  }

  @Allow(FIN, 'any')
  @Perm('TAX.PROVISION')
  @HttpCode(200)
  @Post('finance/tax-provision/adjustments/:id/void')
  void(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TaxVoidDto, @CurrentUser() u: AuthUser) {
    return this.svc.voidAdjustment(id, dto.reason, u);
  }

  @Allow(FIN, 'any')
  @Perm('TAX.PROVISION')
  @HttpCode(200)
  @Post('finance/tax-funding-alerts/:id/ack')
  ack(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.ackAlert(id, u);
  }

  /** Chạy nhắc giữ tiền ngay (ngoài lịch chạy nền): quản lý */
  @Allow([Role.MANAGER], 'any')
  @Perm('TAX.PROVISION')
  @HttpCode(200)
  @Post('finance/tax-provision/check')
  check() {
    return this.svc.runFundingCheck();
  }
}
