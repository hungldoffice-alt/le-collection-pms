import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { StatementLineStatus } from '@lc/db';
import { addDays, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { randomUUID } from 'node:crypto';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { matchStatement } from './bank-recon';

export interface StatementInput { transactionRef: string; valueDate: string; amount: string; description: string }

const windowDays = () => Math.max(0, Math.min(15, Number(process.env.BANK_RECON_WINDOW_DAYS ?? 3)));
const monthEnd = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);

@Injectable()
export class BankReconService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Tài khoản ngân hàng có thể đối soát: tài khoản 112x được hạch toán */
  accounts() {
    return this.prisma.ledgerAccount.findMany({ where: { code: { startsWith: '112' }, isPostable: true }, select: { code: true, name: true }, orderBy: { code: 'asc' } });
  }

  private async assertAccount(code: string) {
    const a = await this.prisma.ledgerAccount.findUnique({ where: { code } });
    if (!a || !code.startsWith('112') || !a.isPostable) throw new BadRequestException(`${code} không phải tài khoản tiền gửi ngân hàng hạch toán được (112x)`);
  }

  async import(dto: { bankAccount: string; propertyId?: string | null; lines: StatementInput[] }, u: AuthUser) {
    await this.assertAccount(dto.bankAccount);
    if (!dto.lines.length) throw new BadRequestException('Sao kê không có dòng nào');
    const batch = randomUUID();
    const seen = new Set<string>();
    const rows = dto.lines.map((l, i) => {
      const ref = l.transactionRef.trim();
      const amount = BigInt(l.amount);
      if (amount === 0n) throw new BadRequestException(`Dòng ${i + 1}: số tiền bằng 0`);
      if (seen.has(ref)) throw new BadRequestException(`Dòng ${i + 1}: số tham chiếu ${ref} lặp trong file`);
      seen.add(ref);
      return { bankAccount: dto.bankAccount, propertyId: dto.propertyId ?? null, transactionRef: ref, valueDate: toDbDate(l.valueDate as IsoDate), amount, description: l.description.trim().slice(0, 500), importBatch: batch, createdBy: u.username };
    });
    const created = await this.prisma.$transaction(async (tx) => {
      const r = await tx.bankStatementLine.createMany({ data: rows, skipDuplicates: true });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId ?? undefined, action: 'bank.statement_import', entity: 'bank_statement', entityId: batch, after: { bankAccount: dto.bankAccount, lines: rows.length, created: r.count } });
      return r.count;
    });
    const m = await this.autoMatch(dto.bankAccount, u);
    return { batch, imported: created, duplicates: rows.length - created, matched: m.matched, unmatched: await this.prisma.bankStatementLine.count({ where: { bankAccount: dto.bankAccount, status: StatementLineStatus.UNMATCHED } }) };
  }

  /** Khớp tự động mọi dòng còn treo của một tài khoản */
  async autoMatch(bankAccount: string, u: AuthUser) {
    await this.assertAccount(bankAccount);
    return this.prisma.serializable(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bankrecon:' + bankAccount}))`;
      const open = await tx.bankStatementLine.findMany({ where: { bankAccount, status: StatementLineStatus.UNMATCHED } });
      if (!open.length) return { matched: 0 };
      const w = windowDays();
      const dates = open.map((s) => fromDbDate(s.valueDate)).sort();
      const book = await tx.glLine.findMany({
        where: { accountCode: bankAccount, statementLine: null, postingDate: { gte: toDbDate(addDays(dates[0], -w)), lte: toDbDate(addDays(dates[dates.length - 1], w)) } },
        select: { id: true, postingDate: true, debit: true, credit: true, description: true, entry: { select: { voucherNo: true, description: true, sourceRef: true } } },
      });
      const res = matchStatement(
        open.map((s) => ({ id: s.id, transactionRef: s.transactionRef, valueDate: fromDbDate(s.valueDate), amount: s.amount, description: s.description })),
        book.map((b) => ({ id: b.id, postingDate: fromDbDate(b.postingDate), amount: b.debit - b.credit, voucherNo: b.entry.voucherNo, text: `${b.description ?? ''} ${b.entry.description} ${b.entry.sourceRef ?? ''}` })),
        w,
      );
      const at = new Date();
      for (const m of res) await tx.bankStatementLine.update({ where: { id: m.stmtId }, data: { status: StatementLineStatus.MATCHED, glLineId: m.bookId, matchRule: m.rule, matchedBy: u.username, matchedAt: at } });
      if (res.length) await this.audit.log(tx, { actor: u.username, action: 'bank.auto_match', entity: 'bank_statement', entityId: bankAccount, after: { matched: res.length } });
      return { matched: res.length };
    });
  }

  /** Kế toán chọn dòng sổ cho dòng treo: cùng tài khoản, cùng số tiền, dòng sổ chưa khớp */
  async match(id: string, glLineId: string, u: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      const s = await tx.bankStatementLine.findUnique({ where: { id } });
      if (!s) throw new NotFoundException('Không có dòng sao kê');
      if (s.status !== StatementLineStatus.UNMATCHED) throw new ConflictException('Dòng sao kê đã xử lý');
      const g = await tx.glLine.findUnique({ where: { id: glLineId }, include: { statementLine: true, entry: { select: { voucherNo: true } } } });
      if (!g || g.accountCode !== s.bankAccount) throw new BadRequestException('Dòng sổ không thuộc tài khoản ngân hàng này');
      if (g.statementLine) throw new ConflictException(`Chứng từ ${g.entry.voucherNo} đã khớp với dòng sao kê khác`);
      if (g.debit - g.credit !== s.amount) throw new BadRequestException('Số tiền trên sổ khác sao kê: ghi bút toán điều chỉnh (phí, lãi, chênh lệch) rồi khớp');
      const n = await tx.bankStatementLine.update({ where: { id }, data: { status: StatementLineStatus.MATCHED, glLineId, matchRule: 'MANUAL', matchedBy: u.username, matchedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId ?? undefined, action: 'bank.match', entity: 'bank_statement_line', entityId: id, after: { glLineId, voucherNo: g.entry.voucherNo } });
      return n;
    });
  }

  async ignore(id: string, reason: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.bankStatementLine.findUnique({ where: { id } });
      if (!s) throw new NotFoundException('Không có dòng sao kê');
      if (s.status !== StatementLineStatus.UNMATCHED) throw new ConflictException('Dòng sao kê đã xử lý');
      await this.assertOpen(tx, fromDbDate(s.valueDate));
      const n = await tx.bankStatementLine.update({ where: { id }, data: { status: StatementLineStatus.IGNORED, ignoreReason: reason.trim(), matchedBy: u.username, matchedAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId ?? undefined, action: 'bank.ignore', entity: 'bank_statement_line', entityId: id, after: { reason, amount: s.amount, ref: s.transactionRef }, sensitive: true });
      return n;
    });
  }

  /** Bỏ khớp (khớp nhầm), chỉ khi kỳ của dòng sao kê chưa khoá */
  async unmatch(id: string, reason: string, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.bankStatementLine.findUnique({ where: { id } });
      if (!s) throw new NotFoundException('Không có dòng sao kê');
      if (s.status === StatementLineStatus.UNMATCHED) throw new ConflictException('Dòng sao kê đang treo');
      await this.assertOpen(tx, fromDbDate(s.valueDate));
      const n = await tx.bankStatementLine.update({ where: { id }, data: { status: StatementLineStatus.UNMATCHED, glLineId: null, matchRule: null, matchedBy: null, matchedAt: null, ignoreReason: null } });
      await this.audit.log(tx, { actor: u.username, propertyId: s.propertyId ?? undefined, action: 'bank.unmatch', entity: 'bank_statement_line', entityId: id, before: { status: s.status, glLineId: s.glLineId, ignoreReason: s.ignoreReason }, after: { reason }, sensitive: true });
      return n;
    });
  }

  private async assertOpen(tx: { accountingPeriod: PrismaService['accountingPeriod'] }, date: string) {
    const p = await tx.accountingPeriod.findUnique({ where: { month: date.slice(0, 7) } });
    if (p?.status === 'CLOSED') throw new ConflictException(`Kỳ ${date.slice(0, 7)} đã khoá sổ`);
  }

  /** Bảng đối soát một tháng: sao kê theo trạng thái, sổ chưa có trên sao kê, chênh lệch */
  async view(bankAccount: string, month: string) {
    await this.assertAccount(bankAccount);
    const from = toDbDate(`${month}-01` as IsoDate);
    const to = toDbDate(monthEnd(month) as IsoDate);
    const [lines, bookOpen, bookSum] = await Promise.all([
      this.prisma.bankStatementLine.findMany({ where: { bankAccount, valueDate: { gte: from, lte: to } }, orderBy: [{ valueDate: 'asc' }, { transactionRef: 'asc' }], include: { glLine: { select: { postingDate: true, entry: { select: { voucherNo: true, description: true } } } } } }),
      this.prisma.glLine.findMany({ where: { accountCode: bankAccount, postingDate: { gte: from, lte: to }, statementLine: null }, orderBy: { postingDate: 'asc' }, select: { id: true, postingDate: true, debit: true, credit: true, description: true, propertyId: true, entry: { select: { voucherNo: true, description: true } } } }),
      this.prisma.glLine.aggregate({ where: { accountCode: bankAccount, postingDate: { gte: from, lte: to } }, _sum: { debit: true, credit: true } }),
    ]);
    const stmtNet = lines.reduce((a, l) => a + l.amount, 0n);
    const bookNet = (bookSum._sum.debit ?? 0n) - (bookSum._sum.credit ?? 0n);
    const count = (st: StatementLineStatus) => lines.filter((l) => l.status === st).length;
    return {
      bankAccount, month,
      summary: { lines: lines.length, unmatched: count(StatementLineStatus.UNMATCHED), matched: count(StatementLineStatus.MATCHED), ignored: count(StatementLineStatus.IGNORED), statementNet: stmtNet, bookNet, difference: stmtNet - bookNet, bookNotOnStatement: bookOpen.length },
      lines: lines.map((l) => ({ id: l.id, transactionRef: l.transactionRef, valueDate: fromDbDate(l.valueDate), amount: l.amount, description: l.description, status: l.status, matchRule: l.matchRule, matchedBy: l.matchedBy, ignoreReason: l.ignoreReason, voucherNo: l.glLine?.entry.voucherNo ?? null, bookDate: l.glLine ? fromDbDate(l.glLine.postingDate) : null })),
      bookOpen: bookOpen.map((b) => ({ id: b.id, postingDate: fromDbDate(b.postingDate), amount: b.debit - b.credit, voucherNo: b.entry.voucherNo, description: b.description ?? b.entry.description, propertyId: b.propertyId })),
    };
  }

}

/** Chặn khoá sổ tháng khi còn dòng sao kê treo trong tháng (gọi từ khoá sổ) */
export async function assertNoBankSuspense(prisma: Pick<PrismaService, 'bankStatementLine'>, month: string) {
  const rows = await prisma.bankStatementLine.groupBy({ by: ['bankAccount'], where: { status: StatementLineStatus.UNMATCHED, valueDate: { gte: toDbDate(`${month}-01` as IsoDate), lte: toDbDate(monthEnd(month) as IsoDate) } }, _count: true });
  if (rows.length) throw new ConflictException(`Còn khoản ngân hàng treo chưa đối soát trong tháng ${month}: ${rows.map((r) => `TK ${r.bankAccount} (${r._count} dòng)`).join(', ')}. Khớp hoặc giải trình trước khi khoá sổ.`);
}
