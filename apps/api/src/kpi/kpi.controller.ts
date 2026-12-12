import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ExportService } from '../common/export.service';
import { KpiService } from './kpi.service';

const KPI_ROLES = [Role.MANAGER, Role.HR];
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export class KpiMonthDto {
  @Matches(MONTH) month: string;
}
export class KpiVoidDto {
  @IsString() @MinLength(10) @MaxLength(300) reason: string;
}

@Controller()
export class KpiController {
  constructor(private readonly kpi: KpiService, private readonly ex: ExportService) {}

  /** Bảng KPI tháng theo nhân viên của cơ sở (tính trực tiếp từ số liệu, kèm trạng thái đã chốt) */
  @Get('properties/:propertyId/kpi')
  @Allow(KPI_ROLES, 'param:propertyId')
  @Perm('HR.KPI')
  get(@Param('propertyId') pid: string, @Query('month') month: string) {
    return this.kpi.compute(pid, month);
  }

  @Get('properties/:propertyId/kpi/export')
  @Allow(KPI_ROLES, 'param:propertyId')
  @Perm('HR.KPI')
  async export(@Param('propertyId') pid: string, @Query('month') month: string, @Query('format') format: string | undefined, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const c = await this.kpi.compute(pid, month);
    const grid: unknown[][] = [
      ['Bộ phận', 'Tài khoản', 'Họ tên', 'Mã NV', 'Chỉ tiêu', 'Kết quả', 'Mục tiêu', 'Điểm chỉ tiêu', 'Trọng số', 'Điểm tổng', 'Đã chốt'],
      ...c.rows.flatMap((r) => r.metrics.map((m) => [r.departmentLabel, r.username, r.fullName ?? '', r.employeeCode ?? '', m.label, m.value ?? '', m.target, m.score ?? '', m.weight, r.score, r.frozen ? 'Có' : ''])),
    ];
    return this.ex.send(res, u, format, { module: `KPI_${month.replace('-', '')}`, propertyId: pid, title: `Bảng KPI tháng ${month.split('-').reverse().join('/')}`, grid, csvName: `KPI_${pid}_${month}.csv` });
  }

  @Post('properties/:propertyId/kpi/freeze')
  @Allow(KPI_ROLES, 'param:propertyId')
  @Perm('HR.KPI')
  freeze(@Param('propertyId') pid: string, @Body() dto: KpiMonthDto, @CurrentUser() u: AuthUser) {
    return this.kpi.freeze(pid, dto.month, u);
  }

  @Post('kpi-scorecards/:id/void')
  @Allow([Role.MANAGER], 'any')
  @Perm('HR.KPI')
  void(@Param('id', ParseUUIDPipe) id: string, @Body() dto: KpiVoidDto, @CurrentUser() u: AuthUser) {
    return this.kpi.void(id, dto.reason, u);
  }
}
