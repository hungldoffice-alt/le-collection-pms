/// <reference types="multer" />
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from '../auth/decorators';
import { ExportService } from '../common/export.service';
import { uploadInterceptor } from '../media/media.controller';
import { EnvLogQuery, HazardousDto, HazReturnedDto, HazTransferDto, HazVoidDto, PlantDto, ResolveExceedanceDto, WwLogDto } from './dto';
import { EnvironmentService } from './environment.service';

/** Kỹ thuật (chức danh ENG, vai trò buồng phòng) và quản lý; quyền HK.ENV kiểm ở từng việc theo cơ sở */
const ENV_ROLES: Role[] = [Role.MANAGER, Role.HOUSEKEEPING];

/** Phase 137: nước thải, chất thải nguy hại */
@Controller()
export class EnvironmentController {
  constructor(
    private readonly svc: EnvironmentService,
    private readonly ex: ExportService,
  ) {}

  @Allow(ENV_ROLES, 'param:propertyId') @Perm('HK.ENV') @Get('properties/:propertyId/environment')
  overview(@Param('propertyId') pid: string) {
    return this.svc.overview(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId') @Perm('HK.ENV') @Post('properties/:propertyId/wastewater-plants')
  createPlant(@Param('propertyId') pid: string, @Body() dto: PlantDto, @CurrentUser() u: AuthUser) {
    return this.svc.createPlant(pid, dto, u);
  }

  @Allow([Role.MANAGER], 'any') @Perm('HK.ENV') @Put('wastewater-plants/:id')
  updatePlant(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PlantDto, @CurrentUser() u: AuthUser) {
    return this.svc.updatePlant(id, dto, u);
  }

  @Allow(ENV_ROLES, 'any') @Perm('HK.ENV') @Post('wastewater-plants/:id/logs')
  log(@Param('id', ParseUUIDPipe) id: string, @Body() dto: WwLogDto, @CurrentUser() u: AuthUser) {
    return this.svc.recordLog(id, dto, u);
  }

  @Allow(ENV_ROLES, 'param:propertyId') @Perm('HK.ENV') @Get('properties/:propertyId/wastewater-logs/export')
  async exportLogs(@Param('propertyId') pid: string, @Query() q: EnvLogQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const month = q.month ?? new Date().toISOString().slice(0, 7);
    const f = await this.svc.logsGrid(pid, month);
    return this.ex.send(res, u, q.format, { module: 'NHAT_KY_NUOC_THAI', propertyId: pid, title: 'Sổ nhật ký vận hành trạm xử lý nước thải', subtitle: `Tháng ${month.slice(5)}/${month.slice(0, 4)}`, date: f.last, grid: f.grid });
  }

  @Allow(ENV_ROLES, 'any') @Perm('HK.ENV') @Post('env-exceedances/:id/resolve') @HttpCode(200)
  resolve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ResolveExceedanceDto, @CurrentUser() u: AuthUser) {
    return this.svc.resolveExceedance(id, dto.correctiveAction, u);
  }

  @Allow(ENV_ROLES, 'param:propertyId') @Perm('HK.ENV') @Post('properties/:propertyId/hazardous-waste')
  createManifest(@Param('propertyId') pid: string, @Body() dto: HazardousDto, @CurrentUser() u: AuthUser) {
    return this.svc.createManifest(pid, dto, u);
  }

  @Allow(ENV_ROLES, 'any') @Perm('HK.ENV') @Post('hazardous-waste/:id/transfer') @HttpCode(200)
  transfer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HazTransferDto, @CurrentUser() u: AuthUser) {
    return this.svc.transfer(id, dto, u);
  }

  @Allow(ENV_ROLES, 'any') @Perm('HK.ENV') @Post('hazardous-waste/:id/returned') @HttpCode(200)
  returned(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HazReturnedDto, @CurrentUser() u: AuthUser) {
    return this.svc.returned(id, dto.returnedCopyAt as never, u);
  }

  @Allow([Role.MANAGER], 'any') @Perm('HK.ENV') @Post('hazardous-waste/:id/void') @HttpCode(200)
  void(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HazVoidDto, @CurrentUser() u: AuthUser) {
    return this.svc.voidManifest(id, dto.reason, u);
  }

  @Allow(ENV_ROLES, 'any') @Perm('HK.ENV') @Post('hazardous-waste/:id/scan')
  @UseInterceptors(uploadInterceptor())
  scan(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.attachScan(id, file, u);
  }

  @Allow(ENV_ROLES, 'any') @Perm('HK.ENV') @Sensitive() @Get('hazardous-waste/:id/scan')
  async scanFile(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.svc.scanFile(id, u);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${f.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'");
    res.end(f.data);
  }

  @Allow([Role.MANAGER], 'param:propertyId') @Perm('HK.ENV') @Post('properties/:propertyId/environment/check') @HttpCode(200)
  check(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.svc.runCheck(u.username, pid);
  }
}
