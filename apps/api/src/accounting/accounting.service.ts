import { assertNoBankSuspense } from '../finance/bank-recon.service';
import { generateBrandFeeStatementsTx } from './brand-fees';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { NormalSide, PeriodStatus, Prisma, Role, VoucherType } from '@lc/db';
import { fmtDate, fromDbDate, toDbDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { assertMakerChecker } from '../common/maker-checker';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAccountDto, ManualEntryDto } from './dto';
import { LedgerService, type PostLine } from './ledger.service';
import { lockPaymentTx, SRC_NONCASH_VAT, SRC_PURCHASE, unmarkPaidByEntryTx } from './purchase-payment';
import { assertMonthNotInClosedYear } from './year-end';

export const BOOK_ROLES = [Role.ACCOUNTANT, Role.MANAGER];
const monthEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
/** Quy tắc tối thiểu cho từng loại chứng từ tiền */
const CASH_RULE: Partial<Record<VoucherType, { prefix: string; side: 'debit' | 'credit'; name: string }>> = {
  PT: { prefix: '111', side: 'debit', name: 'Phiếu thu phải ghi Nợ TK 111' },
  PC: { prefix: '111', side: 'credit', name: 'Phiếu chi phải ghi Có TK 111' },
  BC: { prefix: '112', side: 'debit', name: 'Giấy báo có phải ghi Nợ TK 112' },
  BN: { prefix: '112', side: 'credit', name: 'Giấy báo nợ phải ghi Có TK 112' },
};

/**
 * Sổ kế toán pháp lý theo TT99 (hình thức Nhật ký chung): danh mục tài khoản, chứng từ tay, sổ nhật ký chung, sổ cái,
 * sổ quỹ, bảng cân đối số phát sinh, kết chuyển 911 và khoá sổ theo tháng.
 */
@Injectable()
export class AccountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  /** Báo cáo toàn công ty cần vai trò toàn chuỗi; báo cáo theo cơ sở cần vai trò tại cơ sở đó. */
  assertScope(u: AuthUser, propertyId?: string | null, roles: Role[] = BOOK_ROLES) {
    if (!can(u, roles, propertyId ?? null) || (!propertyId && !u.roles.some((r) => r.propertyId === null && (r.role === Role.ADMIN || roles.includes(r.role))))) {
      throw new ForbiddenException(propertyId ? `Bạn không có quyền sổ sách tại ${propertyId}` : 'Sổ toàn công ty chỉ dành cho kế toán, quản lý toàn chuỗi');
    }
  }

  // ------------------------------------------------------------ tài khoản

  accounts() {
    return this.prisma.ledgerAccount.findMany({ orderBy: { code: 'asc' } });
  }

  /** Mở tài khoản chi tiết dưới một tài khoản đang hạch toán được: tài khoản cha thành tổng hợp, chỉ khi cha chưa có phát sinh. */
  async createAccount(dto: CreateAccountDto, u: AuthUser) {
    const parent = await this.prisma.ledgerAccount.findUnique({ where: { code: dto.parentCode } });
    if (!parent) throw new BadRequestException('Không có tài khoản cha');
    if (!dto.code.startsWith(parent.code) || dto.code.length <= parent.code.length) throw new BadRequestException(`Mã tài khoản chi tiết phải bắt đầu bằng ${parent.code}`);
    if (await this.prisma.ledgerAccount.findUnique({ where: { code: dto.code } })) throw new ConflictException('Mã tài khoản đã có');
    if (parent.isPostable && (await this.prisma.glLine.count({ where: { accountCode: parent.code } })) > 0) throw new ConflictException(`TK ${parent.code} đã có phát sinh, không mở chi tiết được nữa`);
    return this.prisma.$transaction(async (tx) => {
      if (parent.isPostable) await tx.ledgerAccount.update({ where: { code: parent.code }, data: { isPostable: false } });
      const a = await tx.ledgerAccount.create({ data: { code: dto.code, name: dto.name, parentCode: parent.code, kind: parent.kind, normalSide: parent.normalSide, isCustom: true } });
      await this.audit.log(tx, { actor: u.username, action: 'gl.account.create', entity: 'ledger_account', entityId: a.code, after: { code: a.code, name: a.name, parent: parent.code } });
      return a;
    });
  }

  // ------------------------------------------------------------ chứng từ

  async createEntry(dto: ManualEntryDto, u: AuthUser) {
    this.assertScope(u, dto.propertyId);
    const rule = CASH_RULE[dto.voucherType];
    if (rule && !dto.lines.some((l) => l.accountCode.startsWith(rule.prefix) && BigInt(l[rule.side] ?? '0') > 0n)) throw new BadRequestException(rule.name);
    const id = await this.prisma.$transaction(async (tx) => {
      const e = await this.ledger.postTx(tx, {
        voucherType: dto.voucherType,
        postingDate: dto.postingDate,
        docDate: dto.docDate,
        propertyId: dto.propertyId,
        description: dto.description,
        counterparty: dto.counterparty,
        source: 'MANUAL',
        actor: u.username,
        lines: dto.lines.map((l) => ({ account: l.accountCode, debit: BigInt(l.debit ?? '0'), credit: BigInt(l.credit ?? '0'), description: l.description, partnerType: l.partnerType, partnerId: l.partnerId, usaliDept: l.usaliDept })),
      });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'gl.entry.create', entity: 'gl_entry', entityId: e.id, after: { voucherNo: e.voucherNo, date: dto.postingDate } });
      return e.id;
    });
    return this.entry(id);
  }

  async reverse(id: string, postingDate: string, reason: string, u: AuthUser) {
    const o = await this.prisma.glEntry.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('Không có chứng từ');
    this.assertScope(u, o.propertyId);
    if (o.voucherType === 'KC') throw new ConflictException('Bút toán kết chuyển chỉ đảo bằng mở lại kỳ');
    if (o.source === 'ASSET' || o.source === 'DEPRECIATION') throw new ConflictException('Chứng từ tài sản / khấu hao: huỷ tại màn hình Tài sản');
    if (o.source === 'PAYROLL' || o.source === 'PAYROLL_PAY') throw new ConflictException('Chứng từ lương: huỷ tại màn hình Bảng lương');
    // Phase 150: thu nhập phiếu hết hạn và chuyển 3387 giữa cơ sở gắn với trạng thái phiếu: khôi phục tại màn hình Phiếu quà tặng
    if (o.source === 'VOUCHER_BREAKAGE' || o.source === 'VOUCHER_XFER') throw new ConflictException('Chứng từ phiếu quà tặng: khôi phục phiếu tại màn hình Phiếu quà tặng');
    // Phiếu thu công nợ (kể cả khoản thu cũ đã nhận thành phiếu thu) gắn với cấn trừ hoá đơn: đảo ở đây thì hoá đơn vẫn ghi đã thu.
    // Chênh lệch tỷ giá của một dòng cấn trừ cũng vậy: gỡ dòng cấn trừ thì phần mềm tự ghi bút toán ngược.
    if (o.source === 'AR_RECEIPT' || (await this.prisma.arReceipt.findUnique({ where: { glEntryId: id }, select: { id: true } }))) throw new ConflictException('Chứng từ phiếu thu công nợ: bấm Huỷ phiếu thu ở màn hình Công nợ phải thu, thẻ Thu tiền, cấn trừ, để hoá đơn đã cấn được mở lại');
    if (o.source === 'AR_FX') throw new ConflictException('Chứng từ chênh lệch tỷ giá khi cấn trừ công nợ: bấm Huỷ cấn trừ ở màn hình Công nợ phải thu, phần mềm tự ghi bút toán ngược');
    // Chứng từ ghi sổ của một hoá đơn đầu vào còn hiệu lực: đảo ở đây thì hoá đơn vẫn còn hiệu lực (vẫn kê khai thuế, vẫn nằm trong
    // danh sách chưa trả) và không huỷ được nữa, vì huỷ hoá đơn cũng đảo đúng chứng từ này. Chỉ đường sang nút huỷ ở phân hệ nguồn.
    // Chứng từ tàu chạy của lô hàng ghép (kèm hoá đơn cước) chưa có đường huỷ riêng nên không chặn ở đây.
    const pi = await this.prisma.purchaseInvoice.findFirst({ where: { glEntryId: id, status: 'POSTED' }, select: { serial: true, invoiceNo: true, stockDocId: true } });
    if (pi?.stockDocId) throw new ConflictException(`Chứng từ của hoá đơn đầu vào ${pi.serial}/${pi.invoiceNo} ghi từ phiếu nhập kho: huỷ phiếu nhập ở phân hệ Kho để trả hàng và đảo bút toán`);
    if (pi && o.source === SRC_PURCHASE) throw new ConflictException(`Chứng từ của hoá đơn đầu vào ${pi.serial}/${pi.invoiceNo}: bấm Huỷ ở dòng hoá đơn, màn hình Kế toán, thẻ Mua vào, hoá đơn được huỷ và bút toán được đảo theo`);
    // Bút toán loại thuế khỏi khấu trừ đi theo việc trả tiền mặt một hoá đơn: đảo phiếu chi hoặc huỷ hoá đơn thì bút toán này được đảo theo
    if (o.source === SRC_NONCASH_VAT) throw new ConflictException('Bút toán loại thuế GTGT khỏi khấu trừ của hoá đơn trả tiền mặt: đảo phiếu chi đã trả hoá đơn đó hoặc huỷ hoá đơn, bút toán này được đảo theo');
    // Kiểm soát hai người: người lập chứng từ không tự đảo chứng từ của mình
    assertMakerChecker([o.createdBy], u.username, 'GL_ENTRY_REVERSE', `chứng từ ${o.voucherNo} do tài khoản này lập, cần một người khác có quyền đảo thực hiện.`);
    const res = await this.prisma.$transaction(async (tx) => {
      // khoá chứng từ và các hoá đơn đang ghi trả bằng nó trước khi lấy số chứng từ đảo: cùng thứ tự khoá với đường trả, ghi nhận, huỷ hoá đơn
      await lockPaymentTx(tx, id);
      const r = await this.ledger.reverseTx(tx, id, postingDate, reason, u.username);
      // kiểm lại sau khi đã ghi dòng đảo (dòng này giữ khoá trên chứng từ gốc): chứng từ vừa được nhận thành phiếu thu công nợ thì thôi đảo
      if (await tx.arReceipt.findUnique({ where: { glEntryId: id }, select: { id: true } })) throw new ConflictException('Chứng từ vừa được nhận thành phiếu thu công nợ: bấm Huỷ phiếu thu ở màn hình Công nợ phải thu');
      // phiếu chi đã ghi trả hoá đơn mua vào: các hoá đơn đó trở lại chưa trả, bút toán loại thuế (nếu có) được đảo theo
      const reopened = await unmarkPaidByEntryTx(tx, this.ledger, this.audit, { id, voucherNo: o.voucherNo }, postingDate, u.username);
      await this.audit.log(tx, { actor: u.username, propertyId: o.propertyId ?? undefined, action: 'gl.entry.reverse', entity: 'gl_entry', entityId: id, after: { reversal: r.voucherNo, reason, maker: o.createdBy, checker: u.username, reopenedInvoices: reopened.length ? reopened : undefined } });
      return { id: r.id, reopened };
    });
    return { ...(await this.entry(res.id)), reopenedInvoices: res.reopened };
  }

  async entry(id: string) {
    const e = await this.prisma.glEntry.findUnique({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' }, include: { account: { select: { name: true } } } }, reversedBy: { select: { id: true, voucherNo: true } }, reversalOf: { select: { id: true, voucherNo: true } } } });
    if (!e) throw new NotFoundException('Không có chứng từ');
    return e;
  }

  /** Sổ nhật ký chung */
  async journal(from: string, to: string, propertyId: string | undefined, type?: VoucherType, opts: { all?: boolean } = {}) {
    const where = { postingDate: { gte: toDbDate(from), lte: toDbDate(to) }, propertyId, voucherType: type };
    const page = (skip: number, take: number) =>
      this.prisma.glEntry.findMany({
        where,
        include: { lines: { orderBy: { lineNo: 'asc' as const }, include: { account: { select: { name: true } } } }, reversedBy: { select: { voucherNo: true } } },
        orderBy: [{ postingDate: 'asc' }, { voucherNo: 'asc' }, { id: 'asc' }],
        skip,
        take,
      });
    // Màn hình chỉ nhận JOURNAL_SCREEN_ROWS chứng từ đầu (kèm tổng số qua journalCount); bản xuất file lấy đủ, đọc từng lô.
    if (!opts.all) return page(0, JOURNAL_SCREEN_ROWS);
    const out: Awaited<ReturnType<typeof page>> = [];
    for (;;) {
      const lot = await page(out.length, BOOK_BATCH);
      out.push(...lot);
      if (lot.length < BOOK_BATCH) return out;
    }
  }

  /** Tổng số chứng từ của kỳ, để màn hình báo rõ khi chỉ hiển thị một phần. */
  journalCount(from: string, to: string, propertyId: string | undefined, type?: VoucherType) {
    return this.prisma.glEntry.count({ where: { postingDate: { gte: toDbDate(from), lte: toDbDate(to) }, propertyId, voucherType: type } });
  }

  // ------------------------------------------------------------ sổ sách

  /** Bảng cân đối số phát sinh: số dư đầu kỳ, phát sinh trong kỳ, số dư cuối kỳ theo tài khoản (cộng dồn lên tài khoản cha). */
  async trialBalance(from: string, to: string, propertyId?: string) {
    const prop = propertyId ? Prisma.sql`AND property_id = ${propertyId}` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<{ code: string; ob: bigint; dr: bigint; cr: bigint }[]>`
      SELECT account_code AS code,
             coalesce(sum(debit - credit) FILTER (WHERE posting_date < ${toDbDate(from)}::date), 0)::bigint AS ob,
             coalesce(sum(debit) FILTER (WHERE posting_date BETWEEN ${toDbDate(from)}::date AND ${toDbDate(to)}::date), 0)::bigint AS dr,
             coalesce(sum(credit) FILTER (WHERE posting_date BETWEEN ${toDbDate(from)}::date AND ${toDbDate(to)}::date), 0)::bigint AS cr
        FROM gl_lines WHERE posting_date <= ${toDbDate(to)}::date ${prop}
       GROUP BY account_code`;
    const accounts = await this.accounts();
    const by = new Map(accounts.map((a) => [a.code, { ...a, ob: 0n, dr: 0n, cr: 0n }]));
    for (const r of rows) {
      // cộng vào tài khoản và mọi tài khoản cha
      for (let a = by.get(r.code); a; a = a.parentCode ? by.get(a.parentCode) : undefined) {
        a.ob += r.ob;
        a.dr += r.dr;
        a.cr += r.cr;
      }
    }
    const split = (n: bigint) => (n >= 0n ? { debit: n, credit: 0n } : { debit: 0n, credit: -n });
    const lines = [...by.values()]
      .filter((a) => a.ob !== 0n || a.dr !== 0n || a.cr !== 0n)
      .map((a) => ({ code: a.code, name: a.name, level: a.parentCode ? (by.get(a.parentCode)?.parentCode ? 3 : 2) : 1, opening: split(a.ob), period: { debit: a.dr, credit: a.cr }, closing: split(a.ob + a.dr - a.cr) }));
    const top = lines.filter((l) => l.level === 1);
    const sum = (f: (l: (typeof lines)[number]) => bigint) => top.reduce((x, l) => x + f(l), 0n);
    return {
      from,
      to,
      propertyId: propertyId ?? null,
      lines,
      totals: {
        opening: { debit: sum((l) => l.opening.debit), credit: sum((l) => l.opening.credit) },
        period: { debit: sum((l) => l.period.debit), credit: sum((l) => l.period.credit) },
        closing: { debit: sum((l) => l.closing.debit), credit: sum((l) => l.closing.credit) },
      },
    };
  }

  /** Sổ cái / sổ chi tiết một tài khoản (gồm tài khoản con), có tài khoản đối ứng và số dư lũy kế. Sổ quỹ tiền mặt = TK 111. */
  async ledgerBook(account: string, from: string, to: string, propertyId?: string, opts: { all?: boolean } = {}) {
    const acct = await this.prisma.ledgerAccount.findUnique({ where: { code: account } });
    if (!acct) throw new NotFoundException('Không có tài khoản');
    const book = await readBook(this.prisma, { accountCode: { startsWith: account }, propertyId }, account, from, to, acct.normalSide, opts.all);
    return { account: { code: acct.code, name: acct.name, normalSide: acct.normalSide }, from, to, ...book };
  }

  // ------------------------------------------------------------ kỳ kế toán

  async periods() {
    const used = await this.prisma.$queryRaw<{ month: string; entries: number }[]>`SELECT to_char(posting_date, 'YYYY-MM') AS month, count(*)::int AS entries FROM gl_entries GROUP BY 1 ORDER BY 1`;
    const rows = await this.prisma.accountingPeriod.findMany();
    const months = [...new Set([...used.map((u) => u.month), ...rows.map((r) => r.month)])].sort();
    return months.map((m) => {
      const p = rows.find((r) => r.month === m);
      return { month: m, status: p?.status ?? PeriodStatus.OPEN, closedAt: p?.closedAt ?? null, closedBy: p?.closedBy ?? null, entries: used.find((u) => u.month === m)?.entries ?? 0 };
    });
  }

  /**
   * Khoá sổ tháng: mọi cơ sở đã chạy Night Audit qua hết tháng, các tháng trước đã khoá; kết chuyển doanh thu, chi phí sang 911
   * và lãi/lỗ sang 4212; sau đó CSDL chặn mọi bút toán có ngày trong tháng.
   */
  async closePeriod(month: string, u: AuthUser) {
    this.assertScope(u, null);
    const end = monthEnd(month);
    const start = `${month}-01`;
    const lagging = await this.prisma.property.findMany({ where: { businessDate: { lte: toDbDate(end) } }, select: { id: true, name: true, shortName: true, businessDate: true } });
    if (lagging.length) throw new ConflictException(`Chưa chạy Night Audit hết tháng: ${lagging.map((p) => `${p.shortName || p.name} (đang ở ngày ${fmtDate(fromDbDate(p.businessDate))})`).join(', ')}`);
    const earlier = (await this.periods()).filter((p) => p.month < month && p.status === PeriodStatus.OPEN && p.entries > 0);
    if (earlier.length) throw new ConflictException(`Khoá các tháng trước trước: ${earlier.map((p) => p.month).join(', ')}`);
    // Phase 61: không khoá sổ khi còn khoản ngân hàng treo chưa đối soát
    await assertNoBankSuspense(this.prisma, month);

    return this.prisma.serializable(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('gl:close'))`;
      const cur = await tx.accountingPeriod.findUnique({ where: { month } });
      if (cur?.status === PeriodStatus.CLOSED) throw new ConflictException('Kỳ đã khoá');
      // Phase 78: bảng kê phí thương hiệu / quản lý của tháng, lập cùng lúc khoá sổ (không ghi sổ cái)
      const brandFees = await generateBrandFeeStatementsTx(tx, month, u.username);
      // Số dư trong tháng của tài khoản doanh thu, chi phí (theo từng cơ sở để báo cáo bộ phận vẫn đúng)
      const bal = await tx.$queryRaw<{ code: string; property_id: string | null; net: bigint }[]>`
        SELECT l.account_code AS code, l.property_id, sum(l.debit - l.credit)::bigint AS net
          FROM gl_lines l JOIN ledger_accounts a ON a.code = l.account_code
         WHERE l.posting_date BETWEEN ${toDbDate(start)}::date AND ${toDbDate(end)}::date AND a.kind IN ('REVENUE', 'EXPENSE')
         GROUP BY 1, 2 HAVING sum(l.debit - l.credit) <> 0 ORDER BY 1, 2`;
      let entryId: string | null = null;
      if (bal.length) {
        const lines: { account: string; debit?: bigint; credit?: bigint; propertyId: string | null; description: string }[] = [];
        const result = new Map<string | null, bigint>(); // lãi (+) theo cơ sở: Có 911 - Nợ 911
        for (const b of bal) {
          // net > 0: số dư Nợ (chi phí) → Có TK đó, Nợ 911; net < 0: số dư Có (doanh thu) → Nợ TK đó, Có 911
          if (b.net > 0n) {
            lines.push({ account: b.code, credit: b.net, propertyId: b.property_id, description: `Kết chuyển ${b.code}` });
            lines.push({ account: '911', debit: b.net, propertyId: b.property_id, description: `Kết chuyển ${b.code}` });
          } else {
            lines.push({ account: b.code, debit: -b.net, propertyId: b.property_id, description: `Kết chuyển ${b.code}` });
            lines.push({ account: '911', credit: -b.net, propertyId: b.property_id, description: `Kết chuyển ${b.code}` });
          }
          result.set(b.property_id, (result.get(b.property_id) ?? 0n) - b.net);
        }
        for (const [pid, profit] of result) {
          if (profit > 0n) lines.push({ account: '911', debit: profit, propertyId: pid, description: 'Kết chuyển lãi' }, { account: '4212', credit: profit, propertyId: pid, description: 'Kết chuyển lãi' });
          if (profit < 0n) lines.push({ account: '4212', debit: -profit, propertyId: pid, description: 'Kết chuyển lỗ' }, { account: '911', credit: -profit, propertyId: pid, description: 'Kết chuyển lỗ' });
        }
        const n = await tx.glEntry.count({ where: { sourceRef: { startsWith: `KC:${month}:` } } });
        const e = await this.ledger.postTx(tx, { voucherType: 'KC', postingDate: end, description: `Kết chuyển xác định kết quả kinh doanh tháng ${month.slice(5)}/${month.slice(0, 4)}`, source: 'CLOSING', sourceRef: `KC:${month}:${n + 1}`, actor: u.username, lines });
        entryId = e.id;
      }
      await tx.accountingPeriod.upsert({ where: { month }, create: { month, status: PeriodStatus.CLOSED, closedAt: new Date(), closedBy: u.username, closingEntryId: entryId }, update: { status: PeriodStatus.CLOSED, closedAt: new Date(), closedBy: u.username, closingEntryId: entryId } });
      await this.audit.log(tx, { actor: u.username, action: 'gl.period.close', entity: 'accounting_period', entityId: month, after: { closingEntryId: entryId, brandFeeStatements: brandFees } });
      return { month, status: PeriodStatus.CLOSED, closingEntryId: entryId, brandFeeStatements: brandFees };
    });
  }

  /** Mở lại kỳ (chỉ quản trị): các tháng sau phải đang mở; đảo bút toán kết chuyển để điều chỉnh rồi khoá lại. */
  async reopenPeriod(month: string, reason: string, u: AuthUser) {
    return this.prisma.serializable(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('gl:close'))`;
      const p = await tx.accountingPeriod.findUnique({ where: { month } });
      if (p?.status !== PeriodStatus.CLOSED) throw new ConflictException('Kỳ đang mở');
      // Phase 136: tháng thuộc năm đã khoá sổ năm thì không mở lại
      await assertMonthNotInClosedYear(tx, month);
      const later = await tx.accountingPeriod.findFirst({ where: { month: { gt: month }, status: PeriodStatus.CLOSED } });
      if (later) throw new ConflictException(`Mở lại tháng ${later.month} trước`);
      await tx.accountingPeriod.update({ where: { month }, data: { status: PeriodStatus.OPEN, closedAt: null, closedBy: null, closingEntryId: null } });
      if (p.closingEntryId) await this.ledger.reverseTx(tx, p.closingEntryId, monthEnd(month), `mở lại kỳ: ${reason}`, u.username, 'CLOSING');
      await this.audit.log(tx, { actor: u.username, action: 'gl.period.reopen', entity: 'accounting_period', entityId: month, after: { reason }, sensitive: true });
      return { month, status: PeriodStatus.OPEN };
    });
  }

  /** Ghi sổ cho các Night Audit đã chạy trước khi có sổ cái (chạy một lần khi nâng cấp). */
  async backfillNightAudits(u: AuthUser) {
    const audits = await this.prisma.nightAudit.findMany({ where: { status: 'COMPLETED' }, include: { journal: { orderBy: { lineNo: 'asc' } } }, orderBy: { businessDate: 'asc' } });
    let posted = 0;
    for (const na of audits) {
      if (!na.journal.length) continue;
      const ref = `NA:${na.id}`;
      if (await this.prisma.glEntry.findUnique({ where: { sourceRef: ref } })) continue;
      await this.prisma.$transaction((tx) => postNightAuditTx(this.ledger, tx, { id: na.id, propertyId: na.propertyId, businessDate: fromDbDate(na.businessDate), actor: u.username }, na.journal));
      posted++;
    }
    return { posted };
  }
}

/** Bút toán tổng hợp Night Audit → sổ cái: mỗi cặp Nợ/Có thành hai dòng. */
export async function postNightAuditTx(
  ledger: LedgerService,
  tx: Prisma.TransactionClient,
  na: { id: string; propertyId: string; businessDate: string; actor?: string },
  pairs: { description: string; debitAccount: string; creditAccount: string; amount: bigint; usaliDept: string | null }[],
  payments: { method: string; amount: bigint; agentId: string | null }[] = [],
) {
  // City ledger: chuyển phải thu từ khách (131 chung) sang 131 chi tiết theo đối tác
  const cl = new Map<string, bigint>();
  for (const p of payments) if (p.method === 'CITY_LEDGER' && p.agentId) cl.set(p.agentId, (cl.get(p.agentId) ?? 0n) + p.amount);
  const clLines = [...cl].filter(([, a]) => a !== 0n).flatMap(([agentId, a]): PostLine[] => {
    const d = 'Chuyển công nợ khách sang đối tác';
    return a > 0n
      ? [{ account: '131', debit: a, description: d, partnerType: 'AGENT', partnerId: agentId }, { account: '131', credit: a, description: d }]
      : [{ account: '131', credit: -a, description: d, partnerType: 'AGENT', partnerId: agentId }, { account: '131', debit: -a, description: d }];
  });
  if (!pairs.length && !clLines.length) return null;
  return ledger.postTx(tx, {
    voucherType: 'NA',
    postingDate: na.businessDate,
    propertyId: na.propertyId,
    description: `Doanh thu, thu tiền ngày ${na.businessDate.split('-').reverse().join('/')} (${na.propertyId})`,
    source: 'NIGHT_AUDIT',
    sourceRef: `NA:${na.id}`,
    actor: na.actor ?? 'night-audit',
    lines: pairs.flatMap((p) => [
      { account: p.debitAccount, debit: p.amount, description: p.description, usaliDept: p.usaliDept },
      { account: p.creditAccount, credit: p.amount, description: p.description, usaliDept: p.usaliDept },
    ] as PostLine[]).concat(clLines),
  });
}

/** Số dòng sổ chi tiết và số chứng từ nhật ký tối đa trả cho màn hình. Bản xuất file luôn lấy đủ. */
export const BOOK_SCREEN_ROWS = 5000;
export const JOURNAL_SCREEN_ROWS = 2000;
const BOOK_BATCH = 2000;

/**
 * Đọc sổ chi tiết theo một điều kiện lọc dòng sổ cái.
 * Cộng phát sinh và số dư cuối kỳ LUÔN tính trên toàn bộ dòng của kỳ (CSDL cộng), không phụ thuộc số dòng trả về:
 * trước 26/12/2026 hàm lấy 5.000 dòng đầu rồi cộng trên đó, kỳ nhiều dòng hơn thì số dư cuối kỳ sai mà không ai được báo.
 * `all` = lấy đủ dòng (xuất file); không thì trả tối đa BOOK_SCREEN_ROWS dòng đầu, kèm `total` và `truncated`.
 */
export async function readBook(prisma: PrismaService, where: Prisma.GlLineWhereInput, account: string, from: string, to: string, normalSide: NormalSide, all = false) {
  const inPeriod: Prisma.GlLineWhereInput = { ...where, postingDate: { gte: toDbDate(from), lte: toDbDate(to) } };
  const [ob, sum] = await Promise.all([
    prisma.glLine.aggregate({ where: { ...where, postingDate: { lt: toDbDate(from) } }, _sum: { debit: true, credit: true } }),
    prisma.glLine.aggregate({ where: inPeriod, _sum: { debit: true, credit: true }, _count: { _all: true } }),
  ]);
  const page = (skip: number, take: number) =>
    prisma.glLine.findMany({
      where: inPeriod,
      include: { entry: { select: { id: true, voucherNo: true, docDate: true, description: true, lines: { select: { accountCode: true, debit: true, credit: true } } } } },
      orderBy: [{ postingDate: 'asc' }, { entry: { voucherNo: 'asc' } }, { lineNo: 'asc' }, { id: 'asc' }],
      skip,
      take,
    });
  let lines = await page(0, all ? BOOK_BATCH : BOOK_SCREEN_ROWS);
  if (all) for (let lot = lines; lot.length === BOOK_BATCH; ) lines = lines.concat((lot = await page(lines.length, BOOK_BATCH)));
  const sign = normalSide === NormalSide.DEBIT ? 1n : -1n;
  const opening = ((ob._sum.debit ?? 0n) - (ob._sum.credit ?? 0n)) * sign;
  const debit = sum._sum.debit ?? 0n;
  const credit = sum._sum.credit ?? 0n;
  let bal = opening;
  const rows = lines.map((l) => {
    bal += (l.debit - l.credit) * sign;
    const mine = l.debit > 0n ? 'debit' : 'credit';
    const contra = [...new Set(l.entry.lines.filter((x) => !x.accountCode.startsWith(account) && x[mine === 'debit' ? 'credit' : 'debit'] > 0n).map((x) => x.accountCode))];
    return { date: fromDbDate(l.postingDate), voucherNo: l.entry.voucherNo, entryId: l.entry.id, docDate: fromDbDate(l.entry.docDate), description: l.description ?? l.entry.description, account: l.accountCode, contra, debit: l.debit, credit: l.credit, balance: bal };
  });
  const total = sum._count._all;
  return { opening, rows, total, truncated: rows.length < total, totals: { debit, credit }, closing: opening + (debit - credit) * sign };
}
