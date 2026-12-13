import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { FocGrantDto, FocRevokeDto, ProductionYearQuery, RebateAccrueDto, WholesaleTermsDto } from './wholesale.dto';
import { WholesaleService } from './wholesale.service';

const SALES = [Role.SALES, Role.MANAGER];
const VIEW = [Role.SALES, Role.MANAGER, Role.ACCOUNTANT, Role.FRONT_OFFICE];

/** Phase 106: điều khoản đoàn (FOC) và thưởng sản lượng của hợp đồng đại lý */
@Controller()
export class WholesaleController {
  constructor(private readonly svc: WholesaleService) {}

  @Allow(SALES, 'contract')
  @Put('contracts/:id/wholesale-terms')
  @Perm('SM.CONTRACT')
  setTerms(@Param('id', ParseUUIDPipe) id: string, @Body() dto: WholesaleTermsDto, @CurrentUser() u: AuthUser) {
    return this.svc.setTerms(id, dto, u);
  }

  @Allow(VIEW, 'contract')
  @Get('contracts/:id/production')
  production(@Param('id', ParseUUIDPipe) id: string, @Query() q: ProductionYearQuery) {
    return this.svc.production(id, q.year);
  }

  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'contract')
  @Post('contracts/:id/rebate-accruals')
  @Perm('SM.REBATE')
  accrue(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RebateAccrueDto, @CurrentUser() u: AuthUser) {
    return this.svc.accrue(id, dto.period, u);
  }

  @Allow(VIEW, 'event')
  @Get('events/:id/foc')
  focStatus(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.focStatus(id);
  }

  @Allow(SALES, 'event')
  @Post('events/:id/foc')
  @Perm('SM.GROUP.FOC')
  grant(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FocGrantDto, @CurrentUser() u: AuthUser) {
    return this.svc.grantFoc(id, dto, u);
  }

  @Allow(SALES, 'event')
  @Post('events/:id/foc/:grantId/revoke')
  @HttpCode(200)
  @Perm('SM.GROUP.FOC')
  revoke(@Param('id', ParseUUIDPipe) id: string, @Param('grantId', ParseUUIDPipe) grantId: string, @Body() dto: FocRevokeDto, @CurrentUser() u: AuthUser) {
    return this.svc.revokeFoc(id, grantId, dto.reason, u);
  }
}
