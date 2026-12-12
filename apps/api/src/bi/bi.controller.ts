import { Body, Controller, Get, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { fmtDate } from '@lc/shared';
import { ExportService } from '../common/export.service';
import { BiExplorerService } from './explorer.service';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BiService } from './bi.service';
import { BriefingService } from './briefing.service';
import { BriefingQuery, ExplorerQueryDto, RevenueTargetDto, TargetQuery } from './dto';

/** Phase 48: bảng điều hành toàn chuỗi (OTB, TRevPAR, tiền thu trong ngày); Phase 99: bản tin sáng, chỉ tiêu doanh thu */
@Controller()
export class BiController {
  constructor(private readonly bi: BiService, private readonly briefing: BriefingService, private readonly explorer: BiExplorerService, private readonly ex: ExportService) {}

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

  /** Phase 128: drill-down chuỗi → pháp nhân → cơ sở → trung tâm lợi nhuận → kênh, giao dịch chỉ đọc, không dữ liệu khách */
  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any')
  @Perm('BI.EXPLORE')
  @Get('bi/explorer')
  explore(@CurrentUser() u: AuthUser, @Query() q: ExplorerQueryDto) {
    return this.explorer.drill(u, q);
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any')
  @Perm('BI.EXPLORE')
  @Get('bi/explorer/export')
  async exploreExport(@CurrentUser() u: AuthUser, @Query() q: ExplorerQueryDto, @Res() res: Response) {
    const d = await this.explorer.drill(u, q);
    const grid: unknown[][] = [[d.levelLabel, 'Doanh thu thuần', 'Doanh thu nội bộ', 'Loại trừ nội bộ', 'Cộng', 'Tỷ trọng (%)', 'Đêm phòng', 'ADR']];
    for (const r of d.rows) grid.push([r.label, r.revenue, r.internalRevenue, r.eliminated, r.total, r.sharePct ?? '', r.roomNights || '', r.adr ?? '']);
    grid.push(['Cộng', '', '', d.totals.internalEliminated, d.totals.total, '', d.totals.roomNights || '', '']);
    return this.ex.send(res, u, q.format, { module: 'BI_DRILLDOWN', propertyId: q.propertyId ?? null, title: `Bảng điều hành nhiều chiều: ${d.breadcrumbs.map((b) => b.label).join(' › ')} › theo ${d.levelLabel.toLowerCase()}`, subtitle: `Từ ${fmtDate(q.from)} đến ${fmtDate(q.to)} · số tổng hợp, không dữ liệu khách`, date: q.to, grid });
  }
}
