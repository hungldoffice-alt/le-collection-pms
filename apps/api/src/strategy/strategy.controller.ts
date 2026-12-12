import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import { Role } from '@lc/db';
import type { Response } from 'express';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ExportService } from '../common/export.service';
import { BrandFeeService } from './brand-fee.service';
import { BrandFeeRuleDto, FeasibilityDto, MonthQuery } from './dto';
import { FeasibilityService } from './feasibility.service';

const FIN: Role[] = [Role.MANAGER, Role.ACCOUNTANT];
const chainOnly = (u: AuthUser) => {
  if (!u.roles.some((r) => r.propertyId === null && (r.role === Role.ADMIN || FIN.includes(r.role as Role)))) throw new ForbiddenException('Phí thương hiệu toàn chuỗi chỉ dành cho kế toán, quản lý toàn chuỗi');
};

/** Phase 77 (mô phỏng mở cơ sở mới) và Phase 78 (phí thương hiệu / quản lý) */
@Controller()
export class StrategyController {
  constructor(private readonly feas: FeasibilityService, private readonly fees: BrandFeeService, private readonly ex: ExportService) {}

  @Allow(FIN, 'any')
  @Perm('FIN.FEASIBILITY')
  @Get('strategy/benchmarks')
  benchmarks(@CurrentUser() u: AuthUser) {
    return this.feas.benchmarks(u);
  }

  @Allow(FIN, 'any')
  @Perm('FIN.FEASIBILITY')
  @HttpCode(200)
  @Post('strategy/feasibility')
  simulate(@Body() dto: FeasibilityDto, @CurrentUser() u: AuthUser) {
    return this.feas.simulate(dto, u);
  }

  // Phí thương hiệu: dữ liệu toàn chuỗi, chỉ tài khoản toàn chuỗi (kiểm trong chainOnly)
  @Allow(FIN, 'any')
  @Perm('GL.BRANDFEE')
  @Get('brand-fees/rules')
  rules(@CurrentUser() u: AuthUser) {
    chainOnly(u);
    return this.fees.rules();
  }

  @Allow(FIN, 'any')
  @Perm('GL.BRANDFEE')
  @Put('brand-fees/rules/:propertyId')
  setRule(@Param('propertyId') pid: string, @Body() dto: BrandFeeRuleDto, @CurrentUser() u: AuthUser) {
    chainOnly(u);
    return this.fees.setRule(pid, dto, u);
  }

  @Allow(FIN, 'any')
  @Perm('GL.BRANDFEE')
  @Get('brand-fees/preview')
  preview(@Query() q: MonthQuery, @CurrentUser() u: AuthUser) {
    chainOnly(u);
    return this.fees.preview(q.month);
  }

  @Allow(FIN, 'any')
  @Perm('GL.BRANDFEE')
  @Get('brand-fees/statements')
  async statements(@Query() q: MonthQuery, @CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response) {
    chainOnly(u);
    const rows = await this.fees.statements(q.month);
    if (!q.format) return rows;
    return this.ex.send(res, u, q.format, {
      module: 'PHI_THUONG_HIEU', title: `Bảng kê phí thương hiệu, quản lý tháng ${q.month.slice(5)}/${q.month.slice(0, 4)}`, date: `${q.month}-01`,
      table: {
        title: 'Bảng kê phí thương hiệu, quản lý',
        columns: [{ key: 'propertyId', label: 'Cơ sở' }, { key: 'keys', label: 'Số phòng' }, { key: 'roomRevenue', label: 'DT phòng thuần', type: 'money' }, { key: 'netRevenue', label: 'Tổng DT thuần', type: 'money' }, { key: 'royalty', label: 'Phí thương hiệu', type: 'money' }, { key: 'marketing', label: 'Quỹ tiếp thị', type: 'money' }, { key: 'tech', label: 'Công nghệ', type: 'money' }, { key: 'mgmt', label: 'Phí quản lý', type: 'money' }, { key: 'total', label: 'Cộng', type: 'money' }],
        rows: rows.map((r) => ({ ...r })),
      },
    });
  }
}
