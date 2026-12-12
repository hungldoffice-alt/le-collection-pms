import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common';
import { Role } from '@lc/db';
import { fmtDate } from '@lc/shared';
import type { Response } from 'express';
import { ExportService } from '../common/export.service';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Public, R, Sensitive, Perm } from '../auth/decorators';
import { AdjustDto, BuyerDto, CompanyDto, EmailDto, ListQuery, ReplaceDto, SeriesDto } from './dto';
import { EInvoiceService } from './einvoice.service';


/** Hoá đơn điện tử khởi tạo từ máy tính tiền */
@Controller()
export class EInvoiceController {
  constructor(private readonly e: EInvoiceService, private readonly ex: ExportService) {}

  // ---- khách tra cứu (không đăng nhập)
  @Public()
  @Get('invoice-lookup/:code')
  lookup(@Param('code') code: string) {
    return this.e.publicView(code.toUpperCase());
  }

  // ---- tiêu đề bản in / file tải về (mọi nhân viên): tên công ty, MST, địa chỉ, cơ sở. Không có tài khoản ngân hàng.
  @Allow([Role.MANAGER, Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.HOUSEKEEPING, Role.SPA, Role.FNB, Role.SALES, Role.STOREKEEPER, Role.HR, Role.VIEWER], 'any')
  @Get('print-header')
  printHeader(@Query('propertyId') propertyId?: string) {
    return this.e.printHeader(propertyId || null);
  }

  // ---- người bán, ký hiệu
  @Allow([...R.CASHIER], 'any')
  @Get('company')
  company() {
    return this.e.company();
  }

  @Allow(R.ADMIN, 'any')
  @Put('company')
  @Perm('SYS.CONFIG.COMPANY')
  saveCompany(@Body() dto: CompanyDto, @CurrentUser() u: AuthUser) {
    return this.e.saveCompany(dto, u);
  }

  @Allow(R.FINANCE, 'any')
  @Get('einvoice-series')
  series() {
    return this.e.series();
  }

  @Allow(R.FINANCE, 'param:propertyId')
  @Put('properties/:propertyId/einvoice-series')
  @Perm('SYS.CONFIG.COMPANY')
  saveSeries(@Param('propertyId') propertyId: string, @Body() dto: SeriesDto, @CurrentUser() u: AuthUser) {
    return this.e.saveSeries(propertyId, dto, u);
  }

  // ---- lập hoá đơn
  @Allow(R.CASHIER, 'folio')
  @Get('folios/:id/einvoice-preview')
  preview(@Param('id', ParseUUIDPipe) id: string) {
    return this.e.preview(id);
  }

  @Allow(R.CASHIER, 'folio')
  @Post('folios/:id/einvoice')
  @Perm('CH.EINVOICE')
  issue(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BuyerDto, @CurrentUser() u: AuthUser) {
    return this.e.issue(id, dto, u);
  }

  @Allow(R.CASHIER, 'param:propertyId')
  @Get('properties/:propertyId/einvoices/pending')
  pending(@Param('propertyId') propertyId: string) {
    return this.e.pending(propertyId);
  }

  @Allow([...R.CASHIER], 'param:propertyId')
  @Get('properties/:propertyId/einvoices')
  list(@Param('propertyId') propertyId: string, @Query() q: ListQuery) {
    return this.e.list(propertyId, q.from, q.to, q.status);
  }

  @Allow(R.FINANCE, 'param:propertyId')
  @Get('properties/:propertyId/einvoices.csv')
  async csv(@Param('propertyId') propertyId: string, @Query() q: ListQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const rows = await this.e.csvRows(propertyId, q.from, q.to);
    return this.ex.send(res, u, q.format, { module: 'HOA_DON_BAN_RA', propertyId, title: 'Bảng kê hoá đơn bán ra', subtitle: `Từ ${fmtDate(q.from)} đến ${fmtDate(q.to)}`, date: q.to, grid: rows, csvName: `HOA_DON_BAN_RA_${propertyId}_${q.from}_${q.to}.csv` });
  }

  /** Phase 93: hoá đơn chưa có mã CQT quá hạn trong ngày (chậm, lỗi, sang ngày) */
  @Allow(R.CASHIER, 'param:propertyId')
  @Get('properties/:propertyId/einvoices/late')
  late(@Param('propertyId') propertyId: string) {
    return this.e.slaIssues(propertyId);
  }

  /** Quản lý chạy ngay tác vụ tự xuất và gửi (bình thường chạy mỗi 5 phút) */
  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId')
  @Post('properties/:propertyId/einvoices/run')
  @HttpCode(200)
  @Perm('CH.EINVOICE')
  run(@Param('propertyId') propertyId: string) {
    return this.e.run(new Date(), propertyId);
  }

  @Sensitive()
  @Allow(R.CASHIER, 'einvoice')
  @Get('einvoices/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.e.get(id);
  }

  /** Phase 93: bản XML đã gửi nhà cung cấp / cơ quan thuế (nguyên văn, sha256) */
  @Allow(R.FINANCE, 'einvoice')
  @Get('einvoices/:id/xml')
  xml(@Param('id', ParseUUIDPipe) id: string) {
    return this.e.xmlArchives(id);
  }

  @Allow(R.CASHIER, 'einvoice')
  @Post('einvoices/:id/retry')
  @HttpCode(200)
  @Perm('CH.EINVOICE')
  retry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.e.retry(id, u);
  }

  /** Gửi (lại) hoá đơn cho khách qua email */
  @Allow(R.CASHIER, 'einvoice')
  @Post('einvoices/:id/email')
  @HttpCode(200)
  @Perm('CH.EINVOICE')
  email(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EmailDto, @CurrentUser() u: AuthUser) {
    return this.e.sendEmail(id, dto.to, u);
  }

  /** Thay thế: lễ tân làm được (khách xin thêm thông tin công ty sau khi đã xuất cho người tiêu dùng) */
  @Allow(R.CASHIER, 'einvoice')
  @Post('einvoices/:id/replace')
  @Perm('CH.EINVOICE.ADJUST')
  replace(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplaceDto, @CurrentUser() u: AuthUser) {
    return this.e.replace(id, dto, u);
  }

  /** Điều chỉnh số tiền: chỉ kế toán, quản lý */
  @Allow(R.FINANCE, 'einvoice')
  @Post('einvoices/:id/adjust')
  @Perm('CH.EINVOICE.ADJUST')
  adjust(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdjustDto, @CurrentUser() u: AuthUser) {
    return this.e.adjust(id, dto, u);
  }
}
