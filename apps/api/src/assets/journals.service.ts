import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AllocationBasis, Role, type AllocationRule, type JournalTemplate } from '@lc/db';
import { type IsoDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { R } from '../auth/decorators';
import { LedgerService, type PostLine } from '../accounting/ledger.service';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import type { AllocationRuleDto, JournalTemplateDto, PostTemplateDto, ShareDto, TemplateLineDto, UpdateAllocationRuleDto, UpdateJournalTemplateDto } from './dto';
import { firstDay, lastDay } from './period';

export const SRC_TPL = 'TEMPLATE';
export const SRC_ALLOC = 'ALLOC';
/** TK chi phí chung được phân bổ: chi phí sản xuất chung, bán hàng, quản lý */
export const ALLOC_PREFIXES = ['627', '641', '642'];

type TplLine = { account: string; side: 'D' | 'C'; amount: string; usaliDept?: string; propertyId?: string; description?: string };

/** Lấy sourceRef mới cho lần ghi thứ n; chặn khi đã có chứng từ chưa đảo cùng tiền tố (mỗi kỳ chỉ ghi một lần). */
async function nextRef(tx: Tx, prefix: string, what: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
  const es = await tx.glEntry.findMany({ where: { sourceRef: { startsWith: prefix + ':' } }, include: { reversedBy: { select: { id: true } } } });
  const live = es.find((e) => !e.reversedBy);
  if (live) throw new ConflictException(`${what} đã ghi bằng ${live.voucherNo}; đảo chứng từ đó nếu cần ghi lại`);
  return `${prefix}:${es.length + 1}`;
}

/**
 * Bút toán mẫu (ghi định kỳ: thuê nhà, lãi vay, lương khoán…) và phân bổ chi phí chung của văn phòng công ty cho các cơ sở
 * theo tỷ lệ cố định, số phòng hoặc doanh thu thuần trong kỳ. Mỗi mẫu / quy tắc chỉ ghi một lần mỗi tháng (đảo chứng từ để ghi lại).
 */
@Injectable()
export class JournalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  /** Kế toán / quản lý toàn chuỗi (bút toán cấp công ty) */
  private assertChain(u: AuthUser) {
    if (!u.roles.some((r) => r.propertyId === null && (r.role === Role.ADMIN || (R.FINANCE as Role[]).includes(r.role)))) throw new ForbiddenException('Chỉ kế toán / quản lý toàn chuỗi');
  }
  private assertFor(u: AuthUser, propertyId: string | null) {
    if (propertyId === null) return this.assertChain(u);
    if (!can(u, R.FINANCE, propertyId)) throw new ForbiddenException(`Bạn không có quyền kế toán tại ${propertyId}`);
  }

  private async checkAccounts(codes: string[]) {
    const uniq = [...new Set(codes)];
    const as = await this.prisma.ledgerAccount.findMany({ where: { code: { in: uniq } } });
    for (const c of uniq) {
      const a = as.find((x) => x.code === c);
      if (!a?.isPostable || !a.isActive) throw new BadRequestException(`TK ${c} không có hoặc là tài khoản tổng hợp`);
    }
  }
  private async checkProperties(ids: (string | undefined | null)[]) {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))];
    const n = await this.prisma.property.count({ where: { id: { in: uniq } } });
    if (n !== uniq.length) throw new BadRequestException('Có mã cơ sở không tồn tại');
  }
  private async checkLines(lines: TemplateLineDto[]) {
    await this.checkAccounts(lines.map((l) => l.account));
    await this.checkProperties(lines.map((l) => l.propertyId));
    if (!lines.some((l) => l.side === 'D') || !lines.some((l) => l.side === 'C')) throw new BadRequestException('Mẫu cần có cả dòng Nợ và dòng Có');
    if (lines.every((l) => BigInt(l.amount) > 0n)) {
      const dr = lines.filter((l) => l.side === 'D').reduce((s, l) => s + BigInt(l.amount), 0n);
      const cr = lines.filter((l) => l.side === 'C').reduce((s, l) => s + BigInt(l.amount), 0n);
      if (dr !== cr) throw new BadRequestException(`Mẫu không cân: Nợ ${dr}, Có ${cr}`);
    }
  }

  // ------------------------------------------------------------ bút toán mẫu

  async templates(u: AuthUser) {
    const all = await this.prisma.journalTemplate.findMany({ orderBy: { code: 'asc' } });
    const chain = u.roles.some((r) => r.propertyId === null);
    return all.filter((t) => chain || (t.propertyId && can(u, [...R.FINANCE, Role.VIEWER], t.propertyId)));
  }

  async createTemplate(dto: JournalTemplateDto, u: AuthUser) {
    this.assertFor(u, dto.propertyId ?? null);
    if (await this.prisma.journalTemplate.findUnique({ where: { code: dto.code } })) throw new ConflictException(`Mã mẫu ${dto.code} đã có`);
    await this.checkProperties([dto.propertyId]);
    await this.checkLines(dto.lines);
    return this.prisma.$transaction(async (tx) => {
      const t = await tx.journalTemplate.create({ data: { code: dto.code, name: dto.name, voucherType: dto.voucherType ?? 'TH', propertyId: dto.propertyId ?? null, description: dto.description, lines: dto.lines as object[], createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: t.propertyId ?? undefined, action: 'journal_template.create', entity: 'journal_template', entityId: t.id, after: t });
      return t;
    });
  }

  private async template(id: string) {
    const t = await this.prisma.journalTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không có bút toán mẫu');
    return t;
  }

  async updateTemplate(id: string, dto: UpdateJournalTemplateDto, u: AuthUser) {
    const t = await this.template(id);
    this.assertFor(u, t.propertyId);
    if (dto.lines) await this.checkLines(dto.lines);
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.journalTemplate.update({ where: { id }, data: { name: dto.name, description: dto.description, isActive: dto.isActive, lines: dto.lines ? (dto.lines as object[]) : undefined } });
      await this.audit.log(tx, { actor: u.username, propertyId: t.propertyId ?? undefined, action: 'journal_template.update', entity: 'journal_template', entityId: id, before: t, after: n });
      return n;
    });
  }

  async postTemplate(id: string, dto: PostTemplateDto, u: AuthUser) {
    const t: JournalTemplate = await this.template(id);
    this.assertFor(u, t.propertyId);
    if (!t.isActive) throw new ConflictException('Mẫu đã ngừng dùng');
    const tl = t.lines as unknown as TplLine[];
    if (dto.amounts && dto.amounts.length !== tl.length) throw new BadRequestException(`Cần ${tl.length} số tiền theo thứ tự dòng mẫu`);
    const date = dto.date.slice(0, 10) as IsoDate;
    const lines: PostLine[] = tl.map((l, i) => {
      const amt = BigInt(dto.amounts?.[i] ?? l.amount);
      return { account: l.account, [l.side === 'D' ? 'debit' : 'credit']: amt, description: l.description ?? t.description, usaliDept: l.usaliDept ?? null, propertyId: l.propertyId ?? t.propertyId };
    });
    return this.prisma.$transaction(async (tx) => {
      const ref = await nextRef(tx, `TPL:${t.id}:${date.slice(0, 7)}`, `Mẫu ${t.code} tháng ${date.slice(0, 7)}`);
      const e = await this.ledger.postTx(tx, { voucherType: t.voucherType, postingDate: date, propertyId: t.propertyId, description: dto.description ?? `${t.description} tháng ${date.slice(5, 7)}/${date.slice(0, 4)}`, source: SRC_TPL, sourceRef: ref, actor: u.username, lines });
      await this.audit.log(tx, { actor: u.username, propertyId: t.propertyId ?? undefined, action: 'journal_template.post', entity: 'gl_entry', entityId: e.id, after: { template: t.code, voucherNo: e.voucherNo } });
      return { id: e.id, voucherNo: e.voucherNo, postingDate: date };
    });
  }

  // ------------------------------------------------------------ phân bổ chi phí chung

  async rules(u: AuthUser) {
    if (!u.roles.some((r) => r.role === Role.ADMIN || r.role === Role.VIEWER || (R.FINANCE as Role[]).includes(r.role))) throw new ForbiddenException();
    return this.prisma.allocationRule.findMany({ orderBy: { code: 'asc' } });
  }

  private async checkRule(basis: AllocationBasis, targets: string[], shares?: ShareDto[] | null) {
    if (new Set(targets).size !== targets.length) throw new BadRequestException('Cơ sở nhận phân bổ bị trùng');
    await this.checkProperties(targets);
    if (basis === AllocationBasis.FIXED) {
      if (!shares?.length) throw new BadRequestException('Tỷ lệ cố định cần nhập % cho từng cơ sở');
      const ids = shares.map((s) => s.propertyId).sort();
      if (ids.join() !== [...targets].sort().join()) throw new BadRequestException('Tỷ lệ phải khớp đúng các cơ sở nhận phân bổ');
      const sum = shares.reduce((s, x) => s + Math.round(x.percent * 100), 0);
      if (sum !== 10000) throw new BadRequestException(`Tổng tỷ lệ phải 100% (đang ${sum / 100}%)`);
    }
  }

  async createRule(dto: AllocationRuleDto, u: AuthUser) {
    this.assertChain(u);
    if (await this.prisma.allocationRule.findUnique({ where: { code: dto.code } })) throw new ConflictException(`Mã quy tắc ${dto.code} đã có`);
    if (!ALLOC_PREFIXES.some((p) => dto.account.startsWith(p))) throw new BadRequestException(`TK phân bổ phải thuộc ${ALLOC_PREFIXES.join(', ')}`);
    await this.checkAccounts([dto.account]);
    await this.checkRule(dto.basis, dto.targets, dto.shares);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.allocationRule.create({ data: { code: dto.code, name: dto.name, account: dto.account, basis: dto.basis, targets: dto.targets, shares: dto.basis === AllocationBasis.FIXED ? (dto.shares as object[]) : undefined, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, action: 'allocation_rule.create', entity: 'allocation_rule', entityId: r.id, after: r });
      return r;
    });
  }

  private async rule(id: string) {
    const r = await this.prisma.allocationRule.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Không có quy tắc phân bổ');
    return r;
  }

  async updateRule(id: string, dto: UpdateAllocationRuleDto, u: AuthUser) {
    this.assertChain(u);
    const r = await this.rule(id);
    const basis = dto.basis ?? r.basis;
    const targets = dto.targets ?? r.targets;
    const shares = dto.shares === undefined ? (r.shares as unknown as ShareDto[] | null) : dto.shares;
    await this.checkRule(basis, targets, shares);
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.allocationRule.update({ where: { id }, data: { name: dto.name, isActive: dto.isActive, basis, targets, shares: basis === AllocationBasis.FIXED ? (shares as object[]) : undefined } });
      await this.audit.log(tx, { actor: u.username, action: 'allocation_rule.update', entity: 'allocation_rule', entityId: id, before: r, after: n });
      return n;
    });
  }

  /** Số chi phí chung cần phân bổ (dư Nợ thuần của TK ở cấp công ty trong kỳ) và phần của từng cơ sở */
  private async compute(db: Tx, r: AllocationRule, period: string) {
    const range = { gte: new Date(firstDay(period) + 'T00:00:00Z'), lte: new Date(lastDay(period) + 'T00:00:00Z') };
    const pool = await db.glLine.aggregate({
      _sum: { debit: true, credit: true },
      where: { accountCode: r.account, propertyId: null, postingDate: range, entry: { source: { not: SRC_ALLOC }, NOT: { reversalOf: { is: { source: SRC_ALLOC } } } } },
    });
    const amount = (pool._sum.debit ?? 0n) - (pool._sum.credit ?? 0n);
    let weights: Map<string, bigint>;
    if (r.basis === AllocationBasis.FIXED) {
      weights = new Map((r.shares as unknown as ShareDto[]).map((s) => [s.propertyId, BigInt(Math.round(s.percent * 100))]));
    } else if (r.basis === AllocationBasis.ROOMS) {
      const g = await db.room.groupBy({ by: ['propertyId'], where: { propertyId: { in: r.targets }, isActive: true }, _count: { _all: true } });
      weights = new Map(r.targets.map((t) => [t, BigInt(g.find((x) => x.propertyId === t)?._count._all ?? 0)]));
    } else {
      const g = await db.glLine.groupBy({ by: ['propertyId'], where: { accountCode: { startsWith: '511' }, propertyId: { in: r.targets }, postingDate: range, entry: { voucherType: { not: 'KC' } } }, _sum: { debit: true, credit: true } });
      weights = new Map(
        r.targets.map((t) => {
          const x = g.find((y) => y.propertyId === t);
          const net = (x?._sum.credit ?? 0n) - (x?._sum.debit ?? 0n);
          return [t, net > 0n ? net : 0n];
        }),
      );
    }
    const total = [...weights.values()].reduce((s, w) => s + w, 0n);
    const shares = r.targets.map((t) => ({ propertyId: t, weight: weights.get(t) ?? 0n, amount: total > 0n && amount > 0n ? (amount * (weights.get(t) ?? 0n)) / total : 0n }));
    if (total > 0n && amount > 0n) {
      const rest = amount - shares.reduce((s, x) => s + x.amount, 0n);
      const big = shares.reduce((m, x) => (x.weight > m.weight ? x : m), shares[0]);
      big.amount += rest;
    }
    return { amount, totalWeight: total, shares };
  }

  async previewRule(id: string, period: string, u: AuthUser) {
    const r = await this.rule(id);
    if (!u.roles.some((x) => x.role === Role.ADMIN || x.role === Role.VIEWER || (R.FINANCE as Role[]).includes(x.role))) throw new ForbiddenException();
    return { rule: r.code, period, postingDate: lastDay(period), ...(await this.compute(this.prisma as unknown as Tx, r, period)) };
  }

  async runRule(id: string, period: string, u: AuthUser) {
    this.assertChain(u);
    const r = await this.rule(id);
    if (!r.isActive) throw new ConflictException('Quy tắc đã ngừng dùng');
    const date = lastDay(period);
    return this.prisma.$transaction(async (tx) => {
      const ref = await nextRef(tx, `ALLOC:${r.id}:${period}`, `Phân bổ ${r.code} tháng ${period}`);
      const c = await this.compute(tx, r, period);
      if (c.amount <= 0n) throw new ConflictException(`TK ${r.account} cấp công ty không có số dư Nợ trong kỳ ${period}`);
      if (c.totalWeight <= 0n) throw new ConflictException('Không có cơ sở nào có trọng số phân bổ (phòng / doanh thu bằng 0)');
      const d = `Phân bổ ${r.name} ${period}`;
      const lines: PostLine[] = [{ account: r.account, credit: c.amount, description: d, propertyId: null }, ...c.shares.filter((s) => s.amount > 0n).map((s) => ({ account: r.account, debit: s.amount, description: d, propertyId: s.propertyId }))];
      const e = await this.ledger.postTx(tx, { voucherType: 'TH', postingDate: date, propertyId: null, description: d, source: SRC_ALLOC, sourceRef: ref, actor: u.username, lines });
      await this.audit.log(tx, { actor: u.username, action: 'allocation_rule.run', entity: 'gl_entry', entityId: e.id, after: { rule: r.code, period, amount: c.amount, voucherNo: e.voucherNo } });
      return { id: e.id, voucherNo: e.voucherNo, postingDate: date, amount: c.amount, shares: c.shares };
    });
  }

  /** Lịch sử ghi của mẫu và quy tắc phân bổ */
  async history(u: AuthUser) {
    this.assertChain(u);
    const es = await this.prisma.glEntry.findMany({ where: { source: { in: [SRC_TPL, SRC_ALLOC] }, reversalOfId: null }, include: { lines: { select: { debit: true } }, reversedBy: { select: { voucherNo: true } } }, orderBy: [{ postingDate: 'desc' }, { voucherNo: 'desc' }], take: 200 });
    return es.map((e) => ({ id: e.id, voucherNo: e.voucherNo, source: e.source, refId: e.sourceRef?.split(':')[1] ?? null, propertyId: e.propertyId, postingDate: e.postingDate.toISOString().slice(0, 10), description: e.description, total: e.lines.reduce((s, l) => s + l.debit, 0n), reversedBy: e.reversedBy?.voucherNo ?? null }));
  }
}
