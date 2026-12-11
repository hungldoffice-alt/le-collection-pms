import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AccountingService, BOOK_ROLES } from './accounting.service';
import { AgingQuery, CancelInvoiceDto, InvoiceQuery, PartnerLedgerQuery, PartnerQuery, PurchaseInvoiceDto, SettlementDto, SupplierDto, UpdateSupplierDto } from './dto';
import { PayablesService } from './payables.service';

const csv = (rows: unknown[][]) => '﻿' + rows.map((r) => r.map((v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n') + '\r\n';
const send = (res: Response, filename: string, body: string) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(body);
};

/** Công nợ phải thu, phải trả; nhà cung cấp; hoá đơn đầu vào. */
@Controller('accounting')
export class PayablesController {
  constructor(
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
    send(res, `HOA_DON_DAU_VAO_${q.from}_${q.to}.csv`, csv(rows));
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('purchase-invoices')
  @Perm('AP.INVOICE')
  createInvoice(@Body() dto: PurchaseInvoiceDto, @CurrentUser() u: AuthUser) {
    return this.pay.createInvoice(dto, u);
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('purchase-invoices/:id/cancel')
  @Perm('AP.INVOICE')
  cancelInvoice(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelInvoiceDto, @CurrentUser() u: AuthUser) {
    return this.pay.cancelInvoice(id, dto, u);
  }

  @Allow(BOOK_ROLES, 'any')
  @Post('settlements')
  @Perm('AP.PAYMENT')
  settle(@Body() dto: SettlementDto, @CurrentUser() u: AuthUser) {
    return this.pay.settle(dto, u);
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
    send(res, `CONG_NO_${q.account}_${q.from}_${q.to}.csv`, csv(rows));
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
    const b = await this.pay.partnerLedger(q.account, q.from, q.to, q.partnerType, q.partnerId, q.propertyId);
    const rows: unknown[][] = [[`Sổ chi tiết công nợ TK ${b.account.code}: ${b.partner.name}`], ['Ngày ghi sổ', 'Số chứng từ', 'Diễn giải', 'TK đối ứng', 'Nợ', 'Có', 'Số dư'], ['', '', 'Số dư đầu kỳ', '', '', '', b.opening]];
    for (const r of b.rows) rows.push([r.date, r.voucherNo, r.description, r.contra.join(' '), r.debit, r.credit, r.balance]);
    rows.push(['', '', 'Cộng phát sinh', '', b.totals.debit, b.totals.credit, ''], ['', '', 'Số dư cuối kỳ', '', '', '', b.closing]);
    send(res, `SO_CHI_TIET_CONG_NO_${q.account}_${q.from}_${q.to}.csv`, csv(rows));
  }

  @Allow(BOOK_ROLES, 'any')
  @Get('aging')
  aging(@Query() q: AgingQuery, @CurrentUser() u: AuthUser) {
    this.acc.assertScope(u, q.propertyId);
    return this.pay.aging(q.account as '131' | '331', q.asOf, q.propertyId);
  }
}
