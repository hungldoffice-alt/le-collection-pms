import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { Role } from '@lc/db';
import { fmtDate } from '@lc/shared';
import type { Response } from 'express';
import { ExportService } from '../common/export.service';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AccountingService, BOOK_ROLES } from './accounting.service';
import { AgingQuery, ApproveVarianceDto, AttachInvoicesDto, CancelInvoiceDto, MatchQuery, InvoiceQuery, PartnerLedgerQuery, PartnerQuery, PurchaseInvoiceDto, NonCashRefDto, SettlementDto, SupplierDto, SupplierPayablesQuery, UpdateSupplierDto } from './dto';
import { PayablesService } from './payables.service';


/** Công nợ phải thu, phải trả; nhà cung cấp; hoá đơn đầu vào. */
@Controller('accounting')
export class PayablesController {
  constructor(
    private readonly ex: ExportService,
    private readonly pay: PayablesService,
    private readonly acc: AccountingService,
  ) {}

  @Allow(BOOK_ROLES, 'any')
  @Get('suppliers')
  suppliers() {
    return this.pay.suppliers();
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('suppliers')
  @Perm('AP.VENDOR')
  createSupplier(@Body() dto: SupplierDto, @CurrentUser() u: AuthUser) {
    return this.pay.createSupplier(dto, u);
  }

  @Allow(BOOK_ROLES, 'any')
  @Patch('suppliers/:id')
  @Perm('AP.VENDOR')
  updateSupplier(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSupplierDto, @CurrentUser() u: AuthUser) {
    return this.pay.updateSupplier(id, dto, u);
  }

  /** Khung Trả nhà cung cấp: số dư sổ cái, hoá đơn chưa trả để tích, chứng từ chi còn tiền chưa gắn hoá đơn */
  @Allow(BOOK_ROLES, 'any')
  @Get('suppliers/:id/payables')
  supplierPayables(@Param('id', ParseUUIDPipe) id: string, @Query() q: SupplierPayablesQuery, @CurrentUser() u: AuthUser) {
    return this.pay.supplierPayables(id, q.propertyId || undefined, u);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('purchase-invoices')
  invoices(@Query() q: InvoiceQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return this.pay.invoices(q.from, q.to, q.propertyId, q.supplierId);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('purchase-invoices.csv')
  async invoicesCsv(@Query() q: InvoiceQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    this.acc.assertScope(u, q.propertyId);
    const list = await this.pay.invoices(q.from, q.to, q.propertyId, q.supplierId);
    const rows: unknown[][] = [['Ký hiệu', 'Số hoá đơn', 'Ngày hoá đơn', 'Ngày ghi sổ', 'Hạn trả', 'Mã NCC', 'Tên NCC', 'MST', 'Diễn giải', 'TK Nợ', 'Tiền hàng', 'Thuế suất', 'Tiền thuế', 'Tổng', 'Cơ sở', 'Trạng thái']];
    for (const i of list) rows.push([i.serial, i.invoiceNo, i.invoiceDate.toISOString().slice(0, 10), i.postingDate.toISOString().slice(0, 10), i.dueDate.toISOString().slice(0, 10), i.supplier.code, i.supplier.name, i.supplier.taxCode ?? '', i.description, i.expenseAccount, i.net, i.vatRateBp === null ? 'KCT' : `${i.vatRateBp / 100}%`, i.vat, i.total, i.propertyId, i.status === 'CANCELLED' ? 'Đã huỷ' : '']);
    return this.ex.send(res, u, q.format, { module: 'HOA_DON_DAU_VAO', propertyId: q.propertyId, title: 'Bảng kê hoá đơn đầu vào', subtitle: `Từ ${fmtDate(q.from)} đến ${fmtDate(q.to)}`, date: q.to, grid: rows, csvName: `HOA_DON_DAU_VAO_${q.from}_${q.to}.csv` });
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('purchase-invoices')
  @Perm('AP.INVOICE')
  createInvoice(@Body() dto: PurchaseInvoiceDto, @CurrentUser() u: AuthUser) {
    return this.pay.createInvoice(dto, u);
  }

  /** Phase 49: hoá đơn theo trạng thái đối chiếu 3 chiều (mặc định: đang lệch, chờ duyệt) */
  @Allow(BOOK_ROLES, 'any')
  @Get('purchase-invoices/match')
  matchQueue(@Query() q: MatchQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return this.pay.matchQueue(q);
  }

  @Allow([Role.MANAGER], 'any')
  @Post('purchase-invoices/:id/approve-variance')
  @HttpCode(200)
  @Perm('AP.MATCH.APPROVE')
  approveVariance(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ApproveVarianceDto, @CurrentUser() u: AuthUser) {
    return this.pay.approveVariance(id, dto, u);
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('purchase-invoices/:id/cancel')
  @Perm('AP.INVOICE')
  cancelInvoice(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelInvoiceDto, @CurrentUser() u: AuthUser) {
    return this.pay.cancelInvoice(id, dto, u);
  }

  /** Phase 96: bổ sung số chứng từ chuyển khoản cho hoá đơn từ 5 triệu đã trả bằng khoản chi không chỉ rõ hoá đơn */
  @Allow(BOOK_ROLES, 'any')
  @Post('purchase-invoices/:id/non-cash-ref')
  @Perm('AP.PAYMENT')
  nonCashRef(@Param('id', ParseUUIDPipe) id: string, @Body() dto: NonCashRefDto, @CurrentUser() u: AuthUser) {
    return this.pay.attachNonCashRef(id, dto.ref, dto.paidAt, u);
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('settlements')
  @Perm('AP.PAYMENT')
  settle(@Body() dto: SettlementDto, @CurrentUser() u: AuthUser) {
    return this.pay.settle(dto, u);
  }

  /** Gắn hoá đơn vào một chứng từ chi đã ghi từ trước của nhà cung cấp (trả trước, hoặc trả theo cách cũ không chỉ rõ hoá đơn) */
  @Allow(BOOK_ROLES, 'any')
  @Post('settlements/:entryId/attach-invoices')
  @Perm('AP.PAYMENT')
  attachInvoices(@Param('entryId', ParseUUIDPipe) entryId: string, @Body() dto: AttachInvoicesDto, @CurrentUser() u: AuthUser) {
    return this.pay.attachInvoices(entryId, dto, u);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('partners')
  partners(@Query() q: PartnerQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return this.pay.partnerBalances(q.account, q.from, q.to, q.propertyId);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('partners.csv')
  async partnersCsv(@Query() q: PartnerQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    this.acc.assertScope(u, q.propertyId);
    const t = await this.pay.partnerBalances(q.account, q.from, q.to, q.propertyId);
    const rows: unknown[][] = [[`Tổng hợp công nợ TK ${t.account.code} - ${t.account.name}`], ['Mã', 'Đối tượng', 'Dư Nợ đầu kỳ', 'Dư Có đầu kỳ', 'Phát sinh Nợ', 'Phát sinh Có', 'Dư Nợ cuối kỳ', 'Dư Có cuối kỳ']];
    for (const l of t.lines) rows.push([l.code, l.name, l.opening.debit, l.opening.credit, l.period.debit, l.period.credit, l.closing.debit, l.closing.credit]);
    rows.push(['', 'Tổng cộng', t.totals.opening.debit, t.totals.opening.credit, t.totals.period.debit, t.totals.period.credit, t.totals.closing.debit, t.totals.closing.credit]);
    return this.ex.send(res, u, q.format, { module: `CONG_NO_${q.account}`, propertyId: q.propertyId, title: `Tổng hợp công nợ TK ${q.account}`, subtitle: `Từ ${fmtDate(q.from)} đến ${fmtDate(q.to)}`, date: q.to, grid: rows, csvName: `CONG_NO_${q.account}_${q.from}_${q.to}.csv` });
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('partner-ledger')
  partnerLedger(@Query() q: PartnerLedgerQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return this.pay.partnerLedger(q.account, q.from, q.to, q.partnerType, q.partnerId, q.propertyId);
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('partner-ledger.csv')
  async partnerLedgerCsv(@Query() q: PartnerLedgerQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    this.acc.assertScope(u, q.propertyId);
    const b = await this.pay.partnerLedger(q.account, q.from, q.to, q.partnerType, q.partnerId, q.propertyId, { all: true });
    const rows: unknown[][] = [[`Sổ chi tiết công nợ TK ${b.account.code}: ${b.partner.name}`], ['Ngày ghi sổ', 'Số chứng từ', 'Diễn giải', 'TK đối ứng', 'Nợ', 'Có', 'Số dư'], ['', '', 'Số dư đầu kỳ', '', '', '', b.opening]];
    for (const r of b.rows) rows.push([r.date, r.voucherNo, r.description, r.contra.join(' '), r.debit, r.credit, r.balance]);
    rows.push(['', '', 'Cộng phát sinh', '', b.totals.debit, b.totals.credit, ''], ['', '', 'Số dư cuối kỳ', '', '', '', b.closing]);
    return this.ex.send(res, u, q.format, { module: `SO_CHI_TIET_CONG_NO_${q.account}`, propertyId: q.propertyId, title: `Sổ chi tiết công nợ TK ${q.account}`, subtitle: `Từ ${fmtDate(q.from)} đến ${fmtDate(q.to)}`, date: q.to, grid: rows, csvName: `SO_CHI_TIET_CONG_NO_${q.account}_${q.from}_${q.to}.csv` });
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('aging')
  aging(@Query() q: AgingQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return this.pay.aging(q.account as '131' | '331', q.asOf, q.propertyId);
  }
}
