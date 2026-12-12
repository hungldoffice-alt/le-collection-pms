import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { Role } from '@lc/db';
import { fmtDate } from '@lc/shared';
import type { Response } from 'express';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ExportService } from '../common/export.service';
import { AdvisoryDto, AdvisoryLinkDto, AdvisoryVoidDto, LossReportQuery } from './dto';
import { DisruptionService } from './disruption.service';

const REC: Role[] = [Role.FRONT_OFFICE, Role.MANAGER];
const LOSS: Role[] = [Role.ACCOUNTANT, Role.MANAGER];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Phase 120: bản tin gián đoạn và báo cáo thiệt hại gián đoạn kinh doanh */
@Controller()
export class DisruptionController {
  constructor(private readonly svc: DisruptionService, private readonly ex: ExportService) {}

  @Allow([...REC, Role.ACCOUNTANT], 'param:propertyId') @Get('properties/:propertyId/disruptions')
  list(@Param('propertyId') pid: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.list(pid, from && DATE.test(from) ? from : undefined, to && DATE.test(to) ? to : undefined);
  }

  @Allow(REC, 'param:propertyId') @Perm('BI.DISRUPTION') @Post('properties/:propertyId/disruptions')
  record(@Param('propertyId') pid: string, @Body() dto: AdvisoryDto, @CurrentUser() u: AuthUser) {
    return this.svc.record(pid, dto, u);
  }

  @Allow(REC, 'any') @Post('disruptions/:id/link')
  link(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdvisoryLinkDto, @CurrentUser() u: AuthUser) {
    return this.svc.link(id, dto, u);
  }

  @Allow([Role.MANAGER], 'any') @Post('disruptions/:id/verify')
  verify(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.verify(id, u);
  }

  @Allow(REC, 'any') @Post('disruptions/:id/void')
  void(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdvisoryVoidDto, @CurrentUser() u: AuthUser) {
    return this.svc.void(id, dto.reason, u);
  }

  @Allow(LOSS, 'param:propertyId') @Perm('BI.LOSS.REPORT') @Get('properties/:propertyId/business-interruption')
  report(@Param('propertyId') pid: string, @Query() q: LossReportQuery) {
    return this.svc.report(pid, q);
  }

  @Allow(LOSS, 'param:propertyId') @Perm('BI.LOSS.REPORT') @Get('properties/:propertyId/business-interruption/export')
  async export(@Param('propertyId') pid: string, @Query() q: LossReportQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.reportGrid(pid, q);
    return this.ex.send(res, u, q.format, { module: 'THIET_HAI_GIAN_DOAN', propertyId: pid, title: 'Báo cáo thiệt hại gián đoạn kinh doanh', subtitle: `Từ ${fmtDate(f.from)} đến ${fmtDate(f.to)}`, date: f.to, grid: f.grid, csvName: f.filename });
  }
}
