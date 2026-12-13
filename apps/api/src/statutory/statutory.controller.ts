import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { CompleteObligationDto, DueDateDto, ReasonDto, StatutoryProfileDto } from './dto';
import { StatutoryService } from './statutory.service';

const ROLES = [Role.ACCOUNTANT, Role.MANAGER];

/** Phase 129: lịch nộp thuế, BHXH, báo cáo tài chính của pháp nhân và giấy phép bắt buộc của cơ sở */
@Controller()
export class StatutoryController {
  constructor(private readonly svc: StatutoryService) {}

  @Allow(ROLES, 'any')
  @Perm('TAX.CALENDAR')
  @Get('statutory/calendar')
  calendar(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.calendar(u, from, to);
  }

  @Allow(ROLES, 'any')
  @Perm('TAX.CALENDAR')
  @Get('statutory/profiles')
  profiles(@CurrentUser() u: AuthUser) {
    return this.svc.profiles(u);
  }

  @Allow(ROLES, 'any')
  @Perm('TAX.CALENDAR')
  @Put('statutory/profiles/:entityKey')
  saveProfile(@Param('entityKey') key: string, @Body() dto: StatutoryProfileDto, @CurrentUser() u: AuthUser) {
    return this.svc.saveProfile(key, dto, u);
  }

  /** Sinh kỳ và nhắc ngay (tác vụ nền vẫn chạy vài lần mỗi ngày) */
  @Allow(ROLES, 'any')
  @Perm('TAX.CALENDAR')
  @Post('statutory/run')
  @HttpCode(200)
  run() {
    return this.svc.runCheck();
  }

  @Allow(ROLES, 'any')
  @Perm('TAX.CALENDAR')
  @Post('statutory-obligations/:id/complete')
  @HttpCode(200)
  complete(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CompleteObligationDto, @CurrentUser() u: AuthUser) {
    return this.svc.complete(id, dto, u);
  }

  @Allow(ROLES, 'any')
  @Perm('TAX.CALENDAR')
  @Post('statutory-obligations/:id/not-applicable')
  @HttpCode(200)
  notApplicable(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser) {
    return this.svc.notApplicable(id, dto.reason, u);
  }

  @Allow(ROLES, 'any')
  @Perm('TAX.CALENDAR')
  @Post('statutory-obligations/:id/due-date')
  @HttpCode(200)
  changeDue(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DueDateDto, @CurrentUser() u: AuthUser) {
    return this.svc.changeDue(id, dto, u);
  }

  @Allow(ROLES, 'any')
  @Perm('TAX.CALENDAR')
  @Post('statutory-alerts/:id/ack')
  @HttpCode(200)
  ack(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.ackAlert(id, u);
  }
}
