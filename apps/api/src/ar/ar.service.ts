import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AgentKind, ArInvoiceStatus, FolioStatus, PaymentMethod, Prisma, ReservationStatus, Role } from '@lc/db';
import { fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { LedgerService } from '../accounting/ledger.service';
import { AuditService } from '../common/audit.service';
import { FolioService } from '../folio/folio.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { agentOutstandingTx } from './ar-invoice';
import type { AccountUpdateDto, AllocationLine, CompanyDto, InvoiceQuery, ReceiptDto, TransferDto } from './dto';

export const AR_ROLES: Role[] = [Role.ACCOUNTANT, Role.MANAGER];
const CASH = { CASH: '1111', BANK: '1121' } as const;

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
    const rec = await this.prisma.arReceipt.findMany({ include: { allocations: { where: { unappliedAt: null }, select: { amount: true } } } });
    const sum = (xs: { amount: bigint }[]) => xs.reduce((a, x) => a + x.amount, 0n);
    return agents.map((a) => {
      const mine = inv.filter((i) => i.agentId === a.id).map((i) => ({ ...i, open: i.amount - sum(i.allocations) }));
      const open = mine.filter((i) => i.open > 0n);
      const unapplied = rec.filter((r) => r.agentId === a.id).reduce((s, r) => s + r.amount - sum(r.allocations), 0n);
      const outstanding = open.reduce((s, i) => s + i.open, 0n);
      return {
        id: a.id, code: a.code, name: a.name, kind: a.kind, taxCode: a.taxCode, email: a.email, billingEmail: a.billingEmail, phone: a.phone, address: a.address, isActive: a.isActive,
        paymentTermDays: a.paymentTermDays, creditLimit: a.creditLimit,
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
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.salesAgent.update({
        where: { id: agentId },
        data: {
          creditLimit: dto.creditLimit === undefined ? undefined : dto.creditLimit === null || dto.creditLimit === '' ? null : BigInt(dto.creditLimit),
          paymentTermDays: dto.paymentTermDays, billingEmail: dto.billingEmail,
        },
      });
      await this.audit.log(tx, { actor: u.username, action: 'ar.account_update', entity: 'sales_agent', entityId: agentId, before: { creditLimit: before.creditLimit, paymentTermDays: before.paymentTermDays }, after: { creditLimit: a.creditLimit, paymentTermDays: a.paymentTermDays } });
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
      return { ...i, paid, open: i.status === ArInvoiceStatus.VOID ? 0n : i.amount - paid };
    });
  }

  async receipts(agentId?: string) {
    const rows = await this.prisma.arReceipt.findMany({
      where: { agentId },
      include: { agent: { select: { code: true, name: true } }, allocations: { include: { invoice: { select: { invoiceNo: true } } }, orderBy: { createdAt: 'asc' } } },
      orderBy: [{ date: 'desc' }, { receiptNo: 'desc' }],
      take: 1000,
    });
    return rows.map((r) => {
      const applied = r.allocations.filter((a) => !a.unappliedAt).reduce((s, a) => s + a.amount, 0n);
      return { ...r, applied, unapplied: r.amount - applied };
    });
  }

  // ------------------------------------------------------------ phiếu thu, cấn trừ

  /** Thu tiền đối tác: Nợ 111/112, Có 131 (đối tác); cấn trừ ngay theo danh sách hoặc tự cấn hoá đơn cũ nhất trước. */
  async createReceipt(dto: ReceiptDto, u: AuthUser) {
    this.assertBooks(u, dto.propertyId);
    const agent = await this.prisma.salesAgent.findUnique({ where: { id: dto.agentId } });
    if (!agent) throw new BadRequestException('Không có đối tác');
    const amount = BigInt(dto.amount);
    const id = await this.prisma.$transaction(async (tx) => {
      const description = dto.description?.trim() || `Thu tiền công nợ ${agent.name}`;
      const e = await this.ledger.postTx(tx, {
        voucherType: dto.method === 'CASH' ? 'PT' : 'BC',
        postingDate: dto.date as IsoDate,
        propertyId: dto.propertyId ?? null,
        description,
        counterparty: agent.name,
        source: 'AR_RECEIPT',
        actor: u.username,
        lines: [
          { account: CASH[dto.method], debit: amount, description },
          { account: '131', credit: amount, description, partnerType: 'AGENT', partnerId: agent.id },
        ],
      });
      const r = await tx.arReceipt.create({ data: { receiptNo: e.voucherNo, agentId: agent.id, propertyId: dto.propertyId ?? null, date: toDbDate(dto.date), method: dto.method, amount, glEntryId: e.id, description, createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: dto.propertyId, action: 'ar.receipt', entity: 'ar_receipt', entityId: r.id, after: { receiptNo: r.receiptNo, agent: agent.name, amount } });
      const lines = dto.allocations?.length ? dto.allocations : dto.autoApply ? await this.oldestFirst(tx, agent.id, amount) : [];
      if (lines.length) await this.applyTx(tx, r.id, lines, u);
      return r.id;
    });
    return (await this.receipts(dto.agentId)).find((r) => r.id === id)!;
  }

  private async oldestFirst(tx: Tx, agentId: string, amount: bigint) {
    const inv = await tx.arInvoice.findMany({ where: { agentId, status: ArInvoiceStatus.OPEN }, include: { allocations: { where: { unappliedAt: null } } }, orderBy: [{ dueDate: 'asc' }, { invoiceNo: 'asc' }] });
    const out: AllocationLine[] = [];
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

  /** Cấn trừ: khoá phiếu thu và các hoá đơn (FOR UPDATE), không vượt số còn lại của cả hai phía. */
  private async applyTx(tx: Tx, receiptId: string, lines: AllocationLine[], u: AuthUser) {
    const ids = [...new Set(lines.map((l) => l.invoiceId))].sort();
    if (ids.length !== lines.length) throw new BadRequestException('Mỗi hoá đơn chỉ cấn trừ một dòng');
    await tx.$queryRaw`SELECT id FROM ar_receipts WHERE id = ${receiptId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM ar_invoices WHERE id IN (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))}) ORDER BY id FOR UPDATE`;
    const r = await tx.arReceipt.findUniqueOrThrow({ where: { id: receiptId }, include: { allocations: { where: { unappliedAt: null } } } });
    let free = r.amount - r.allocations.reduce((a, x) => a + x.amount, 0n);
    for (const l of lines) {
      const amt = BigInt(l.amount);
      if (amt <= 0n) throw new BadRequestException('Số tiền cấn trừ phải lớn hơn 0');
      const inv = await tx.arInvoice.findUnique({ where: { id: l.invoiceId }, include: { allocations: { where: { unappliedAt: null } } } });
      if (!inv || inv.agentId !== r.agentId) throw new BadRequestException('Hoá đơn không thuộc đối tác của phiếu thu');
      if (inv.status === ArInvoiceStatus.VOID) throw new ConflictException(`Hoá đơn ${inv.invoiceNo} đã huỷ`);
      const open = inv.amount - inv.allocations.reduce((a, x) => a + x.amount, 0n);
      if (amt > open) throw new ConflictException(`Hoá đơn ${inv.invoiceNo} chỉ còn ${open.toLocaleString('vi-VN')} VND`);
      if (amt > free) throw new ConflictException(`Phiếu thu ${r.receiptNo} chỉ còn ${free.toLocaleString('vi-VN')} VND chưa cấn trừ`);
      await tx.arAllocation.create({ data: { receiptId, invoiceId: inv.id, amount: amt, createdBy: u.username } });
      free -= amt;
      if (amt === open) await tx.arInvoice.update({ where: { id: inv.id }, data: { status: ArInvoiceStatus.PAID } });
    }
    await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId ?? undefined, action: 'ar.apply', entity: 'ar_receipt', entityId: receiptId, after: { lines } });
  }

  /** Huỷ cấn trừ: giữ dòng cũ (đánh dấu), hoá đơn mở lại. */
  async unapply(allocationId: string, u: AuthUser) {
    const a = await this.prisma.arAllocation.findUnique({ where: { id: allocationId }, include: { receipt: true, invoice: true } });
    if (!a) throw new NotFoundException('Không có dòng cấn trừ');
    this.assertBooks(u, a.receipt.propertyId);
    if (a.unappliedAt) throw new ConflictException('Dòng cấn trừ đã huỷ');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM ar_invoices WHERE id = ${a.invoiceId}::uuid FOR UPDATE`;
      const n = await tx.arAllocation.updateMany({ where: { id: allocationId, unappliedAt: null }, data: { unappliedAt: new Date(), unappliedBy: u.username } });
      if (!n.count) throw new ConflictException('Dòng cấn trừ đã huỷ');
      if (a.invoice.status === ArInvoiceStatus.PAID) await tx.arInvoice.update({ where: { id: a.invoiceId }, data: { status: ArInvoiceStatus.OPEN } });
      await this.audit.log(tx, { actor: u.username, propertyId: a.receipt.propertyId ?? undefined, action: 'ar.unapply', entity: 'ar_allocation', entityId: allocationId, before: { invoice: a.invoice.invoiceNo, receipt: a.receipt.receiptNo, amount: a.amount } });
    });
    return { ok: true };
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
    const opening = (invBefore._sum.amount ?? 0n) - (recBefore._sum.amount ?? 0n);
    const rows = [
      ...inv.map((i) => ({ date: fromDbDate(i.issueDate), no: i.invoiceNo, description: `${i.guestName ?? ''} (${i.propertyId})`.trim(), dueDate: fromDbDate(i.dueDate), debit: i.amount, credit: 0n })),
      ...rec.map((r) => ({ date: fromDbDate(r.date), no: r.receiptNo, description: r.description ?? 'Thu tiền', dueDate: null as string | null, debit: 0n, credit: r.amount })),
    ].sort((a, b) => a.date.localeCompare(b.date) || (a.debit > 0n ? -1 : 1));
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
