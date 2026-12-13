import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query, Res } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PeriodStatus, Prisma, Role, VoucherType } from '@lc/db';
import { canonicalJson, CARRY_FORWARD_CATEGORIES, CARRY_FORWARD_LABEL, fiscalYearRange, openingCategory, splitBalance, toDbDate, yearCloseBlockers, type CarryForwardCategory, type FiscalYearRange } from '@lc/shared';
import { can, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { ExportService } from '../common/export.service';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerService } from './ledger.service';

type Db = Prisma.TransactionClient;
const BOOK: Role[] = [Role.ACCOUNTANT, Role.MANAGER];

export class YearCloseDto {
  /** Sổ cái lệch sổ chi tiết (kho) mà vẫn khoá: phải ghi giải trình */
  @IsOptional() @IsBoolean() acknowledgeVariances?: boolean;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
export class YearExportQuery {
  @IsOptional() @IsIn(['xlsx', 'csv']) format?: string;
}

interface BalanceRow { property_id: string | null; account_code: string; partner_type: string | null; partner_id: string | null; net: bigint }
interface CarryRow { propertyId: string | null; category: CarryForwardCategory; glAmount: bigint | null; subAmount: bigint | null }

const fy409 = (message: string) => new ConflictException({ statusCode: 409, code: 'FISCAL_YEAR_CLOSED', message });

/**
 * Phase 136: khoá sổ năm tài chính và chuyển số dư đầu năm.
 * Điều kiện: đủ 12 tháng của năm đã khoá sổ tháng, sổ cân, TK 911 hết số dư, năm trước (nếu có số liệu) đã khoá năm.
 * Khoá năm chụp số dư mọi TK tài sản, nợ phải trả, vốn theo cơ sở và đối tượng tại ngày cuối năm thành số dư đầu năm sau
 * (không sửa, không xoá), cùng năm khoản chuyển sang: phải thu (131), phải trả (331), tiền cọc khách cho kỳ ở năm sau,
 * nợ điểm thưởng, giá trị tồn kho (sổ cái so với thẻ kho). Sau đó không mở lại được tháng nào của năm đó.
 * Bút toán chuyển lợi nhuận năm nay (4212) sang lũy kế năm trước (4211) ghi ngày đầu năm sau nếu tháng đó đang mở.
 */
@Injectable()
export class YearEndService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly ledger: LedgerService) {}

  assertChain(u: AuthUser) {
    if (!can(u, BOOK, null) || !u.roles.some((r) => r.propertyId === null && (r.role === Role.ADMIN || BOOK.includes(r.role)))) throw new ForbiddenException('Khoá sổ năm là việc toàn công ty: cần vai trò kế toán / quản lý toàn chuỗi');
  }

  async range(year: number): Promise<FiscalYearRange> {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new BadRequestException('Năm không hợp lệ');
    const p = await this.prisma.statutoryProfile.findUnique({ where: { entityKey: 'COMPANY' }, select: { fiscalYearEndMonth: true } });
    return fiscalYearRange(year, p?.fiscalYearEndMonth ?? 12);
  }

  private async balancesAsOf(db: Db, to: string) {
    return db.$queryRaw<BalanceRow[]>`
      SELECT l.property_id, l.account_code, l.partner_type, l.partner_id, sum(l.debit - l.credit)::bigint AS net
        FROM gl_lines l JOIN ledger_accounts a ON a.code = l.account_code
       WHERE l.posting_date <= ${toDbDate(to)}::date AND a.kind IN ('ASSET', 'LIABILITY', 'EQUITY')
       GROUP BY 1, 2, 3, 4 HAVING sum(l.debit - l.credit) <> 0
       ORDER BY 2, 1 NULLS FIRST, 3 NULLS FIRST, 4 NULLS FIRST`;
  }

  private async checks(db: Db, r: FiscalYearRange) {
    const periods = await db.accountingPeriod.findMany({ where: { month: { in: r.months } } });
    const months = r.months.map((m) => ({ month: m, status: periods.find((p) => p.month === m)?.status ?? PeriodStatus.OPEN }));
    const [tb] = await db.$queryRaw<{ dr: bigint; cr: bigint }[]>`SELECT coalesce(sum(debit), 0)::bigint AS dr, coalesce(sum(credit), 0)::bigint AS cr FROM gl_lines WHERE posting_date BETWEEN ${toDbDate(r.from)}::date AND ${toDbDate(r.to)}::date`;
    const [res] = await db.$queryRaw<{ net: bigint }[]>`SELECT coalesce(sum(debit - credit), 0)::bigint AS net FROM gl_lines WHERE account_code = '911' AND posting_date <= ${toDbDate(r.to)}::date`;
    const prev = fiscalYearRange(r.year - 1, r.endMonth);
    const [prevData] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM gl_entries WHERE posting_date BETWEEN ${toDbDate(prev.from)}::date AND ${toDbDate(prev.to)}::date`;
    const prevClosed = prevData.n > 0 ? await db.fiscalYearClose.findUnique({ where: { fiscalYear: r.year - 1 }, select: { id: true } }) : null;
    const closed = await db.fiscalYearClose.findUnique({ where: { fiscalYear: r.year }, select: { id: true } });
    const blockers = yearCloseBlockers({ months, debit: tb.dr, credit: tb.cr, resultBalance: res.net, alreadyClosed: !!closed, previousYearOpen: prevData.n > 0 && !prevClosed ? r.year - 1 : null });
    return { months, trialBalance: { debit: tb.dr, credit: tb.cr }, result911: res.net, blockers };
  }

  /** Năm khoản chuyển sang theo cơ sở: số sổ cái và số sổ chi tiết (cọc, điểm thưởng, kho) tại ngày cuối năm */
  private async carryForward(db: Db, to: string, balances: BalanceRow[]): Promise<CarryRow[]> {
    const end = new Date(`${to}T23:59:59.999Z`);
    const out = new Map<string, CarryRow>();
    const row = (pid: string | null, c: CarryForwardCategory) => {
      const k = `${pid ?? ''}|${c}`;
      if (!out.has(k)) out.set(k, { propertyId: pid, category: c, glAmount: null, subAmount: null });
      return out.get(k)!;
    };
    const add = (pid: string | null, c: CarryForwardCategory, f: 'glAmount' | 'subAmount', v: bigint) => {
      const r = row(pid, c);
      r[f] = (r[f] ?? 0n) + v;
    };
    for (const b of balances) {
      const cat = openingCategory(b.account_code);
      // phải thu: số dư Nợ theo đối tượng; phải trả: số dư Có theo đối tượng
      if (cat === 'AR' && b.net > 0n) add(b.property_id, 'AR', 'glAmount', b.net);
      if (cat === 'AP' && b.net < 0n) add(b.property_id, 'AP', 'glAmount', -b.net);
      if (cat === 'INVENTORY') add(b.property_id, 'INVENTORY', 'glAmount', b.net);
    }
    // Tiền cọc nhận đến hết năm cho đặt phòng đến sau ngày cuối năm (trừ đặt phòng đã huỷ trước ngày cuối năm)
    const dep = await db.$queryRaw<{ property_id: string; amt: bigint }[]>`
      SELECT p.property_id, sum(p.amount)::bigint AS amt
        FROM payments p
        JOIN folios f ON f.id = p.folio_id
        JOIN reservations r ON r.id = f.reservation_id
        LEFT JOIN payments o ON o.id = p.reversal_of_id
       WHERE p.business_date <= ${toDbDate(to)}::date AND r.check_in > ${toDbDate(to)}::date
         AND (p.is_deposit OR coalesce(o.is_deposit, false))
         AND NOT (r.status = 'CANCELLED' AND (r.cancelled_at IS NULL OR r.cancelled_at <= ${end}))
       GROUP BY 1 HAVING sum(p.amount) <> 0`;
    for (const d of dep) add(d.property_id, 'DEPOSIT', 'subAmount', d.amt);
    // Điểm thưởng còn phải trả: giá trị lô đã tích trừ giá trị đã dùng, tính đến hết ngày cuối năm (theo cơ sở tích)
    const loy = await db.$queryRaw<{ property_id: string; amt: bigint }[]>`
      SELECT l.earn_property_id AS property_id,
             (sum(l.points * l.point_value) - coalesce(sum(u.used), 0))::bigint AS amt
        FROM loyalty_lots l
        LEFT JOIN (SELECT lot_id, sum(value)::bigint AS used FROM loyalty_redemptions WHERE created_at <= ${end} GROUP BY lot_id) u ON u.lot_id = l.id
       WHERE l.earned_on <= ${toDbDate(to)}::date
       GROUP BY 1`;
    for (const l of loy) if (l.amt !== 0n) add(l.property_id, 'LOYALTY', 'subAmount', l.amt);
    // Thẻ kho: tồn cuối của từng mặt hàng ở từng kho tại ngày cuối năm
    const inv = await db.$queryRaw<{ property_id: string; amt: bigint }[]>`
      SELECT w.property_id, sum(x.balance_value)::bigint AS amt
        FROM (SELECT DISTINCT ON (m.warehouse_id, m.item_id) m.warehouse_id, m.balance_value
                FROM stock_moves m WHERE m.move_date <= ${toDbDate(to)}::date
               ORDER BY m.warehouse_id, m.item_id, m.move_date DESC, m.created_at DESC) x
        JOIN warehouses w ON w.id = x.warehouse_id
       GROUP BY 1`;
    for (const i of inv) add(i.property_id, 'INVENTORY', 'subAmount', i.amt);
    return [...out.values()].sort((a, b) => (a.propertyId ?? '').localeCompare(b.propertyId ?? '') || CARRY_FORWARD_CATEGORIES.indexOf(a.category) - CARRY_FORWARD_CATEGORIES.indexOf(b.category));
  }

  /** Lệch giữa sổ cái và thẻ kho (chỉ kho có cả hai số) */
  private variances(rows: CarryRow[]) {
    return rows.filter((r) => r.category === 'INVENTORY' && (r.glAmount ?? 0n) !== (r.subAmount ?? 0n)).map((r) => ({ propertyId: r.propertyId, category: r.category, gl: r.glAmount ?? 0n, sub: r.subAmount ?? 0n, diff: (r.glAmount ?? 0n) - (r.subAmount ?? 0n) }));
  }

  private snapshotHash(rows: BalanceRow[]) {
    return createHash('sha256').update(canonicalJson(rows.map((r) => [r.property_id, r.account_code, r.partner_type, r.partner_id, r.net]))).digest('hex');
  }

  async status(year: number) {
    const r = await this.range(year);
    const closed = await this.prisma.fiscalYearClose.findUnique({ where: { fiscalYear: year }, include: { carryForwards: true } });
    const c = await this.checks(this.prisma, r);
    const carry = closed
      ? closed.carryForwards.map((x) => ({ propertyId: x.propertyId, category: x.category as CarryForwardCategory, glAmount: x.glAmount, subAmount: x.subAmount }))
      : await this.carryForward(this.prisma, r.to, await this.balancesAsOf(this.prisma, r.to));
    const openingCount = closed ? await this.prisma.openingBalance.count({ where: { closeId: closed.id } }) : 0;
    const nextMonth = r.openingDate.slice(0, 7);
    const nextPeriod = await this.prisma.accountingPeriod.findUnique({ where: { month: nextMonth } });
    return {
      year, range: r, ...c, blockers: closed ? [] : c.blockers,
      carryForward: carry.map((x) => ({ ...x, label: CARRY_FORWARD_LABEL[x.category] })), variances: this.variances(carry),
      closed: closed ? { id: closed.id, closedAt: closed.closedAt, closedBy: closed.closedBy, snapshotHash: closed.snapshotHash, retainedEntryId: closed.retainedEntryId, checks: closed.checks, openingCount } : null,
      canPostRetained: !!closed && !closed.retainedEntryId && nextPeriod?.status !== PeriodStatus.CLOSED,
    };
  }

  async close(year: number, dto: YearCloseDto, u: AuthUser) {
    this.assertChain(u);
    const r = await this.range(year);
    return this.prisma.serializable(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('gl:close'))`;
      const c = await this.checks(tx, r);
      if (c.blockers.length) throw new ConflictException({ statusCode: 409, code: 'YEAR_CLOSE_BLOCKED', message: `Chưa khoá được năm ${year}: ${c.blockers.map((b) => b.message).join('; ')}`, blockers: c.blockers });
      const balances = await this.balancesAsOf(tx, r.to);
      const carry = await this.carryForward(tx, r.to, balances);
      const variances = this.variances(carry);
      const note = dto.note?.trim() ?? '';
      if (variances.length && (!dto.acknowledgeVariances || note.length < 10)) {
        throw new ConflictException({ statusCode: 409, code: 'YEAR_CLOSE_VARIANCE', message: `Sổ cái lệch thẻ kho ở ${variances.map((v) => `${v.propertyId ?? 'chung'} (${v.diff.toString()} đồng)`).join(', ')}: xử lý chênh lệch trước, hoặc xác nhận và ghi giải trình (ít nhất 10 ký tự)`, variances: variances.map((v) => ({ ...v, gl: v.gl.toString(), sub: v.sub.toString(), diff: v.diff.toString() })) });
      }
      // Chuyển 4212 → 4211 ngày đầu năm sau (khi tháng đó còn mở)
      let retainedEntryId: string | null = null;
      const nextPeriod = await tx.accountingPeriod.findUnique({ where: { month: r.openingDate.slice(0, 7) } });
      if (nextPeriod?.status !== PeriodStatus.CLOSED) retainedEntryId = await this.postRetainedTx(tx, year, r, balances, u.username);
      const hash = this.snapshotHash(balances);
      const close = await tx.fiscalYearClose.create({
        data: {
          fiscalYear: year, fromDate: toDbDate(r.from), toDate: toDbDate(r.to), openingDate: toDbDate(r.openingDate), snapshotHash: hash, retainedEntryId, closedBy: u.username,
          checks: JSON.parse(JSON.stringify({ months: c.months, trialBalance: c.trialBalance, result911: c.result911, variances, acknowledgeVariances: !!dto.acknowledgeVariances, note: note || null }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))),
        },
      });
      if (balances.length) {
        await tx.openingBalance.createMany({
          data: balances.map((b) => ({ closeId: close.id, fiscalYear: year + 1, openingDate: toDbDate(r.openingDate), propertyId: b.property_id, accountCode: b.account_code, partnerType: b.partner_type, partnerId: b.partner_id, category: openingCategory(b.account_code), ...splitBalance(b.net) })),
        });
      }
      if (carry.length) await tx.fiscalCarryForward.createMany({ data: carry.map((x) => ({ closeId: close.id, fiscalYear: year, propertyId: x.propertyId, category: x.category, glAmount: x.glAmount, subAmount: x.subAmount })) });
      await this.audit.log(tx, { actor: u.username, action: 'gl.year.close', entity: 'fiscal_year_close', entityId: String(year), after: { from: r.from, to: r.to, openingRows: balances.length, snapshotHash: hash, retainedEntryId, variances: variances.length, note: note || null }, sensitive: true });
      return { year, closeId: close.id, openingRows: balances.length, snapshotHash: hash, retainedEntryId };
    });
  }

  /** Bút toán chuyển 4212 → 4211 theo cơ sở, ngày đầu năm sau */
  private async postRetainedTx(tx: Db, year: number, r: FiscalYearRange, balances: BalanceRow[], actor: string): Promise<string | null> {
    const by = new Map<string | null, bigint>();
    for (const b of balances) if (b.account_code === '4212') by.set(b.property_id, (by.get(b.property_id) ?? 0n) + b.net);
    const lines: { account: string; debit?: bigint; credit?: bigint; propertyId: string | null; description: string }[] = [];
    for (const [pid, net] of by) {
      if (net < 0n) lines.push({ account: '4212', debit: -net, propertyId: pid, description: `Kết chuyển lợi nhuận năm ${year}` }, { account: '4211', credit: -net, propertyId: pid, description: `Kết chuyển lợi nhuận năm ${year}` });
      if (net > 0n) lines.push({ account: '4211', debit: net, propertyId: pid, description: `Kết chuyển lỗ năm ${year}` }, { account: '4212', credit: net, propertyId: pid, description: `Kết chuyển lỗ năm ${year}` });
    }
    if (!lines.length) return null;
    const e = await this.ledger.postTx(tx, { voucherType: VoucherType.KC, postingDate: r.openingDate, description: `Chuyển lợi nhuận chưa phân phối năm ${year} (4212) sang lũy kế năm trước (4211)`, source: 'CLOSING', sourceRef: `FY:${year}:4212`, actor, lines });
    return e.id;
  }

  /** Ghi bút toán 4212 → 4211 sau (khi lúc khoá năm tháng đầu năm sau đã khoá; nay đã mở lại) */
  async postRetained(year: number, u: AuthUser) {
    this.assertChain(u);
    const r = await this.range(year);
    return this.prisma.serializable(async (tx) => {
      const close = await tx.fiscalYearClose.findUnique({ where: { fiscalYear: year } });
      if (!close) throw new NotFoundException('Năm chưa khoá sổ');
      if (close.retainedEntryId) throw new ConflictException('Đã ghi bút toán chuyển 4212 → 4211');
      const rows = await tx.openingBalance.findMany({ where: { closeId: close.id, accountCode: '4212' } });
      const balances: BalanceRow[] = rows.map((b) => ({ property_id: b.propertyId, account_code: b.accountCode, partner_type: b.partnerType, partner_id: b.partnerId, net: b.debit - b.credit }));
      const id = await this.postRetainedTx(tx, year, r, balances, u.username);
      if (!id) throw new ConflictException('TK 4212 không có số dư cuối năm');
      await tx.fiscalYearClose.update({ where: { id: close.id }, data: { retainedEntryId: id } });
      await this.audit.log(tx, { actor: u.username, action: 'gl.year.retained', entity: 'fiscal_year_close', entityId: String(year), after: { entryId: id } });
      return { year, retainedEntryId: id };
    });
  }

  /** Số dư đầu năm đã chốt (lọc theo nhóm / tài khoản) */
  async openingBalances(year: number, category?: string) {
    const close = await this.prisma.fiscalYearClose.findUnique({ where: { fiscalYear: year } });
    if (!close) throw new NotFoundException('Năm chưa khoá sổ');
    const rows = await this.prisma.openingBalance.findMany({ where: { closeId: close.id, category: category || undefined }, orderBy: [{ accountCode: 'asc' }, { propertyId: 'asc' }, { partnerType: 'asc' }, { partnerId: 'asc' }], take: 5000 });
    const accounts = new Map((await this.prisma.ledgerAccount.findMany({ where: { code: { in: [...new Set(rows.map((r) => r.accountCode))] } }, select: { code: true, name: true } })).map((a) => [a.code, a.name]));
    return { year, openingDate: close.openingDate.toISOString().slice(0, 10), rows: rows.map((r) => ({ ...r, accountName: accounts.get(r.accountCode) ?? '' })), totals: { debit: rows.reduce((s, r) => s + r.debit, 0n), credit: rows.reduce((s, r) => s + r.credit, 0n) } };
  }

  /** Kiểm lại: số dư sổ cái hiện tại tại ngày cuối năm có còn khớp bảng đã chốt */
  async verify(year: number) {
    const close = await this.prisma.fiscalYearClose.findUnique({ where: { fiscalYear: year } });
    if (!close) throw new NotFoundException('Năm chưa khoá sổ');
    const now = await this.balancesAsOf(this.prisma, close.toDate.toISOString().slice(0, 10));
    const ok = this.snapshotHash(now) === close.snapshotHash;
    let diffs: { account: string; propertyId: string | null; partner: string | null; snapshot: bigint; now: bigint }[] = [];
    if (!ok) {
      const snap = await this.prisma.openingBalance.findMany({ where: { closeId: close.id } });
      const key = (p: string | null, a: string, t: string | null, i: string | null) => `${p ?? ''}|${a}|${t ?? ''}|${i ?? ''}`;
      const m = new Map<string, { account: string; propertyId: string | null; partner: string | null; snapshot: bigint; now: bigint }>();
      for (const s of snap) m.set(key(s.propertyId, s.accountCode, s.partnerType, s.partnerId), { account: s.accountCode, propertyId: s.propertyId, partner: s.partnerType ? `${s.partnerType}:${s.partnerId ?? ''}` : null, snapshot: s.debit - s.credit, now: 0n });
      for (const n of now) {
        const k = key(n.property_id, n.account_code, n.partner_type, n.partner_id);
        const cur = m.get(k) ?? { account: n.account_code, propertyId: n.property_id, partner: n.partner_type ? `${n.partner_type}:${n.partner_id ?? ''}` : null, snapshot: 0n, now: 0n };
        cur.now = n.net;
        m.set(k, cur);
      }
      diffs = [...m.values()].filter((d) => d.snapshot !== d.now);
    }
    return { year, ok, snapshotHash: close.snapshotHash, diffs };
  }

  async exportGrid(year: number) {
    const o = await this.openingBalances(year);
    const grid: unknown[][] = [
      ['Tài khoản', 'Tên tài khoản', 'Cơ sở', 'Loại đối tượng', 'Mã đối tượng', 'Nhóm', 'Dư Nợ', 'Dư Có'],
      ...o.rows.map((r) => [r.accountCode, r.accountName, r.propertyId ?? '', r.partnerType ?? '', r.partnerId ?? '', r.category, r.debit, r.credit]),
      ['Cộng', '', '', '', '', '', o.totals.debit, o.totals.credit],
    ];
    return { grid, openingDate: o.openingDate };
  }
}

@Controller('accounting/fiscal-years')
export class YearEndController {
  constructor(private readonly svc: YearEndService, private readonly ex: ExportService) {}

  @Allow(BOOK, 'any') @Perm('GL.YEAR.CLOSE|GL.PERIOD') @Get(':year')
  status(@Param('year', ParseIntPipe) year: number) {
    return this.svc.status(year);
  }

  @Allow(BOOK, 'any') @Perm('GL.YEAR.CLOSE') @Post(':year/close') @HttpCode(200)
  close(@Param('year', ParseIntPipe) year: number, @Body() dto: YearCloseDto, @CurrentUser() u: AuthUser) {
    return this.svc.close(year, dto, u);
  }

  @Allow(BOOK, 'any') @Perm('GL.YEAR.CLOSE') @Post(':year/retained-transfer') @HttpCode(200)
  retained(@Param('year', ParseIntPipe) year: number, @CurrentUser() u: AuthUser) {
    return this.svc.postRetained(year, u);
  }

  @Allow(BOOK, 'any') @Perm('GL.YEAR.CLOSE|GL.PERIOD') @Get(':year/opening-balances')
  opening(@Param('year', ParseIntPipe) year: number, @Query('category') category?: string) {
    return this.svc.openingBalances(year, category && /^[A-Z]{2,12}$/.test(category) ? category : undefined);
  }

  @Allow(BOOK, 'any') @Perm('GL.YEAR.CLOSE|GL.PERIOD') @Get(':year/verify')
  verify(@Param('year', ParseIntPipe) year: number) {
    return this.svc.verify(year);
  }

  @Allow(BOOK, 'any') @Perm('GL.YEAR.CLOSE|GL.PERIOD') @Get(':year/opening-balances/export')
  async export(@Param('year', ParseIntPipe) year: number, @Query() q: YearExportQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.exportGrid(year);
    return this.ex.send(res, u, q.format, { module: 'SO_DU_DAU_NAM', title: `Số dư đầu năm tài chính ${year + 1}`, subtitle: `Chốt từ sổ cái tại ngày cuối năm ${year}`, date: f.openingDate, grid: f.grid });
  }
}

/** Dùng ở AccountingService.reopenPeriod */
export async function assertMonthNotInClosedYear(db: Db, month: string) {
  const d = toDbDate(`${month}-01`);
  const c = await db.fiscalYearClose.findFirst({ where: { fromDate: { lte: d }, toDate: { gte: d } }, select: { fiscalYear: true } });
  if (c) throw fy409(`Tháng ${month.slice(5)}/${month.slice(0, 4)} thuộc năm tài chính ${c.fiscalYear} đã khoá sổ năm: không mở lại được. Điều chỉnh ghi vào năm sau.`);
}
