import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AR_ROLES } from './ar.service';
import { DunningService } from './dunning.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CreditOverrideDto {
  @Matches(DATE) until: string;
  @IsString() @MinLength(10) @MaxLength(300) reason: string;
}

@Controller()
export class DunningController {
  constructor(private readonly dunning: DunningService) {}

  /** Tuổi nợ theo pháp nhân, cơ sở, đối tác (0–30, 31–60, 61–90, trên 90 ngày quá hạn) */
  @Get('ar/aging')
  @Allow([...AR_ROLES, Role.SALES, Role.EXTERNAL_AUDITOR], 'any')
  aging(@Query('asOf') asOf?: string, @Query('propertyId') propertyId?: string) {
    return this.dunning.aging(asOf && DATE.test(asOf) ? asOf : undefined, propertyId || undefined);
  }

  /** Đối tác quá hạn, khoá tín dụng, lịch sử nhắc nợ */
  @Get('ar/credit-holds')
  @Allow([...AR_ROLES, Role.SALES], 'any')
  holds(@Query('asOf') asOf?: string) {
    return this.dunning.holds(asOf && DATE.test(asOf) ? asOf : undefined);
  }

  /** Chạy nhắc nợ ngay (bình thường chạy tự động) */
  @Post('ar/dunning/run')
  @Allow(AR_ROLES, 'any')
  @Perm('AR.DUNNING')
  run(@Body() body: { asOf?: string }, @CurrentUser() u: AuthUser) {
    return this.dunning.run(body?.asOf && DATE.test(body.asOf) ? body.asOf : undefined, u.username);
  }

  /** Quản trị hệ thống cho tạm vượt khoá tín dụng */
  @Post('ar/accounts/:id/credit-override')
  @Allow([Role.ADMIN], 'any')
  @Perm('AR.CREDIT.OVERRIDE')
  override(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreditOverrideDto, @CurrentUser() u: AuthUser) {
    return this.dunning.override(id, dto, u);
  }
  @Delete('ar/accounts/:id/credit-override')
  @Allow([Role.ADMIN], 'any')
  @Perm('AR.CREDIT.OVERRIDE')
  endOverride(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.dunning.endOverride(id, u);
  }
}
