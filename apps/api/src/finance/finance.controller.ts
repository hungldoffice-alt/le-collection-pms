import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AckUtilityAlertDto, DepositRefundDto, InterCompanyDto, LeaseAccrueDto, LeaseDto, LeaseTermsDto, UtilityReadingDto } from './dto';
import { LeaseAccrualService } from './lease-accrual.service';
import { FinanceService } from './finance.service';

const FIN = [Role.ACCOUNTANT, Role.MANAGER];
const today = () => new Date().toISOString().slice(0, 10) as IsoDate;

/** Phase 26: thuê mặt bằng, điện nước, phân bổ nội bộ */
@Controller()
export class FinanceController {
  constructor(private readonly fin: FinanceService, private readonly accr: LeaseAccrualService) {}

  @Allow(FIN, 'param:propertyId')
  @Get('properties/:propertyId/leases')
  leases(@Param('propertyId') pid: string, @Query('asOf') asOf?: string) {
    return this.fin.leases(pid, (asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : today()) as IsoDate);
  }

  @Allow(FIN, 'param:propertyId')
  @Perm('GL.LEASE')
  @Post('properties/:propertyId/leases')
  addLease(@Param('propertyId') pid: string, @Body() dto: LeaseDto, @CurrentUser() u: AuthUser) {
    return this.fin.addLease(pid, dto, u);
  }

  /** Phase 127: sửa điều khoản tính tiền thuê (phụ lục) */
  @Allow(FIN, 'any')
  @Perm('GL.LEASE')
  @Patch('leases/:id/terms')
  async leaseTerms(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LeaseTermsDto, @CurrentUser() u: AuthUser) {
    await this.fin.assertLeasePerm(id, u);
    return this.accr.updateTerms(id, dto, u);
  }

  @Allow(FIN, 'any')
  @Perm('GL.LEASE')
  @Post('leases/:id/deposit-refund')
  async depositRefund(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DepositRefundDto, @CurrentUser() u: AuthUser) {
    await this.fin.assertLeasePerm(id, u);
    return this.accr.refundDeposit(id, dto, u);
  }

  @Allow(FIN, 'param:propertyId')
  @Get('properties/:propertyId/lease-accruals')
  accruals(@Param('propertyId') pid: string, @Query('from') from?: string, @Query('to') to?: string) {
    const ok = (m?: string) => (m && /^\d{4}-\d{2}$/.test(m) ? m : undefined);
    return this.accr.list(pid, ok(from), ok(to));
  }

  @Allow(FIN, 'param:propertyId')
  @Get('properties/:propertyId/lease-accruals/preview')
  accrualPreview(@Param('propertyId') pid: string, @Query() q: LeaseAccrueDto) {
    return this.accr.preview(pid, q.month);
  }

  /** Trích trước tiền thuê tháng đã kết thúc cho mọi hợp đồng của cơ sở (Nợ 6427 / Có 335) */
  @Allow(FIN, 'param:propertyId')
  @Perm('GL.LEASE')
  @Post('properties/:propertyId/lease-accruals')
  accrue(@Param('propertyId') pid: string, @Body() dto: LeaseAccrueDto, @CurrentUser() u: AuthUser) {
    return this.accr.accrue(pid, dto.month, u);
  }

  @Allow([...FIN, Role.HOUSEKEEPING], 'param:propertyId')
  @Get('properties/:propertyId/utility-readings')
  readings(@Param('propertyId') pid: string, @Query('meter') meter?: string) {
    return this.fin.readings(pid, meter);
  }

  @Allow([...FIN, Role.HOUSEKEEPING], 'param:propertyId')
  @Get('properties/:propertyId/utility-alerts')
  utilityAlerts(@Param('propertyId') pid: string, @Query('all') all?: string) {
    return this.fin.utilityAlerts(pid, all === '1' || all === 'true');
  }

  @Allow([...FIN, Role.HOUSEKEEPING], 'any')
  @Perm('HK.UTILITY.ALERT')
  @HttpCode(200)
  @Post('utility-alerts/:id/ack')
  ackUtilityAlert(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AckUtilityAlertDto, @CurrentUser() u: AuthUser) {
    return this.fin.ackUtilityAlert(id, dto.note, u);
  }

  @Allow(FIN, 'param:propertyId')
  @Perm('GL.LEASE')
  @Post('properties/:propertyId/utility-readings')
  addReading(@Param('propertyId') pid: string, @Body() dto: UtilityReadingDto, @CurrentUser() u: AuthUser) {
    return this.fin.addReading(pid, dto, u);
  }

  @Allow(FIN, 'any')
  @Perm('GL.LEASE')
  @Post('intercompany-charges')
  interCompany(@Body() dto: InterCompanyDto, @CurrentUser() u: AuthUser) {
    return this.fin.interCompany(dto, u);
  }
}
