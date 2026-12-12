import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AckUtilityAlertDto, InterCompanyDto, LeaseDto, UtilityReadingDto } from './dto';
import { FinanceService } from './finance.service';

const FIN = [Role.ACCOUNTANT, Role.MANAGER];
const today = () => new Date().toISOString().slice(0, 10) as IsoDate;

/** Phase 26: thuê mặt bằng, điện nước, phân bổ nội bộ */
@Controller()
export class FinanceController {
  constructor(private readonly fin: FinanceService) {}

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
