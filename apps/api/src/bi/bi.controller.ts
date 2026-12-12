import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BiService } from './bi.service';
import { BriefingService } from './briefing.service';
import { BriefingQuery, RevenueTargetDto, TargetQuery } from './dto';

/** Phase 48: bảng điều hành toàn chuỗi (OTB, TRevPAR, tiền thu trong ngày); Phase 99: bản tin sáng, chỉ tiêu doanh thu */
@Controller()
export class BiController {
  constructor(private readonly bi: BiService, private readonly briefing: BriefingService) {}

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any')
  @Get('bi/executive')
  executive(@CurrentUser() u: AuthUser, @Query('asOf') asOf?: string) {
    return this.bi.executive(u, asOf);
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any')
  @Perm('BI.BRIEFING')
  @Get('bi/morning-briefing')
  async morningBriefing(@CurrentUser() u: AuthUser, @Query() q: BriefingQuery) {
    const b = await this.briefing.forUser(u, q.date);
    return { ...b, text: this.briefing.toText(b) };
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any')
  @Perm('BI.BRIEFING')
  @Get('bi/revenue-targets')
  targets(@CurrentUser() u: AuthUser, @Query() q: TargetQuery) {
    return this.briefing.targets(u, q.year);
  }

  @Allow([Role.MANAGER], 'body:propertyId')
  @Perm('BI.BRIEFING')
  @Put('bi/revenue-targets')
  setTarget(@CurrentUser() u: AuthUser, @Body() dto: RevenueTargetDto) {
    return this.briefing.setTarget(u, dto.propertyId, dto.month, BigInt(dto.amount));
  }
}
