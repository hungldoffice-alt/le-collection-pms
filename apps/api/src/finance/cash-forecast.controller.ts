import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { IsOptional, Matches } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { CashForecastService } from './cash-forecast.service';

class ReserveDto {
  /** VND; null = bỏ mức tối thiểu */
  @IsOptional() @Matches(/^\d{1,15}$/) amount!: string | null;
}

const FIN: Role[] = [Role.ACCOUNTANT, Role.MANAGER];

/** Phase 63: dự báo dòng tiền 13 tuần */
@Controller()
export class CashForecastController {
  constructor(private readonly cf: CashForecastService) {}

  @Allow(FIN, 'any')
  @Perm('FIN.CASHFLOW')
  @Get('finance/cash-forecast')
  forecast(@CurrentUser() u: AuthUser, @Query('asOf') asOf?: string) {
    return this.cf.forecast(u, asOf);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('FIN.CASHFLOW')
  @HttpCode(200)
  @Put('properties/:propertyId/cash-reserve')
  setProperty(@Param('propertyId') pid: string, @Body() dto: ReserveDto, @CurrentUser() u: AuthUser) {
    return this.cf.setReserve({ propertyId: pid }, dto.amount ?? null, u);
  }

  /** Mức tối thiểu của pháp nhân: chỉ quản trị chuỗi (không khai @Allow) */
  @HttpCode(200)
  @Put('config/organizations/:id/cash-reserve')
  setOrg(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReserveDto, @CurrentUser() u: AuthUser) {
    return this.cf.setReserve({ organizationId: id }, dto.amount ?? null, u);
  }
}
