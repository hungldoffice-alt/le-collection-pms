import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { ReportScheduleDto, ReportSchedulesService, UpdateReportScheduleDto } from './report-schedules.service';

const ANY: Role[] = [Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER, Role.SALES];

/** Lịch gửi báo cáo của chính người đăng nhập. Quyền từng báo cáo kiểm khi đặt lịch và mỗi lần gửi. */
@Controller('me/report-schedules')
export class ReportSchedulesController {
  constructor(private readonly svc: ReportSchedulesService) {}

  @Get()
  @Allow(ANY, 'any')
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u);
  }

  @Post()
  @Allow(ANY, 'any')
  create(@Body() d: ReportScheduleDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(u, d);
  }

  @Patch(':id')
  @Allow(ANY, 'any')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() d: UpdateReportScheduleDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(u, id, d);
  }

  @Delete(':id')
  @Allow(ANY, 'any')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.remove(u, id);
  }

  @Post(':id/send')
  @Allow(ANY, 'any')
  send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.sendNow(u, id);
  }
}
