import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ExportService } from '../common/export.service';
import { AffiliateCommissionQuery, AffiliateDto, AffiliatePayoutDto, AffiliateUpdateDto, VoidCommissionDto, WithholdingQuery } from './dto';
import { AffiliatesService } from './affiliates.service';

const SEE = [Role.SALES, Role.MANAGER, Role.ACCOUNTANT];
const PAY = [Role.ACCOUNTANT, Role.MANAGER];

/** Phase 134: cộng tác viên giới thiệu khách, hoa hồng chờ / đủ điều kiện, chi và khấu trừ TNCN */
@Controller()
export class AffiliatesController {
  constructor(private readonly svc: AffiliatesService, private readonly ex: ExportService) {}

  @Allow(SEE, 'any') @Get('affiliates')
  list(@Query('propertyId') pid: string | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.list(u, pid || undefined);
  }

  @Allow([Role.SALES, Role.MANAGER], 'any') @Post('affiliates')
  create(@Body() dto: AffiliateDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(dto, u);
  }

  @Allow([Role.SALES, Role.MANAGER], 'any') @Patch('affiliates/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AffiliateUpdateDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, dto, u);
  }

  @Allow(SEE, 'param:propertyId') @Perm('SM.AFFILIATE|SM.COMMISSION') @Get('properties/:propertyId/affiliate-commissions')
  commissions(@Param('propertyId') pid: string, @Query() q: AffiliateCommissionQuery) {
    return this.svc.commissions(pid, q);
  }

  @Allow(PAY, 'param:propertyId') @Perm('SM.COMMISSION') @Post('properties/:propertyId/affiliate-commissions/evaluate') @HttpCode(200)
  evaluate(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.svc.evaluate(pid, u.username);
  }

  @Allow(PAY, 'any') @Post('affiliate-commissions/:id/void') @HttpCode(200)
  voidCommission(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidCommissionDto, @CurrentUser() u: AuthUser) {
    return this.svc.voidCommission(id, dto.reason, u);
  }

  @Allow(PAY, 'param:propertyId') @Perm('SM.COMMISSION') @Post('properties/:propertyId/affiliates/:id/payout-preview') @HttpCode(200)
  preview(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AffiliatePayoutDto) {
    return this.svc.payoutPreview(id, pid, dto.commissionIds);
  }

  @Allow(PAY, 'param:propertyId') @Perm('SM.COMMISSION') @Post('properties/:propertyId/affiliates/:id/payouts')
  payout(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AffiliatePayoutDto, @CurrentUser() u: AuthUser) {
    return this.svc.payout(id, pid, dto, u);
  }

  @Allow(PAY, 'any') @Get('pit-withholdings')
  withholdings(@Query() q: WithholdingQuery, @CurrentUser() u: AuthUser) {
    return this.svc.withholdings(u, q.month, q.propertyId || undefined);
  }

  @Allow(PAY, 'any') @Get('pit-withholdings/export')
  async export(@Query() q: WithholdingQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.withholdingGrid(u, q.month, q.propertyId || undefined);
    const [y, m] = q.month.split('-');
    const last = new Date(Date.UTC(+y, +m, 0)).toISOString().slice(0, 10);
    return this.ex.send(res, u, q.format, { module: 'SO_KHAU_TRU_TNCN', propertyId: q.propertyId || null, title: 'Sổ khấu trừ thuế thu nhập cá nhân (hoa hồng cộng tác viên)', subtitle: `Tháng ${m}/${y}`, date: last, grid: f.grid });
  }
}
