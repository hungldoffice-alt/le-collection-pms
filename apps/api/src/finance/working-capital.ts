import { Controller, ForbiddenException, Get, Injectable, Query } from '@nestjs/common';
import { Prisma, Role } from '@lc/db';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { daysInMonth, monthsBack, toDbDate, WC_THRESHOLDS_DEFAULT, wcFlags, wcMonth, type IsoDate, type WcMonth, type WcMonthInput, type WcThresholds } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { StatutoryService, type EntityScope } from '../statutory/statutory.service';

const FIN = [Role.ACCOUNTANT, Role.MANAGER];
const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
const num = (v: string | undefined, d: number, lo: number, hi: number) => { const n = Number(v ?? d); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
export const wcThresholds = (): WcThresholds => ({
  dsoMax: num(process.env.WC_DSO_MAX_DAYS, WC_THRESHOLDS_DEFAULT.dsoMax, 1, 365),
  dioMax: num(process.env.WC_DIO_MAX_DAYS, WC_THRESHOLDS_DEFAULT.dioMax, 1, 365),
  dpoMin: num(process.env.WC_DPO_MIN_DAYS, WC_THRESHOLDS_DEFAULT.dpoMin, 0, 365),
  cccMax: num(process.env.WC_CCC_MAX_DAYS, WC_THRESHOLDS_DEFAULT.cccMax, 1, 365),
  jumpPct: num(process.env.WC_JUMP_PCT, WC_THRESHOLDS_DEFAULT.jumpPct, 1, 500),
});

class WcQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(3) @Max(24) months?: number;
  @IsOptional() @IsString() @MaxLength(60) entityKey?: string;
}

interface FlowRow { pid: string; month: string; revenue: bigint; cogs: bigint; purchases: bigint; ar: bigint; inv: bigint; ap: bigint }
interface BalRow { pid: string; ar: bigint; inv: bigint; ap: bigint }
type Acc = { revenue: bigint; cogs: bigint; purchases: bigint; ar: bigint; inv: bigint; ap: bigint };
const zero = (): Acc => ({ revenue: 0n, cogs: 0n, purchases: 0n, ar: 0n, inv: 0n, ap: 0n });

/**
 * Phase 156: vốn lưu động theo pháp nhân và cả chuỗi, tính từ sổ cái:
 * phải thu 131, tồn kho 152 / 153 / 155 / 156, phải trả 331 (số dư cuối tháng cộng dồn);
 * doanh thu có thuế = Có 511 thuần + Có 3331 (khớp với phải thu đã gồm VAT); giá vốn / xuất dùng = Có 15x; mua vào = Có 331.
 * Dòng phát sinh bỏ chứng từ kết chuyển, bù trừ VAT và cặp chứng từ đã đảo.
 */
@Injectable()
export class WorkingCapitalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly statutory: StatutoryService,
  ) {}

  async scopes(u: AuthUser) {
    return (await this.statutory.entities()).filter((e) => e.propertyIds.every((pid) => can(u, FIN, pid) && hasPerm(u, 'FIN.WORKING_CAPITAL', pid)));
  }

  private async flows(pids: string[], from: IsoDate, to: IsoDate) {
    return this.prisma.$queryRaw<FlowRow[]>`
      SELECT l.property_id AS pid, to_char(l.posting_date, 'YYYY-MM') AS month,
             coalesce(sum(CASE WHEN f.ok AND l.account_code LIKE '511%' THEN l.credit - l.debit
                               WHEN f.ok AND l.account_code LIKE '3331%' THEN l.credit ELSE 0 END), 0)::bigint AS revenue,
             coalesce(sum(CASE WHEN f.ok AND l.account_code ~ '^15[2356]' THEN l.credit ELSE 0 END), 0)::bigint AS cogs,
             coalesce(sum(CASE WHEN f.ok AND l.account_code LIKE '331%' THEN l.credit ELSE 0 END), 0)::bigint AS purchases,
             coalesce(sum(CASE WHEN l.account_code LIKE '131%' THEN l.debit - l.credit ELSE 0 END), 0)::bigint AS ar,
             coalesce(sum(CASE WHEN l.account_code ~ '^15[2356]' THEN l.debit - l.credit ELSE 0 END), 0)::bigint AS inv,
             coalesce(sum(CASE WHEN l.account_code LIKE '331%' THEN l.credit - l.debit ELSE 0 END), 0)::bigint AS ap
        FROM gl_lines l
        JOIN gl_entries e ON e.id = l.entry_id
        CROSS JOIN LATERAL (SELECT (e.source NOT IN ('VAT_OFFSET', 'CLOSING') AND e.reversal_of_id IS NULL
                                    AND NOT EXISTS (SELECT 1 FROM gl_entries r WHERE r.reversal_of_id = e.id)) AS ok) f
       WHERE l.posting_date BETWEEN ${toDbDate(from)}::date AND ${toDbDate(to)}::date
         AND l.property_id IN (${Prisma.join(pids)})
       GROUP BY 1, 2`;
  }
  private async balancesBefore(pids: string[], before: IsoDate) {
    return this.prisma.$queryRaw<BalRow[]>`
      SELECT property_id AS pid,
             coalesce(sum(CASE WHEN account_code LIKE '131%' THEN debit - credit ELSE 0 END), 0)::bigint AS ar,
             coalesce(sum(CASE WHEN account_code ~ '^15[2356]' THEN debit - credit ELSE 0 END), 0)::bigint AS inv,
             coalesce(sum(CASE WHEN account_code LIKE '331%' THEN credit - debit ELSE 0 END), 0)::bigint AS ap
        FROM gl_lines
       WHERE posting_date < ${toDbDate(before)}::date AND property_id IN (${Prisma.join(pids)})
       GROUP BY 1`;
  }

  /** Dòng tháng cho một nhóm cơ sở: số dư đầu / cuối cộng dồn, phát sinh trong tháng */
  private series(pids: string[], months: string[], open: BalRow[], rows: FlowRow[]) {
    let ar = 0n, inv = 0n, ap = 0n;
    for (const b of open) if (pids.includes(b.pid)) { ar += b.ar; inv += b.inv; ap += b.ap; }
    const out: WcMonthInput[] = [];
    for (const m of months) {
      const a = zero();
      for (const r of rows) if (r.month === m && pids.includes(r.pid)) { a.revenue += r.revenue; a.cogs += r.cogs; a.purchases += r.purchases; a.ar += r.ar; a.inv += r.inv; a.ap += r.ap; }
      const x: WcMonthInput = { month: m, days: daysInMonth(m), arOpen: ar, invOpen: inv, apOpen: ap, arClose: ar + a.ar, invClose: inv + a.inv, apClose: ap + a.ap, revenue: a.revenue, cogs: a.cogs, purchases: a.purchases };
      ar = x.arClose; inv = x.invClose; ap = x.apClose;
      out.push(x);
    }
    return out;
  }

  private analyse(inputs: WcMonthInput[], shown: number, t: WcThresholds, today: IsoDate) {
    const all = inputs.map(wcMonth);
    const cur = today.slice(0, 7);
    const rows = all.slice(-shown).map((m, i, arr) => {
      const idx = all.length - arr.length + i;
      const prev3 = all.slice(Math.max(0, idx - 3), idx);
      return { ...m, partial: m.month === cur, flags: wcFlags(m, prev3, t), arClose: inputs[idx].arClose, invClose: inputs[idx].invClose, apClose: inputs[idx].apClose };
    });
    const latest = [...rows].reverse().find((r) => !r.partial) ?? rows[rows.length - 1];
    return { months: rows, latest };
  }

  async view(q: WcQuery, u: AuthUser) {
    const scopes = await this.scopes(u);
    if (!scopes.length) throw new ForbiddenException('Cần quyền FIN.WORKING_CAPITAL ở mọi cơ sở của ít nhất một pháp nhân');
    const shown = q.months ?? 12;
    const today = todayVN();
    const months = monthsBack(today.slice(0, 7), shown + 3);
    const from = `${months[0]}-01` as IsoDate;
    const pids = [...new Set(scopes.flatMap((s) => s.propertyIds))];
    const [open, rows] = await Promise.all([this.balancesBefore(pids, from), this.flows(pids, from, today)]);
    const t = wcThresholds();
    const pick: EntityScope[] = q.entityKey ? scopes.filter((s) => s.entityKey === q.entityKey) : scopes;
    const entities = pick.map((s) => ({ entityKey: s.entityKey, name: s.name, taxCode: s.taxCode, propertyIds: s.propertyIds, ...this.analyse(this.series(s.propertyIds, months, open, rows), shown, t, today) }));
    const chain = { name: 'Cả chuỗi (cộng các pháp nhân, chưa loại trừ công nợ nội bộ)', ...this.analyse(this.series(pids, months, open, rows), shown, t, today) };
    const bottlenecks = entities.flatMap((e) => (e.latest?.flags ?? []).map((f) => ({ entityKey: e.entityKey, entity: e.name, month: e.latest!.month, ...f })))
      .sort((a, b) => (a.level === b.level ? 0 : a.level === 'HIGH' ? -1 : 1));
    return { thresholds: t, today, entities, chain: scopes.length > 1 ? chain : null, bottlenecks, scopes: scopes.map((s) => ({ entityKey: s.entityKey, name: s.name })) };
  }
}

export type WcView = Awaited<ReturnType<WorkingCapitalService['view']>>;
export type { WcMonth };

@Controller()
export class WorkingCapitalController {
  constructor(private readonly svc: WorkingCapitalService) {}

  @Allow(FIN, 'any')
  @Perm('FIN.WORKING_CAPITAL')
  @Get('finance/working-capital')
  view(@Query() q: WcQuery, @CurrentUser() u: AuthUser) {
    return this.svc.view(q, u);
  }
}
