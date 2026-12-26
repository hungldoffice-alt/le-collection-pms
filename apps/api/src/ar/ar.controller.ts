import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Role } from '@lc/db';
import { fmtDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Perm } from '../auth/decorators';
import { ExportService } from '../common/export.service';
import { attachment, exportFilename, XLSX_TYPE } from '../common/xlsx';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { AR_ROLES, ArService } from './ar.service';
import { CreditExposureService } from './credit-exposure';
import { AccountUpdateDto, AdoptReceiptDto, ApplyDto, CancelReceiptDto, CompanyDto, FxConvertDto, FxRevaluationQuery, InvoiceQuery, ReceiptDto, TransferDto } from './dto';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VIEW: Role[] = [...AR_ROLES, Role.SALES];

@Controller()
export class ArController {
  constructor(
    private readonly ar: ArService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ex: ExportService,
    private readonly exposure: CreditExposureService,
  ) {}

  @Get('ar/accounts')
  @Allow(VIEW, 'any')
  accounts(@Query('asOf') asOf?: string) {
    return this.ar.accounts(asOf && DATE.test(asOf) ? asOf : undefined);
  }
  /** Phase 146: dư nợ tín dụng tổng (công nợ + khách đang ở + đặt phòng sắp tới) so hạn mức, mọi cơ sở */
  @Get('ar/credit-exposure')
  @Allow(VIEW, 'any')
  creditExposure(@CurrentUser() u: AuthUser) {
    return this.exposure.list(u);
  }
  @Get('ar/accounts/:id/exposure')
  @Allow(VIEW, 'any')
  accountExposure(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.exposure.detail(id, u);
  }
  @Post('ar/companies')
  @Allow([...AR_ROLES, Role.SALES], 'any')
  @Perm('AR.ACCOUNT')
  company(@Body() dto: CompanyDto, @CurrentUser() u: AuthUser) {
    return this.ar.createCompany(dto, u);
  }
  @Patch('ar/accounts/:id')
  @Allow(AR_ROLES, 'any')
  @Perm('AR.ACCOUNT')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AccountUpdateDto, @CurrentUser() u: AuthUser) {
    return this.ar.updateAccount(id, dto, u);
  }

  @Get('ar/invoices')
  @Allow(VIEW, 'any')
  invoices(@Query() q: InvoiceQuery) {
    return this.ar.invoices(q);
  }
  @Get('ar/receipts')
  @Allow(AR_ROLES, 'any')
  receipts(@Query('agentId') agentId?: string) {
    return this.ar.receipts(agentId || undefined);
  }
  @Post('ar/receipts')
  @Allow(AR_ROLES, 'any')
  @Perm('AR.PAYMENT')
  receipt(@Body() dto: ReceiptDto, @CurrentUser() u: AuthUser) {
    return this.ar.createReceipt(dto, u);
  }
  @Post('ar/receipts/:id/apply')
  @Allow(AR_ROLES, 'any')
  @Perm('AR.PAYMENT')
  apply(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ApplyDto, @CurrentUser() u: AuthUser) {
    return this.ar.apply(id, dto.allocations, u);
  }
  @Post('ar/allocations/:id/unapply')
  @Allow(AR_ROLES, 'any')
  @Perm('AR.PAYMENT')
  unapply(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.ar.unapply(id, u);
  }
  /** Huỷ phiếu thu: gỡ cấn trừ, đảo chứng từ sổ cái của phiếu. Người lập phiếu không tự huỷ (kiểm soát hai người). */
  @Post('ar/receipts/:id/cancel')
  @Allow(AR_ROLES, 'any')
  @Perm('AR.PAYMENT')
  cancelReceipt(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelReceiptDto, @CurrentUser() u: AuthUser) {
    return this.ar.cancelReceipt(id, dto, u);
  }
  /** Khoản thu đối tác ghi ở màn Kế toán theo cách cũ, chưa có phiếu thu công nợ */
  @Get('ar/unlinked-receipts')
  @Allow(AR_ROLES, 'any')
  unlinkedReceipts() {
    return this.ar.unlinkedReceipts();
  }
  @Post('ar/unlinked-receipts/adopt')
  @Allow(AR_ROLES, 'any')
  @Perm('AR.PAYMENT')
  adoptReceipt(@Body() dto: AdoptReceiptDto, @CurrentUser() u: AuthUser) {
    return this.ar.adoptReceipt(dto, u);
  }

  // Phase 141: hoá đơn ngoại tệ, đánh giá lại tỷ giá
  @Post('ar/invoices/:id/currency')
  @Allow(AR_ROLES, 'any')
  @Perm('AR.FX')
  convert(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FxConvertDto, @CurrentUser() u: AuthUser) {
    return this.ar.convertInvoice(id, dto, u);
  }
  @Get('ar/fx-revaluation')
  @Allow(AR_ROLES, 'any')
  @Perm('AR.FX')
  revaluation(@Query() q: FxRevaluationQuery) {
    return this.ar.revaluation(q.asOf);
  }
  @Get('ar/fx-revaluation.xlsx')
  @Allow(AR_ROLES, 'any')
  @Perm('AR.FX')
  async revaluationXlsx(@Query() q: FxRevaluationQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const r = await this.ar.revaluation(q.asOf);
    const buf = await this.ex.xlsxBuffer({ module: 'DANH_GIA_LAI_TY_GIA', title: 'Đánh giá lại số dư công nợ ngoại tệ', date: r.asOf, table: {
      title: 'Đánh giá lại số dư công nợ ngoại tệ',
      subtitle: `Ngày ${fmtDate(r.asOf)} · ${r.totals.map((t) => `${t.currency} ${t.closingRate ?? 'chưa có tỷ giá'}`).join(' · ')} · Chỉ để đối chiếu, chưa ghi sổ (TK 413)`,
      columns: [{ key: 'kind', label: 'Loại' }, { key: 'no', label: 'Số chứng từ' }, { key: 'agent', label: 'Đối tác' }, { key: 'date', label: 'Ngày', type: 'date' }, { key: 'currency', label: 'Tiền tệ' }, { key: 'openForeign', label: 'Số dư ngoại tệ' }, { key: 'bookRate', label: 'Tỷ giá ghi sổ' }, { key: 'openVnd', label: 'Số dư VND theo sổ', type: 'money' }, { key: 'closingRate', label: 'Tỷ giá cuối kỳ' }, { key: 'revaluedVnd', label: 'VND đánh giá lại', type: 'money' }, { key: 'diff', label: 'Lãi (+) / lỗ (−)', type: 'money' }],
      rows: r.rows.map((x) => ({ ...x, kind: x.kind === 'INVOICE' ? 'Hoá đơn còn phải thu' : 'Tiền thu chưa cấn trừ' })),
      totals: { kind: 'Cộng', diff: r.rows.reduce((a, x) => a + (x.diff ?? 0n), 0n) },
    } }, u.username);
    await this.audit.log(this.prisma as unknown as Tx, { actor: u.username, action: 'ar.fx_revaluation_export', entity: 'ar_invoice', entityId: r.asOf, after: { rows: r.rows.length } });
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', attachment(exportFilename('DANH_GIA_LAI_TY_GIA', null, r.asOf)));
    res.send(buf);
  }

  private period(from?: string, to?: string) {
    if (!from || !to || !DATE.test(from) || !DATE.test(to) || from > to) throw new BadRequestException('Cần from, to dạng YYYY-MM-DD, from ≤ to');
    return [from as IsoDate, to as IsoDate] as const;
  }
  @Get('ar/statement')
  @Allow(VIEW, 'any')
  statement(@Query('agentId', ParseUUIDPipe) agentId: string, @Query('from') from?: string, @Query('to') to?: string) {
    const [f, t] = this.period(from, to);
    return this.ar.statement(agentId, f, t);
  }
  @Get('ar/statement.xlsx')
  @Allow(VIEW, 'any')
  async statementXlsx(@Query('agentId', ParseUUIDPipe) agentId: string, @Query('from') from: string | undefined, @Query('to') to: string | undefined, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const [f, t] = this.period(from, to);
    const s = await this.ar.statement(agentId, f, t);
    const buf = await this.ex.xlsxBuffer({ module: `SAO_KE_${s.agent.code}`, title: `Sao kê công nợ ${s.agent.name}`, date: t, table: {
      title: `Sao kê công nợ ${s.agent.name}`,
      subtitle: `Từ ${fmtDate(f)} đến ${fmtDate(t)}${s.agent.taxCode ? ` · MST ${s.agent.taxCode}` : ''} · Số dư đầu kỳ ${Number(s.opening).toLocaleString('vi-VN')} VND`,
      columns: [{ key: 'date', label: 'Ngày', type: 'date' }, { key: 'no', label: 'Số chứng từ' }, { key: 'description', label: 'Diễn giải' }, { key: 'dueDate', label: 'Hạn thanh toán', type: 'date' }, { key: 'debit', label: 'Phát sinh nợ', type: 'money' }, { key: 'credit', label: 'Đã thu', type: 'money' }, { key: 'balance', label: 'Số dư', type: 'money' }],
      rows: s.lines,
      totals: { date: 'Cộng phát sinh', debit: s.totals.debit, credit: s.totals.credit, balance: s.closing },
    } }, u.username);
    await this.audit.log(this.prisma as unknown as Tx, { actor: u.username, action: 'ar.statement_export', entity: 'sales_agent', entityId: agentId, after: { from: f, to: t } });
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', attachment(exportFilename(`SAO_KE_${s.agent.code}`, null, t)));
    res.send(buf);
  }

  @Get('properties/:propertyId/city-ledger-queue')
  @Allow([...R.FRONT, Role.ACCOUNTANT], 'param:propertyId')
  queue(@Param('propertyId') pid: string, @Query('all') all?: string) {
    return this.ar.cityLedgerQueue(pid, all === '1');
  }
  @Post('properties/:propertyId/city-ledger-transfer')
  @Allow([...R.FRONT, Role.ACCOUNTANT], 'param:propertyId')
  @Perm('AR.TRANSFER')
  transfer(@Param('propertyId') pid: string, @Body() dto: TransferDto, @CurrentUser() u: AuthUser) {
    return this.ar.transfer(pid, dto, u);
  }
}
