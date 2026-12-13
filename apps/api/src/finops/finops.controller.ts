import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ExportService } from '../common/export.service';
import { FinopsCostDto, FinopsMonthQuery, FinopsVoidDto } from './dto';
import { FinopsService, StorageTierService } from './finops.service';

/** Phase 144: chi phí hạ tầng mỗi phòng, vòng đời lưu trữ tệp. Quyền SYS.FINOPS (mặc định chỉ quản trị hệ thống). */
@Controller('finops')
export class FinopsController {
  constructor(
    private readonly svc: FinopsService,
    private readonly tier: StorageTierService,
    private readonly ex: ExportService,
  ) {}

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any') @Perm('SYS.FINOPS') @Get()
  overview(@Query() q: FinopsMonthQuery) {
    return this.svc.overview(q.month);
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any') @Perm('SYS.FINOPS') @Get('export')
  async export(@Query() q: FinopsMonthQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const month = q.month ?? new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
    return this.ex.send(res, u, q.format, { module: 'CHI_PHI_HA_TANG', title: 'Chi phí hạ tầng theo cơ sở', subtitle: `Tháng ${month.slice(5)}/${month.slice(0, 4)}`, date: `${month}-01`, grid: await this.svc.grid(month) });
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any') @Perm('SYS.FINOPS') @Post('costs')
  createCost(@Body() dto: FinopsCostDto, @CurrentUser() u: AuthUser) {
    return this.svc.createCost(dto, u);
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any') @Perm('SYS.FINOPS') @Post('costs/:id/void') @HttpCode(200)
  voidCost(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FinopsVoidDto, @CurrentUser() u: AuthUser) {
    return this.svc.voidCost(id, dto.reason, u);
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any') @Perm('SYS.FINOPS') @Post('snapshots/:month') @HttpCode(200)
  snapshot(@Param('month') month: string, @CurrentUser() u: AuthUser) {
    return this.svc.snapshot(month, u);
  }

  /** Chạy ngay một lượt nén ảnh cũ / chuyển kho lạnh (tác vụ nền chạy mỗi ngày) */
  @Allow([Role.MANAGER], 'any') @Perm('SYS.FINOPS') @Post('storage-tier/run') @HttpCode(200)
  run(@CurrentUser() u: AuthUser) {
    return this.tier.run(u.username);
  }
}
