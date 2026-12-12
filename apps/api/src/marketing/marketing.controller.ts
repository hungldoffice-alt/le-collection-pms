import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { CampaignDto, CampaignPatchDto, SpendDto } from './dto';
import { MarketingService } from './marketing.service';

const VIEW = [Role.MANAGER, Role.SALES, Role.ACCOUNTANT];
const EDIT = [Role.MANAGER, Role.SALES];

/** Phase 71: chiến dịch tiếp thị và lợi nhuận ròng theo kênh / chiến dịch */
@Controller('marketing')
export class MarketingController {
  constructor(private readonly svc: MarketingService) {}

  @Allow(VIEW, 'any')
  @Get('campaigns')
  list(@CurrentUser() u: AuthUser) {
    return this.svc.campaigns(u);
  }

  @Allow(EDIT, 'any')
  @Perm('SM.CAMPAIGN')
  @Post('campaigns')
  create(@CurrentUser() u: AuthUser, @Body() dto: CampaignDto) {
    return this.svc.create(u, dto);
  }

  @Allow(EDIT, 'any')
  @Perm('SM.CAMPAIGN')
  @Patch('campaigns/:id')
  patch(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CampaignPatchDto) {
    return this.svc.patch(u, id, dto);
  }

  @Allow(VIEW, 'any')
  @Get('campaigns/:id/spends')
  spends(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.spends(u, id);
  }

  @Allow(EDIT, 'any')
  @Perm('SM.CAMPAIGN')
  @HttpCode(200)
  @Post('campaigns/:id/spends')
  addSpend(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SpendDto) {
    return this.svc.addSpend(u, id, dto);
  }

  @Allow(VIEW, 'any')
  @Get('roi')
  roi(@CurrentUser() u: AuthUser, @Query('from') from: string, @Query('to') to: string, @Query('propertyId') propertyId?: string) {
    return this.svc.roiReport(u, { from: String(from ?? ''), to: String(to ?? ''), propertyId: propertyId || undefined });
  }
}
