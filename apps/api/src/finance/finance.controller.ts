import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { InterCompanyDto, LeaseDto, UtilityReadingDto } from './dto';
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
