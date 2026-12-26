import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AgentKind, ArInvoiceStatus, FolioStatus, PaymentMethod, Prisma, ReservationStatus, Role } from '@lc/db';
import { applyFx, creditLimitChangeCheck, currencyDp, foreignOf, fromDbDate, fromScaled, isArFxCurrency, toDbDate, toScaled, unrealizedFx, vndAt, type IsoDate } from '@lc/shared';
import { AuthUser, can, hasPerm } from '../auth/auth.types';
import { LedgerService } from '../accounting/ledger.service';
import { AuditService } from '../common/audit.service';
import { assertMakerChecker } from '../common/maker-checker';
import { FolioService } from '../folio/folio.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { agentOutstandingTx } from './ar-invoice';
import { decStr, fxRateOnTx, requireFxRateTx, sumForeign } from './ar-fx';
import { cancelledReceiptsTx, unlinkedReceiptsTx } from './ar-receipt';
import type { AccountUpdateDto, AdoptReceiptDto, AllocationLine, CancelReceiptDto, CompanyDto, FxConvertDto, InvoiceQuery, ReceiptDto, TransferDto } from './dto';
import { econtractGuardOn, signedCreditMax } from '../common/econtract-guard';

export const AR_ROLES: Role[] = [Role.ACCOUNTANT, Role.MANAGER];
const CASH = { CASH: '1111', BANK: '1121' } as const;
/** Phase 141: tiền ngoại tệ (tài khoản chi tiết tự mở theo TT 99/2025) */
const CASH_FX = { CASH: '1112', BANK: '1122' } as const;
const FX_GAIN = '515';
const FX_LOSS = '635';
const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
/** số VND phiếu thu đã dùng: dòng cấn trừ ngoại tệ dùng receiptAmount (theo tỷ giá lúc thu) */
const usedVnd = (a: { amount: bigint; receiptAmount?: bigint | null }) => a.receiptAmount ?? a.amount;

/**
 * Công nợ phải thu theo hoá đơn (Smile BO - AR): hoá đơn công nợ sinh khi chuyển công nợ từ folio,
 * phiếu thu đối tác, cấn trừ / huỷ cấn trừ từng hoá đơn, sao kê, chuyển công nợ hàng loạt, hạn mức.
 */
@Injectable()
export class ArService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly folio: FolioService,
    private readonly audit: AuditService,
  ) {}

  private assertBooks(u: AuthUser, propertyId?: string | null) {
    const ok = propertyId ? can(u, AR_ROLES, propertyId) : u.roles.some((r) => r.propertyId === null && (r.role === Role.ADMIN || AR_ROLES.includes(r.role)));
    if (!ok) throw new ForbiddenException(propertyId ? `Bạn không có quyền công nợ tại ${propertyId}` : 'Phiếu thu toàn công ty chỉ dành cho kế toán, quản lý toàn chuỗi');
  }

  // ------------------------------------------------------------ đối tác, công ty

  /** Danh sách đối tác / công ty có công nợ: dư nợ, quá hạn, tiền thu chưa cấn trừ, hạn mức. */
  async accounts(asOf?: string) {
    const today = (asOf ?? new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)) as IsoDate;
    const agents = await this.prisma.salesAgent.findMany({ orderBy: { name: 'asc' } });
    const inv = await this.prisma.arInvoice.findMany({ where: { status: { not: ArInvoiceStatus.VOID } }, include: { allocations: { where: { unappliedAt: null }, select: { amount: true } } } });
    // phiếu thu đã huỷ (chứng từ đã đảo) không còn là tiền thu chưa cấn trừ
    const dead = await cancelledReceiptsTx(this.prisma as unknown as Tx);
    const rec = (await this.prisma.arReceipt.findMany({ include: { allocations: { where: { unappliedAt: null }, select: { amount: true, receiptAmount: true } } } })).filter((r) => !dead.has(r.id));
    const sum = (xs: { amount: bigint }[]) => xs.reduce((a, x) => a + x.amount, 0n);
    return agents.map((a) => {
      const mine = inv.filter((i) => i.agentId === a.id).map((i) => ({ ...i, open: i.amount - sum(i.allocations) }));
      const open = mine.filter((i) => i.open > 0n);
      const unapplied = rec.filter((r) => r.agentId === a.id).reduce((s, r) => s + r.amount - r.allocations.reduce((t, x) => t + usedVnd(x), 0n), 0n);
      const outstanding = open.reduce((s, i) => s + i.open, 0n);
      return {
        id: a.id, code: a.code, name: a.name, kind: a.kind, taxCode: a.taxCode, email: a.email, billingEmail: a.billingEmail, phone: a.phone, address: a.address, isActive: a.isActive,
        paymentTermDays: a.paymentTermDays, creditLimit: a.creditLimit, billingCurrency: a.billingCurrency,
        outstanding, overdue: open.filter((i) => fromDbDate(i.dueDate) < today).reduce((s, i) => s + i.open, 0n), openInvoices: open.length, unapplied,
        available: a.creditLimit === null ? null : a.creditLimit - outstanding,
      };
    });
  }

  /** Hồ sơ công ty (khách doanh nghiệp không phải đại lý): tài khoản công nợ có hạn mức. */
  async createCompany(dto: CompanyDto, u: AuthUser) {
    if (await this.prisma.salesAgent.findUnique({ where: { code: dto.code } })) throw new ConflictException(`Mã ${dto.code} đã có`);
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.salesAgent.create({
        data: {
          code: dto.code, name: dto.name.trim(), kind: AgentKind.CORPORATE, taxCode: dto.taxCode, address: dto.address, email: dto.email, billingEmail: dto.billingEmail, phone: dto.phone, contactName: dto.contactName,
          paymentTermDays: dto.paymentTermDays ?? 30, creditLimit: dto.creditLimit ? BigInt(dto.creditLimit) : null,
        },
      });
      await this.audit.log(tx, { actor: u.username, action: 'ar.company_create', entity: 'sales_agent', entityId: a.id, after: a });
      return a;
    });
  }

  async updateAccount(agentId: string, dto: AccountUpdateDto, u: AuthUser) {
    const before = await this.prisma.salesAgent.findUnique({ where: { id: agentId } });
    if (!before) throw new NotFoundException('Không có đối tác');
    // Phase 155: tăng hạn mức / bỏ hạn mức cần hợp đồng tín dụng điện tử đã ký đủ, còn hiệu lực
    if (dto.creditLimit !== undefined && econtractGuardOn()) {
      const next = dto.creditLimit === null || dto.creditLimit === '' ? null : BigInt(dto.creditLimit);
      const signed = await signedCreditMax(this.prisma, agentId);
      const r = creditLimitChangeCheck(before.creditLimit, next, signed);
      const f = (n: bigint) => n.toLocaleString('vi-VN');
      if (r === 'UNLIMITED_BLOCKED') throw new ConflictException({ statusCode: 409, code: 'ECONTRACT_UNLIMITED_CREDIT', message: 'Bỏ hạn mức là cho nợ không giới hạn: không làm được khi bật kiểm soát hợp đồng điện tử. Ghi hạn mức cụ thể theo hợp đồng tín dụng đã ký' });
      if (r === 'NEEDS_SIGNED') throw new ConflictException({ statusCode: 409, code: 'ECONTRACT_CREDIT_UNSIGNED', message: `Tăng hạn mức của ${before.name} cần hợp đồng tín dụng điện tử đã ký đủ và đang hiệu lực. Ký đủ thì hạn mức tự áp theo hợp đồng` });
      if (r === 'ABOVE_SIGNED') throw new ConflictException({ statusCode: 409, code: 'ECONTRACT_CREDIT_ABOVE', message: `Hạn mức mới vượt hạn mức trong hợp đồng tín dụng đã ký (${f(signed ?? 0n)} ₫): lập phụ lục / hợp đồng mới và ký số trước` });
    }
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.salesAgent.update({
        where: { id: agentId },
        data: {
          creditLimit: dto.creditLimit === undefined ? undefined : dto.creditLimit === null || dto.creditLimit === '' ? null : BigInt(dto.creditLimit),
          paymentTermDays: dto.paymentTermDays, billingEmail: dto.billingEmail, billingCurrency: dto.billingCurrency,
        },
      });
      await this.audit.log(tx, { actor: u.username, action: 'ar.account_update', entity: 'sales_agent', entityId: agentId, before: { creditLimit: before.creditLimit, paymentTermDays: before.paymentTermDays, billingCurrency: before.billingCurrency }, after: { creditLimit: a.creditLimit, paymentTermDays: a.paymentTermDays, billingCurrency: a.billingCurrency } });
      return a;
    });
  }

  // ------------------------------------------------------------ hoá đơn công nợ

  async invoices(q: InvoiceQuery) {
    const rows = await this.prisma.arInvoice.findMany({
      where: {
        agentId: q.agentId, propertyId: q.propertyId,
        status: q.status === 'OPEN' ? { in: [ArInvoiceStatus.OPEN] } : q.status ? (q.status as ArInvoiceStatus) : undefined,
        issueDate: q.from || q.to ? { gte: q.from ? toDbDate(q.from) : undefined, lte: q.to ? toDbDate(q.to) : undefined } : undefined,
      },
      include: { agent: { select: { code: true, name: true } }, allocations: { where: { unappliedAt: null }, include: { receipt: { select: { receiptNo: true, date: true } } } } },
      orderBy: [{ issueDate: 'asc' }, { invoiceNo: 'asc' }],
      take: 2000,
    });
    return rows.map((i) => {
      const paid = i.allocations.reduce((a, x) => a + x.amount, 0n);
      const foreignOpen = i.currency === 'VND' || i.foreignAmount === null ? null : i.status === ArInvoiceStatus.VOID ? '0' : decStr(new Prisma.Decimal(i.foreignAmount).minus(sumForeign(i.allocations)), currencyDp(i.currency));
      return { ...i, paid, open: i.status === ArInvoiceStatus.VOID ? 0n : i.amount - paid, foreignOpen };
    });
  }

  /**
   * Phiếu thu kèm các dòng cấn trừ. `cancelled`: phiếu đã huỷ (chứng từ sổ cái đã đảo), không còn tiền để cấn.
   * `needsUnapply`: chứng từ đã bị đảo ở màn Kế toán từ trước nhưng phiếu vẫn còn cấn hoá đơn, kế toán cần bấm hoàn tất huỷ.
   */
  async receipts(agentId?: string) {
    const [rows, dead] = await Promise.all([
      this.prisma.arReceipt.findMany({
        where: { agentId },
        include: { agent: { select: { code: true, name: true } }, allocations: { include: { invoice: { select: { invoiceNo: true } } }, orderBy: { createdAt: 'asc' } } },
        orderBy: [{ date: 'desc' }, { receiptNo: 'desc' }],
        take: 1000,
      }),
      cancelledReceiptsTx(this.prisma as unknown as Tx, { agentId }),
    ]);
    return rows.map((r) => {
      const live = r.allocations.filter((a) => !a.unappliedAt);
      const applied = live.reduce((s, a) => s + usedVnd(a), 0n);
      const c = dead.get(r.id);
      const foreignUnapplied = r.currency === 'VND' || r.foreignAmount === null ? null : c ? '0' : decStr(new Prisma.Decimal(r.foreignAmount).minus(sumForeign(live)), currencyDp(r.currency));
      return { ...r, applied, unapplied: c ? 0n : r.amount - applied, foreignUnapplied, cancelled: c ? { voucherNo: c.voucherNo, date: c.date, by: c.by } : null, needsUnapply: !!c && live.length > 0 };
    });
  }

  // ------------------------------------------------------------ phiếu thu, cấn trừ

  /**
   * Thu tiền đối tác: Nợ 111/112, Có 131 (đối tác); cấn trừ ngay theo danh sách hoặc tự cấn hoá đơn cũ nhất trước.
   * Phase 141: thu ngoại tệ: số VND = số ngoại tệ × tỷ giá lúc thu (bỏ trống = tỷ giá kế toán nhập cho ngày thu), Nợ 1112 / 1122.
   */
  async createReceipt(dto: ReceiptDto, u: AuthUser) {
    this.assertBooks(u, dto.propertyId);
    const agent = await this.prisma.salesAgent.findUnique({ where: { id: dto.agentId } });
    if (!agent) throw new BadRequestException('Không có đối tác');
    const currency = dto.currency && dto.currency !== 'VND' ? dto.currency : 'VND';
    const id = await this.prisma.$transaction(async (tx) => {
      let amount: bigint;
      let fx: { foreignAmount: string; settledFxRate: string } | null = null;
      if (currency !== 'VND') {
        if (!isArFxCurrency(currency)) throw new BadRequestException('Đồng tiền không hỗ trợ');
        const foreign = dto.foreignAmount ?? '';
        if (toScaled(foreign, currencyDp(currency)) === null || toScaled(foreign, currencyDp(currency))! <= 0n) throw new BadRequestException(currencyDp(currency) === 0 ? `Số ${currency} là số nguyên dương` : 'Số ngoại tệ phải lớn hơn 0, tối đa 2 số lẻ');
        const rate = dto.settledFxRate ?? (await requireFxRateTx(tx, currency, dto.date as IsoDate));
        amount = vndAt(foreign, rate, currency);
        if (amount <= 0n) throw new BadRequestException('Số tiền quy đổi phải lớn hơn 0');
        fx = { foreignAmount: foreign, settledFxRate: rate };
      } else {
        if (!dto.amount) throw new BadRequestException('Nhập số tiền VND');
        amount = BigInt(dto.amount);
      }
      const description = dto.description?.trim() || `Thu tiền công nợ ${agent.name}${fx ? ` ${fx.foreignAmount} ${currency} × ${fx.settledFxRate}` : ''}`;
      const e = await this.ledger.postTx(tx, {
        voucherType: dto.method === 'CASH' ? 'PT' : 'BC',
        postingDate: dto.date as IsoDate,
        propertyId: dto.propertyId ?? null,
        description,
        counterparty: agent.name,
        source: 'AR_RECEIPT',
        actor: u.username,
        lines: [
          { account: (fx ? CASH_FX : CASH)[dto.method], debit: amount, description },
          { account: '131', credit: amount, description, partnerType: 'AGENT', partnerId: agent.id },
        ],
      });
      const r = await tx.arReceipt.create({
        data: {
          receiptNo: e.voucherNo, agentId: agent.id, propertyId: dto.propertyId ?? null, date: toDbDate(dto.date), method: dto.method, amount, glEntryId: e.id, description, createdBy: u.username,
          currency, foreignAmount: fx ? new Prisma.Decimal(fx.foreignAmount) : null, settledFxRate: fx ? new Prisma.Decimal(fx.settledFxRate) : null,
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'ar.receipt', entity: 'ar_receipt', entityId: r.id, after: { receiptNo: r.receiptNo, agent: agent.name, amount, currency, ...(fx ?? {}) } });
      const lines = dto.allocations?.length ? dto.allocations : dto.autoApply ? await this.oldestFirst(tx, agent.id, amount, fx ? { currency, foreign: fx.foreignAmount } : null) : [];
      if (lines.length) await this.applyTx(tx, r.id, lines, u);
      return r.id;
    });
    return (await this.receipts(dto.agentId)).find((r) => r.id === id)!;
  }

  /** Tự cấn hoá đơn cũ nhất trước; phiếu thu ngoại tệ chỉ cấn hoá đơn cùng đồng tiền, tính theo số ngoại tệ */
  private async oldestFirst(tx: Tx, agentId: string, amount: bigint, fx: { currency: string; foreign: string } | null) {
    const inv = await tx.arInvoice.findMany({ where: { agentId, status: ArInvoiceStatus.OPEN, currency: fx?.currency ?? 'VND' }, include: { allocations: { where: { unappliedAt: null } } }, orderBy: [{ dueDate: 'asc' }, { invoiceNo: 'asc' }] });
    const out: AllocationLine[] = [];
    if (fx) {
      const dp = currencyDp(fx.currency);
      let left = toScaled(fx.foreign, dp)!;
      for (const i of inv) {
        if (left <= 0n || i.foreignAmount === null) continue;
        const open = toScaled(decStr(new Prisma.Decimal(i.foreignAmount).minus(sumForeign(i.allocations)), dp), dp) ?? 0n;
        if (open <= 0n) continue;
        const take = open < left ? open : left;
        out.push({ invoiceId: i.id, foreignAmount: fromScaled(take, dp) });
        left -= take;
      }
      return out;
    }
    let left = amount;
    for (const i of inv) {
      if (left <= 0n) break;
      const open = i.amount - i.allocations.reduce((a, x) => a + x.amount, 0n);
      if (open <= 0n) continue;
      const take = open < left ? open : left;
      out.push({ invoiceId: i.id, amount: take.toString() });
      left -= take;
    }
    return out;
  }

  async apply(receiptId: string, lines: AllocationLine[], u: AuthUser) {
    const r = await this.prisma.arReceipt.findUnique({ where: { id: receiptId } });
    if (!r) throw new NotFoundException('Không có phiếu thu');
    this.assertBooks(u, r.propertyId);
    await this.prisma.$transaction((tx) => this.applyTx(tx, receiptId, lines, u));
    return (await this.receipts(r.agentId)).find((x) => x.id === receiptId)!;
  }

  /**
   * Cấn trừ: khoá phiếu thu và các hoá đơn (FOR UPDATE), không vượt số còn lại của cả hai phía.
   * Phase 141: phiếu thu và hoá đơn phải cùng đồng tiền. Ngoại tệ: hoá đơn giảm theo tỷ giá ghi sổ, phiếu thu dùng theo
   * tỷ giá lúc thu; phần chênh ghi ngay Nợ 131 / Có 515 (lãi) hoặc Nợ 635 / Có 131 (lỗ), lần cuối khép hoá đơn về đúng 0.
   */
  private async applyTx(tx: Tx, receiptId: string, lines: AllocationLine[], u: AuthUser) {
    const ids = [...new Set(lines.map((l) => l.invoiceId))].sort();
    if (ids.length !== lines.length) throw new BadRequestException('Mỗi hoá đơn chỉ cấn trừ một dòng');
    await tx.$queryRaw`SELECT id FROM ar_receipts WHERE id = ${receiptId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM ar_invoices WHERE id IN (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))}) ORDER BY id FOR UPDATE`;
    const r = await tx.arReceipt.findUniqueOrThrow({ where: { id: receiptId }, include: { allocations: { where: { unappliedAt: null } }, agent: { select: { name: true } } } });
    // đọc sau khi đã khoá phiếu: huỷ phiếu cũng khoá dòng này nên hai việc không chen nhau
    const dead = await tx.glEntry.findUnique({ where: { reversalOfId: r.glEntryId }, select: { voucherNo: true } });
    if (dead) throw new ConflictException(`Phiếu thu ${r.receiptNo} đã huỷ (chứng từ đảo ${dead.voucherNo}): không cấn trừ được`);
    const rFx = r.currency !== 'VND';
    const dp = currencyDp(r.currency);
    let free = r.amount - r.allocations.reduce((a, x) => a + usedVnd(x), 0n);
    let freeF = rFx ? toScaled(decStr(new Prisma.Decimal(r.foreignAmount!).minus(sumForeign(r.allocations)), dp), dp)! : 0n;
    for (const l of lines) {
      const inv = await tx.arInvoice.findUnique({ where: { id: l.invoiceId }, include: { allocations: { where: { unappliedAt: null } } } });
      if (!inv || inv.agentId !== r.agentId) throw new BadRequestException('Hoá đơn không thuộc đối tác của phiếu thu');
      if (inv.status === ArInvoiceStatus.VOID) throw new ConflictException(`Hoá đơn ${inv.invoiceNo} đã huỷ`);
      if (inv.currency !== r.currency) throw new ConflictException({ code: 'FX_CURRENCY_MISMATCH', message: `Hoá đơn ${inv.invoiceNo} lập bằng ${inv.currency}, phiếu thu ${r.receiptNo} bằng ${r.currency}: chỉ cấn trừ cùng đồng tiền` });
      const open = inv.amount - inv.allocations.reduce((a, x) => a + x.amount, 0n);
      if (!rFx) {
        if (!l.amount) throw new BadRequestException('Nhập số tiền VND cấn trừ');
        const amt = BigInt(l.amount);
        if (amt <= 0n) throw new BadRequestException('Số tiền cấn trừ phải lớn hơn 0');
        if (amt > open) throw new ConflictException(`Hoá đơn ${inv.invoiceNo} chỉ còn ${open.toLocaleString('vi-VN')} VND`);
        if (amt > free) throw new ConflictException(`Phiếu thu ${r.receiptNo} chỉ còn ${free.toLocaleString('vi-VN')} VND chưa cấn trừ`);
        await tx.arAllocation.create({ data: { receiptId, invoiceId: inv.id, amount: amt, createdBy: u.username } });
        free -= amt;
        if (amt === open) await tx.arInvoice.update({ where: { id: inv.id }, data: { status: ArInvoiceStatus.PAID } });
        continue;
      }
      if (!l.foreignAmount) throw new BadRequestException(`Phiếu thu ${r.currency}: nhập số ${r.currency} cấn trừ`);
      const invOpenF = decStr(new Prisma.Decimal(inv.foreignAmount!).minus(sumForeign(inv.allocations)), dp);
      const res = applyFx({
        currency: r.currency, foreign: l.foreignAmount,
        invoiceOpenForeign: invOpenF, invoiceOpenVnd: open, invoiceRate: decStr(inv.invoicedFxRate!, 4),
        receiptFreeForeign: fromScaled(freeF, dp), receiptFreeVnd: free, settleRate: decStr(r.settledFxRate!, 4),
      });
      if ('error' in res) {
        if (res.error === 'OVER_INVOICE') throw new ConflictException(`Hoá đơn ${inv.invoiceNo} chỉ còn ${invOpenF} ${r.currency}`);
        if (res.error === 'OVER_RECEIPT') throw new ConflictException(`Phiếu thu ${r.receiptNo} chỉ còn ${fromScaled(freeF, dp)} ${r.currency} chưa cấn trừ`);
        throw new BadRequestException(dp === 0 ? `Số ${r.currency} là số nguyên dương` : 'Số ngoại tệ phải lớn hơn 0, tối đa 2 số lẻ');
      }
      const a = await tx.arAllocation.create({ data: { receiptId, invoiceId: inv.id, amount: res.carryingVnd, receiptAmount: res.settledVnd, foreignAmount: new Prisma.Decimal(l.foreignAmount), fxDiff: res.diff, createdBy: u.username } });
      if (res.diff !== 0n) {
        const e = await this.postFxTx(tx, { id: a.id, diff: res.diff, receiptDate: fromDbDate(r.date), propertyId: inv.propertyId, agentId: r.agentId, agentName: r.agent.name, what: `${l.foreignAmount} ${r.currency} hoá đơn ${inv.invoiceNo} (${decStr(inv.invoicedFxRate!, 4)}) thu ${r.receiptNo} (${decStr(r.settledFxRate!, 4)})`, actor: u.username, reverse: false });
        await tx.arAllocation.update({ where: { id: a.id }, data: { fxGlEntryId: e.id } });
      }
      free -= res.settledVnd;
      freeF -= toScaled(l.foreignAmount, dp)!;
      if (res.closesInvoice) await tx.arInvoice.update({ where: { id: inv.id }, data: { status: ArInvoiceStatus.PAID } });
    }
    await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId ?? undefined, action: 'ar.apply', entity: 'ar_receipt', entityId: receiptId, after: { lines } });
  }

  /**
   * Bút toán chênh lệch tỷ giá đã thực hiện của một dòng cấn trừ (và bút toán ngược khi huỷ cấn trừ).
   * Ngày ghi: ngày thu tiền; kỳ đó đã khoá thì ghi ngày hôm nay.
   */
  private async postFxTx(tx: Tx, a: { id: string; diff: bigint; receiptDate: IsoDate; propertyId: string; agentId: string; agentName: string; what: string; actor: string; reverse: boolean }) {
    const period = await tx.accountingPeriod.findUnique({ where: { month: a.receiptDate.slice(0, 7) } });
    const postingDate = period?.status === 'CLOSED' ? vnToday() : a.receiptDate;
    const gain = a.diff > 0n !== a.reverse;
    const abs = a.diff < 0n ? -a.diff : a.diff;
    const description = `${a.reverse ? 'Huỷ cấn trừ: đảo ' : ''}${a.diff > 0n ? 'lãi' : 'lỗ'} chênh lệch tỷ giá đã thực hiện ${a.what}`;
    const ar = { account: '131', description, partnerType: 'AGENT', partnerId: a.agentId };
    return this.ledger.postTx(tx, {
      voucherType: 'TH',
      postingDate,
      propertyId: a.propertyId,
      description,
      counterparty: a.agentName,
      source: 'AR_FX',
      sourceRef: `${a.reverse ? 'FXRV' : 'FXR'}:${a.id}`,
      actor: a.actor,
      lines: a.diff > 0n
        ? gain ? [{ ...ar, debit: abs }, { account: FX_GAIN, credit: abs, description }] : [{ account: FX_GAIN, debit: abs, description }, { ...ar, credit: abs }]
        : !gain ? [{ account: FX_LOSS, debit: abs, description }, { ...ar, credit: abs }] : [{ ...ar, debit: abs }, { account: FX_LOSS, credit: abs, description }],
    });
  }

  /** Huỷ cấn trừ: giữ dòng cũ (đánh dấu), hoá đơn mở lại; dòng ngoại tệ có chênh lệch tỷ giá thì ghi bút toán ngược. */
  async unapply(allocationId: string, u: AuthUser) {
    const a = await this.prisma.arAllocation.findUnique({ where: { id: allocationId }, select: { unappliedAt: true, receipt: { select: { propertyId: true } } } });
    if (!a) throw new NotFoundException('Không có dòng cấn trừ');
    this.assertBooks(u, a.receipt.propertyId);
    if (a.unappliedAt) throw new ConflictException('Dòng cấn trừ đã huỷ');
    await this.prisma.$transaction((tx) => this.unapplyTx(tx, allocationId, u));
    return { ok: true };
  }

  /**
   * Gỡ một dòng cấn trừ trong giao dịch của nơi gọi (huỷ cấn trừ, huỷ phiếu thu). Khoá hoá đơn trước khi đọc trạng thái.
   * `fxDate`: ngày ghi bút toán ngược chênh lệch tỷ giá; huỷ phiếu thu truyền ngày hạch toán chứng từ đảo để hai bút toán cùng ngày.
   */
  private async unapplyTx(tx: Tx, allocationId: string, u: AuthUser, fxDate?: IsoDate) {
    const head = await tx.arAllocation.findUniqueOrThrow({ where: { id: allocationId }, select: { invoiceId: true } });
    await tx.$queryRaw`SELECT id FROM ar_invoices WHERE id = ${head.invoiceId}::uuid FOR UPDATE`;
    const n = await tx.arAllocation.updateMany({ where: { id: allocationId, unappliedAt: null }, data: { unappliedAt: new Date(), unappliedBy: u.username } });
    if (!n.count) throw new ConflictException('Dòng cấn trừ đã huỷ');
    const a = await tx.arAllocation.findUniqueOrThrow({ where: { id: allocationId }, include: { receipt: { include: { agent: { select: { name: true } } } }, invoice: true } });
    if (a.fxDiff !== 0n) {
      const e = await this.postFxTx(tx, { id: a.id, diff: a.fxDiff, receiptDate: fxDate ?? vnToday(), propertyId: a.invoice.propertyId, agentId: a.receipt.agentId, agentName: a.receipt.agent.name, what: `${a.foreignAmount ? decStr(a.foreignAmount, 2) : ''} ${a.invoice.currency} hoá đơn ${a.invoice.invoiceNo}`, actor: u.username, reverse: true });
      await tx.arAllocation.update({ where: { id: a.id }, data: { fxReversalGlEntryId: e.id } });
    }
    if (a.invoice.status === ArInvoiceStatus.PAID) await tx.arInvoice.update({ where: { id: a.invoiceId }, data: { status: ArInvoiceStatus.OPEN } });
    await this.audit.log(tx, { actor: u.username, propertyId: a.receipt.propertyId ?? undefined, action: 'ar.unapply', entity: 'ar_allocation', entityId: allocationId, before: { invoice: a.invoice.invoiceNo, receipt: a.receipt.receiptNo, amount: a.amount, foreignAmount: a.foreignAmount, fxDiff: a.fxDiff } });
  }

  // ------------------------------------------------------------ huỷ phiếu thu, khoản thu ghi ở Kế toán theo cách cũ

  /**
   * Huỷ phiếu thu: gỡ mọi dòng cấn trừ còn hiệu lực (hoá đơn mở lại, nhắc nợ và hạn mức tính lại), rồi lập bút toán đảo
   * chứng từ của phiếu. Đây là đường duy nhất để đảo chứng từ phiếu thu (màn Kế toán từ chối), nên giữ nguyên hai chốt
   * của việc đảo chứng từ sổ cái: cần quyền Đảo chứng từ (GL.REVERSE) ngoài quyền Thu công nợ, và người lập phiếu không tự huỷ.
   * Chứng từ đã bị đảo ở màn Kế toán từ trước (dữ liệu cũ) thì chỉ gỡ cấn trừ, không đảo lần hai: quyền Thu công nợ là đủ.
   */
  async cancelReceipt(receiptId: string, dto: CancelReceiptDto, u: AuthUser) {
    const r = await this.prisma.arReceipt.findUnique({ where: { id: receiptId } });
    if (!r) throw new NotFoundException('Không có phiếu thu');
    this.assertBooks(u, r.propertyId);
    const entry = await this.prisma.glEntry.findUnique({ where: { id: r.glEntryId }, select: { createdBy: true, reversedBy: { select: { id: true } } } });
    if (!entry) throw new ConflictException(`Phiếu thu ${r.receiptNo} không còn chứng từ sổ cái: báo quản trị hệ thống`);
    const reason = dto.reason.trim();
    if (reason.length < 5) throw new BadRequestException('Lý do huỷ phiếu thu cần ít nhất 5 ký tự');
    if (!entry.reversedBy) {
      // Huỷ phiếu thu ghi bút toán đảo trên sổ cái: giữ đúng hai chốt của việc đảo chứng từ ở màn Kế toán
      // (quyền Đảo chứng từ, và người lập không tự đảo), để không ai có thêm quyền đảo sổ so với trước.
      if (!hasPerm(u, 'GL.REVERSE', r.propertyId)) throw new ForbiddenException(`Huỷ phiếu thu ${r.receiptNo} sẽ ghi bút toán đảo trên sổ cái nên cần thêm quyền Đảo chứng từ: nhờ kế toán tổng hợp hoặc kế toán trưởng huỷ.`);
      if (dto.postingDate < fromDbDate(r.date)) throw new BadRequestException('Ngày huỷ không trước ngày thu của phiếu');
      assertMakerChecker([entry.createdBy], u.username, 'GL_ENTRY_REVERSE', `phiếu thu ${r.receiptNo} do tài khoản này lập, cần một người khác có quyền Thu công nợ và Đảo chứng từ huỷ.`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM ar_receipts WHERE id = ${receiptId}::uuid FOR UPDATE`;
      const live = await tx.arAllocation.findMany({ where: { receiptId, unappliedAt: null }, select: { id: true, amount: true, invoice: { select: { invoiceNo: true } } }, orderBy: { invoiceId: 'asc' } });
      const done = await tx.glEntry.findUnique({ where: { reversalOfId: r.glEntryId }, select: { voucherNo: true } });
      if (done && !live.length) throw new ConflictException(`Phiếu thu ${r.receiptNo} đã huỷ (chứng từ đảo ${done.voucherNo})`);
      for (const a of live) await this.unapplyTx(tx, a.id, u, done ? undefined : (dto.postingDate as IsoDate));
      const rev = done ?? (await this.ledger.reverseTx(tx, r.glEntryId, dto.postingDate as IsoDate, `huỷ phiếu thu ${r.receiptNo}: ${reason}`, u.username));
      await this.audit.log(tx, {
        actor: u.username, propertyId: r.propertyId ?? undefined, action: 'ar.receipt_cancel', entity: 'ar_receipt', entityId: r.id, sensitive: true,
        before: { receiptNo: r.receiptNo, amount: r.amount, allocations: live.map((a) => ({ invoice: a.invoice.invoiceNo, amount: a.amount })) },
        after: { reversal: rev.voucherNo, reason, postingDate: done ? null : dto.postingDate, alreadyReversedInLedger: !!done, maker: entry.createdBy, checker: u.username },
      });
    });
    return (await this.receipts(r.agentId)).find((x) => x.id === receiptId)!;
  }

  /** Khoản thu đối tác ghi ở màn Kế toán theo cách cũ, chưa có phiếu thu công nợ (xem unlinkedReceiptsTx). */
  async unlinkedReceipts() {
    const rows = await unlinkedReceiptsTx(this.prisma as unknown as Tx);
    if (!rows.length) return [];
    const agents = await this.prisma.salesAgent.findMany({ where: { id: { in: [...new Set(rows.map((x) => x.agentId))] } }, select: { id: true, code: true, name: true } });
    const by = new Map(agents.map((a) => [a.id, a]));
    return rows.filter((x) => by.has(x.agentId)).map((x) => ({ ...x, agent: by.get(x.agentId)! }));
  }

  /**
   * Nhận một khoản thu cũ thành phiếu thu công nợ: tạo phiếu thu gắn với đúng chứng từ đã ghi (cùng số, ngày, số tiền),
   * không ghi thêm bút toán nào nên sổ cái giữ nguyên. Kế toán bấm từng khoản; phần mềm không tự nhận.
   */
  async adoptReceipt(dto: AdoptReceiptDto, u: AuthUser) {
    const [row] = await unlinkedReceiptsTx(this.prisma as unknown as Tx, dto.glEntryId);
    if (!row) throw new ConflictException('Chứng từ này không phải khoản thu đối tác chưa gắn phiếu thu: đã nhận, đã đảo, hoặc không phải khoản thu công nợ ghi ở màn Kế toán');
    this.assertBooks(u, row.propertyId);
    const agent = await this.prisma.salesAgent.findUnique({ where: { id: row.agentId }, select: { name: true } });
    if (!agent) throw new BadRequestException('Không có đối tác của chứng từ này');
    const id = await this.prisma
      .$transaction(async (tx) => {
        // khoá chứng từ gốc rồi kiểm lại: việc đảo chứng từ này ở màn Kế toán (thêm dòng trỏ về nó) phải chờ, không chen vào giữa
        await tx.$queryRaw`SELECT id FROM gl_entries WHERE id = ${row.glEntryId}::uuid FOR UPDATE`;
        if (!(await unlinkedReceiptsTx(tx, row.glEntryId)).length) throw new ConflictException(`Chứng từ ${row.voucherNo} vừa được nhận thành phiếu thu hoặc vừa bị đảo`);
        const r = await tx.arReceipt.create({
          data: { receiptNo: row.voucherNo, agentId: row.agentId, propertyId: row.propertyId, date: toDbDate(row.date), method: row.method, amount: row.amount, glEntryId: row.glEntryId, description: row.description, createdBy: row.createdBy, currency: 'VND' },
        });
        await this.audit.log(tx, { actor: u.username, propertyId: row.propertyId ?? undefined, action: 'ar.receipt_adopt', entity: 'ar_receipt', entityId: r.id, sensitive: true, after: { receiptNo: r.receiptNo, agent: agent.name, amount: row.amount, glEntryId: row.glEntryId, recordedBy: row.createdBy, autoApply: !!dto.autoApply } });
        const lines = dto.autoApply ? await this.oldestFirst(tx, row.agentId, row.amount, null) : [];
        if (lines.length) await this.applyTx(tx, r.id, lines, u);
        return r.id;
      })
      .catch((e: unknown) => {
        // glEntryId, receiptNo là khoá duy nhất: hai người cùng bấm nhận thì người sau bị từ chối
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException(`Chứng từ ${row.voucherNo} vừa được nhận thành phiếu thu`);
        throw e;
      });
    return (await this.receipts(row.agentId)).find((x) => x.id === id)!;
  }

  // ------------------------------------------------------------ Phase 141: hoá đơn ngoại tệ, đánh giá lại

  /**
   * Chuyển hoá đơn công nợ VND còn mở, chưa cấn trừ sang ngoại tệ: số VND giữ nguyên (đã ghi Nợ 131), số ngoại tệ = VND ÷ tỷ giá
   * ghi sổ (bỏ trống = tỷ giá kế toán nhập cho ngày lập hoá đơn). Tỷ giá lúc đặt phòng lưu để đối chiếu.
   */
  async convertInvoice(invoiceId: string, dto: FxConvertDto, u: AuthUser) {
    const inv0 = await this.prisma.arInvoice.findUnique({ where: { id: invoiceId } });
    if (!inv0) throw new NotFoundException('Không có hoá đơn công nợ');
    this.assertBooks(u, inv0.propertyId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM ar_invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`;
      const inv = await tx.arInvoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { allocations: { where: { unappliedAt: null } } } });
      if (inv.status !== ArInvoiceStatus.OPEN) throw new ConflictException(`Hoá đơn ${inv.invoiceNo} không còn mở`);
      if (inv.currency !== 'VND') throw new ConflictException({ code: 'FX_ALREADY', message: `Hoá đơn ${inv.invoiceNo} đã lập bằng ${inv.currency}` });
      if (inv.allocations.length) throw new ConflictException(`Hoá đơn ${inv.invoiceNo} đã cấn trừ phiếu thu VND: huỷ cấn trừ trước khi đổi đồng tiền`);
      const rate = dto.invoicedFxRate ?? (await requireFxRateTx(tx, dto.currency, fromDbDate(inv.issueDate)));
      const foreign = foreignOf(inv.amount, rate, dto.currency);
      if (toScaled(foreign, currencyDp(dto.currency))! <= 0n) throw new BadRequestException('Số ngoại tệ quy đổi bằng 0: kiểm tra tỷ giá');
      const res = inv.reservationId ? await tx.reservation.findUnique({ where: { id: inv.reservationId }, select: { sourceCurrency: true, sourceExchangeRate: true } }) : null;
      const booked = res?.sourceCurrency === dto.currency && res.sourceExchangeRate ? res.sourceExchangeRate : null;
      const out = await tx.arInvoice.update({ where: { id: inv.id }, data: { currency: dto.currency, foreignAmount: new Prisma.Decimal(foreign), invoicedFxRate: new Prisma.Decimal(rate), bookedFxRate: booked } });
      await this.audit.log(tx, { actor: u.username, propertyId: inv.propertyId, action: 'ar.fx_convert', entity: 'ar_invoice', entityId: inv.id, before: { currency: 'VND', amount: inv.amount }, after: { currency: dto.currency, foreignAmount: foreign, invoicedFxRate: rate, bookedFxRate: booked, reason: dto.reason?.trim() || null } });
      return out;
    });
  }

  /**
   * Đánh giá lại số dư ngoại tệ (hoá đơn còn mở, tiền thu chưa cấn trừ) theo tỷ giá kế toán nhập cho ngày asOf (hoặc 7 ngày trước).
   * Chỉ tính để kế toán xem / tải về; không tự ghi sổ (chênh lệch chưa thực hiện cuối năm hạch toán qua TK 413 theo TT 99/2025).
   */
  async revaluation(asOf?: string) {
    const date = (asOf ?? vnToday()) as IsoDate;
    const [inv, rec] = await Promise.all([
      this.prisma.arInvoice.findMany({ where: { currency: { not: 'VND' }, status: ArInvoiceStatus.OPEN, issueDate: { lte: toDbDate(date) } }, include: { agent: { select: { code: true, name: true } }, allocations: { where: { unappliedAt: null } } }, orderBy: [{ currency: 'asc' }, { issueDate: 'asc' }] }),
      this.prisma.arReceipt.findMany({ where: { currency: { not: 'VND' }, date: { lte: toDbDate(date) } }, include: { agent: { select: { code: true, name: true } }, allocations: { where: { unappliedAt: null } } }, orderBy: [{ currency: 'asc' }, { date: 'asc' }] }),
    ]);
    // phiếu thu đã huỷ tính đến ngày đánh giá (bút toán đảo ghi từ ngày đó trở về trước) không còn số dư trên 131
    const dead = rec.length ? await cancelledReceiptsTx(this.prisma as unknown as Tx) : new Map<string, { date: IsoDate }>();
    const liveRec = rec.filter((r) => !(dead.has(r.id) && dead.get(r.id)!.date <= date));
    const currencies = [...new Set([...inv.map((i) => i.currency), ...liveRec.map((r) => r.currency)])].sort();
    const rates: Record<string, { rate: string; date: IsoDate } | null> = {};
    await this.prisma.$transaction(async (tx) => {
      for (const c of currencies) rates[c] = await fxRateOnTx(tx, c, date);
    });
    const rows: { kind: 'INVOICE' | 'RECEIPT'; id: string; no: string; agent: string; propertyId: string | null; date: IsoDate; currency: string; bookRate: string; openForeign: string; openVnd: bigint; closingRate: string | null; revaluedVnd: bigint | null; diff: bigint | null }[] = [];
    for (const i of inv) {
      const dp = currencyDp(i.currency);
      const openForeign = decStr(new Prisma.Decimal(i.foreignAmount!).minus(sumForeign(i.allocations)), dp);
      const openVnd = i.amount - i.allocations.reduce((a, x) => a + x.amount, 0n);
      if (openVnd === 0n && toScaled(openForeign, dp) === 0n) continue;
      const cr = rates[i.currency]?.rate ?? null;
      const diff = cr ? unrealizedFx(openForeign, openVnd, cr, i.currency) : null;
      rows.push({ kind: 'INVOICE', id: i.id, no: i.invoiceNo, agent: i.agent.name, propertyId: i.propertyId, date: fromDbDate(i.issueDate), currency: i.currency, bookRate: decStr(i.invoicedFxRate!, 4), openForeign, openVnd, closingRate: cr, revaluedVnd: diff === null ? null : openVnd + diff, diff });
    }
    for (const r of liveRec) {
      const dp = currencyDp(r.currency);
      const openForeign = decStr(new Prisma.Decimal(r.foreignAmount!).minus(sumForeign(r.allocations)), dp);
      const openVnd = r.amount - r.allocations.reduce((a, x) => a + usedVnd(x), 0n);
      if (openVnd === 0n && toScaled(openForeign, dp) === 0n) continue;
      const cr = rates[r.currency]?.rate ?? null;
      // tiền thu trước chưa cấn trừ là số dư Có 131: tỷ giá tăng thì nợ phải trả lại tăng (lỗ)
      const diff = cr ? -unrealizedFx(openForeign, openVnd, cr, r.currency) : null;
      rows.push({ kind: 'RECEIPT', id: r.id, no: r.receiptNo, agent: r.agent.name, propertyId: r.propertyId, date: fromDbDate(r.date), currency: r.currency, bookRate: decStr(r.settledFxRate!, 4), openForeign, openVnd, closingRate: cr, revaluedVnd: diff === null ? null : openVnd - diff, diff });
    }
    const totals = currencies.map((c) => {
      const mine = rows.filter((x) => x.currency === c);
      return { currency: c, closingRate: rates[c]?.rate ?? null, rateDate: rates[c]?.date ?? null, gain: mine.reduce((a, x) => a + (x.diff !== null && x.diff > 0n ? x.diff : 0n), 0n), loss: mine.reduce((a, x) => a + (x.diff !== null && x.diff < 0n ? -x.diff : 0n), 0n), missingRate: !rates[c] };
    });
    const realized = await this.prisma.arAllocation.aggregate({ where: { unappliedAt: null, fxDiff: { not: 0n }, receipt: { date: { gte: toDbDate(`${date.slice(0, 4)}-01-01`), lte: toDbDate(date) } } }, _sum: { fxDiff: true } });
    return { asOf: date, rows, totals, realizedYtd: realized._sum.fxDiff ?? 0n };
  }

  // ------------------------------------------------------------ sao kê

  /** Sao kê công nợ một đối tác trong kỳ: số dư đầu, hoá đơn (+), phiếu thu (−), số dư cuối. */
  async statement(agentId: string, from: IsoDate, to: IsoDate) {
    const agent = await this.prisma.salesAgent.findUnique({ where: { id: agentId } });
    if (!agent) throw new NotFoundException('Không có đối tác');
    const live = { agentId, status: { not: ArInvoiceStatus.VOID } };
    const [invBefore, recBefore, inv, rec] = await Promise.all([
      this.prisma.arInvoice.aggregate({ where: { ...live, issueDate: { lt: toDbDate(from) } }, _sum: { amount: true } }),
      this.prisma.arReceipt.aggregate({ where: { agentId, date: { lt: toDbDate(from) } }, _sum: { amount: true } }),
      this.prisma.arInvoice.findMany({ where: { ...live, issueDate: { gte: toDbDate(from), lte: toDbDate(to) } }, orderBy: [{ issueDate: 'asc' }, { invoiceNo: 'asc' }] }),
      this.prisma.arReceipt.findMany({ where: { agentId, date: { gte: toDbDate(from), lte: toDbDate(to) } }, orderBy: [{ date: 'asc' }, { receiptNo: 'asc' }] }),
    ]);
    // Sao kê gửi đối tác ghi tên cơ sở, không ghi mã (LE_GARDEN)
    const props = inv.length ? await this.prisma.property.findMany({ where: { id: { in: [...new Set(inv.map((i) => i.propertyId))] } }, select: { id: true, name: true, shortName: true } }) : [];
    const pname = (id: string) => { const x = props.find((y) => y.id === id); return x?.shortName || x?.name || id; };
    // Phase 141: chênh lệch tỷ giá đã thực hiện cũng ghi vào 131 của đối tác (lãi tăng, lỗ giảm số phải thu)
    const fxWhere = { accountCode: '131', partnerType: 'AGENT', partnerId: agentId, entry: { source: 'AR_FX' } };
    const [fxBefore, fx] = await Promise.all([
      this.prisma.glLine.aggregate({ where: { ...fxWhere, postingDate: { lt: toDbDate(from) } }, _sum: { debit: true, credit: true } }),
      this.prisma.glLine.findMany({ where: { ...fxWhere, postingDate: { gte: toDbDate(from), lte: toDbDate(to) } }, include: { entry: { select: { voucherNo: true } } }, orderBy: { postingDate: 'asc' } }),
    ]);
    // Phiếu thu đã huỷ vẫn nằm trong sao kê ở ngày thu, kèm một dòng "Huỷ phiếu thu" ở ngày ghi bút toán đảo: số dư từng ngày
    // khớp sổ cái 131 của đối tác (chứng từ thu và chứng từ đảo đều còn trên sổ).
    const cancels = [...(await cancelledReceiptsTx(this.prisma as unknown as Tx, { agentId })).values()];
    const cancelledBefore = cancels.filter((c) => c.date < from).reduce((a, c) => a + c.amount, 0n);
    const opening = (invBefore._sum.amount ?? 0n) - (recBefore._sum.amount ?? 0n) + cancelledBefore + (fxBefore._sum.debit ?? 0n) - (fxBefore._sum.credit ?? 0n);
    const rows = [
      ...inv.map((i) => ({ ord: 0, date: fromDbDate(i.issueDate), no: i.invoiceNo, description: `${i.guestName ?? ''} (${pname(i.propertyId)})${i.currency !== 'VND' && i.foreignAmount ? ` ${decStr(i.foreignAmount, currencyDp(i.currency))} ${i.currency} × ${decStr(i.invoicedFxRate!, 4)}` : ''}`.trim(), dueDate: fromDbDate(i.dueDate) as string | null, debit: i.amount, credit: 0n })),
      ...rec.map((r) => ({ ord: 0, date: fromDbDate(r.date), no: r.receiptNo, description: r.description ?? 'Thu tiền', dueDate: null as string | null, debit: 0n, credit: r.amount })),
      ...fx.map((l) => ({ ord: 0, date: fromDbDate(l.postingDate), no: l.entry.voucherNo, description: l.description ?? 'Chênh lệch tỷ giá', dueDate: null as string | null, debit: l.debit, credit: l.credit })),
      ...cancels.filter((c) => c.date >= from && c.date <= to).map((c) => ({ ord: 1, date: c.date as string, no: c.voucherNo, description: `Huỷ phiếu thu ${c.receiptNo}`, dueDate: null as string | null, debit: c.amount, credit: 0n })),
    ]
      // dòng huỷ đứng sau các dòng khác cùng ngày (sau chính phiếu thu nó huỷ)
      .sort((a, b) => a.date.localeCompare(b.date) || a.ord - b.ord || (a.debit > 0n ? -1 : 1))
      .map(({ ord: _ord, ...r }) => r);
    let bal = opening;
    const lines = rows.map((r) => ({ ...r, balance: (bal += r.debit - r.credit) }));
    return {
      agent: { id: agent.id, code: agent.code, name: agent.name, taxCode: agent.taxCode, address: agent.address, billingEmail: agent.billingEmail ?? agent.email },
      from, to, opening, lines,
      totals: { debit: rows.reduce((a, r) => a + r.debit, 0n), credit: rows.reduce((a, r) => a + r.credit, 0n) },
      closing: bal,
      outstanding: await agentOutstandingTx(this.prisma as unknown as Tx, agentId),
    };
  }

  // ------------------------------------------------------------ chuyển công nợ hàng loạt

  /** Folio còn nợ của khách đang ở (mặc định: đến hạn trả phòng) có đối tác để chuyển công nợ. */
  async cityLedgerQueue(propertyId: string, all: boolean) {
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    const folios = await this.prisma.folio.findMany({
      where: { propertyId, status: FolioStatus.OPEN, reservation: { status: ReservationStatus.CHECKED_IN, ...(all ? {} : { checkOut: { lte: prop.businessDate } }) } },
      include: { reservation: { select: { id: true, code: true, checkOut: true, agentRef: true, guest: { select: { fullName: true } }, agent: { select: { id: true, code: true, name: true, creditLimit: true } }, rooms: { select: { room: { select: { number: true } } } } } } },
      orderBy: { createdAt: 'asc' },
    });
    const out = [];
    for (const f of folios) {
      const balance = await this.folio.balanceTx(this.prisma as unknown as Tx, f.id);
      if (balance <= 0n) continue;
      const r = f.reservation!;
      out.push({ folioId: f.id, label: f.label, balance, reservation: { id: r.id, code: r.code, checkOut: fromDbDate(r.checkOut), agentRef: r.agentRef, guest: r.guest.fullName, rooms: r.rooms.map((x) => x.room.number) }, agent: r.agent });
    }
    // Đối tác nhận nợ cho ô chọn: lễ tân không xem được danh sách công nợ đầy đủ (/ar/accounts) nên trả kèm ở đây, chỉ tên và hạn mức còn lại
    const accounts = await this.accounts();
    const agents = accounts.filter((a) => a.isActive).map((a) => ({ id: a.id, name: a.name, code: a.code, available: a.available === null ? null : a.available.toString(), overdue: a.overdue.toString(), blocked: a.creditLimit !== null && a.overdue > 0n }));
    return { businessDate: fromDbDate(prop.businessDate), items: out, agents };
  }

  /** Chuyển số dư từng folio sang công nợ đối tác (mỗi folio một giao dịch; lỗi của folio này không chặn folio khác). */
  async transfer(propertyId: string, dto: TransferDto, u: AuthUser) {
    const results: { folioId: string; ok: boolean; amount?: string; invoiceNo?: string; error?: string }[] = [];
    for (const it of dto.items) {
      try {
        const done = await this.prisma.$transaction(async (tx) => {
          const f = await tx.folio.findUnique({ where: { id: it.folioId }, select: { propertyId: true } });
          if (!f || f.propertyId !== propertyId) throw new BadRequestException('Folio không thuộc cơ sở này');
          await tx.$queryRaw`SELECT id FROM folios WHERE id = ${it.folioId}::uuid FOR UPDATE`;
          const bal = await this.folio.balanceTx(tx, it.folioId);
          if (bal <= 0n) throw new ConflictException('Folio không còn nợ');
          const p = await this.folio.payTx(tx, { folioId: it.folioId, method: PaymentMethod.CITY_LEDGER, amount: bal, agentId: it.agentId, reference: 'Chuyển công nợ hàng loạt', actor: u.username });
          const inv = await tx.arInvoice.findUniqueOrThrow({ where: { paymentId: p.id } });
          return { amount: bal.toString(), invoiceNo: inv.invoiceNo };
        });
        results.push({ folioId: it.folioId, ok: true, ...done });
      } catch (e) {
        results.push({ folioId: it.folioId, ok: false, error: e instanceof Error ? ((e as { response?: { message?: string } }).response?.message ?? e.message) : String(e) });
      }
    }
    return { done: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }
}
