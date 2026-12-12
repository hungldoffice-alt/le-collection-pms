import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { Role } from '@lc/db';
import { INSPECTION_KIND_LABEL, fmtDateTime } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ExportService } from '../common/export.service';
import { uploadInterceptor } from '../media/media.controller';
import { AlertAckDto, CheckpointDto, CheckpointUpdateDto, InspectionLogDto, InspectionLogQuery } from './dto';
import { InspectionsService } from './inspections.service';

const DO = [Role.HOUSEKEEPING, Role.FRONT_OFFICE, Role.MANAGER];
const CFG = [Role.MANAGER];

/** Phase 83: kiểm tra PCCC / máy phát / hồ bơi bằng QR + ảnh */
@Controller()
export class InspectionsController {
  constructor(private readonly svc: InspectionsService, private readonly ex: ExportService) {}

  @Allow(DO, 'param:propertyId')
  @Perm('HK.INSPECT|HK.INSPECT.CONFIG')
  @Get('properties/:propertyId/inspections/checkpoints')
  checkpoints(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    // Mã QR chỉ trả cho người quản lý danh mục (in tem); người kiểm phải quét tem thật tại điểm
    return this.svc.checkpoints(pid, hasPerm(u, 'HK.INSPECT.CONFIG', pid));
  }

  @Allow(CFG, 'param:propertyId')
  @Perm('HK.INSPECT.CONFIG')
  @Post('properties/:propertyId/inspections/checkpoints')
  create(@Param('propertyId') pid: string, @Body() dto: CheckpointDto, @CurrentUser() u: AuthUser) {
    return this.svc.createCheckpoint(pid, dto, u);
  }

  @Allow(CFG, 'param:propertyId')
  @Perm('HK.INSPECT.CONFIG')
  @Patch('properties/:propertyId/inspections/checkpoints/:id')
  update(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CheckpointUpdateDto, @CurrentUser() u: AuthUser) {
    return this.svc.updateCheckpoint(pid, id, dto, u);
  }

  @Allow(CFG, 'param:propertyId')
  @Perm('HK.INSPECT.CONFIG')
  @Post('properties/:propertyId/inspections/checkpoints/:id/rotate-qr')
  rotate(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.rotateQr(pid, id, u);
  }

  @Allow(DO, 'param:propertyId')
  @Perm('HK.INSPECT|HK.INSPECT.CONFIG')
  @Get('properties/:propertyId/inspections/board')
  board(@Param('propertyId') pid: string) {
    return this.svc.board(pid);
  }

  @Allow(CFG, 'param:propertyId')
  @Perm('HK.INSPECT.CONFIG')
  @Get('properties/:propertyId/inspections/logs')
  async logs(@Param('propertyId') pid: string, @Query() q: InspectionLogQuery, @CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response) {
    const rows = await this.svc.logs(pid, q);
    if (!q.format) return rows;
    return this.ex.send(res, u, q.format, {
      module: 'KIEM_TRA_PCCC', propertyId: pid, title: 'Nhật ký kiểm tra PCCC, thiết bị', date: q.to,
      table: {
        title: 'Nhật ký kiểm tra PCCC, thiết bị',
        columns: [{ key: 'at', label: 'Thời điểm' }, { key: 'code', label: 'Mã điểm' }, { key: 'name', label: 'Điểm kiểm tra' }, { key: 'kind', label: 'Loại' }, { key: 'result', label: 'Kết quả' }, { key: 'issues', label: 'Bất thường' }, { key: 'readings', label: 'Số đo' }, { key: 'photo', label: 'Ảnh' }, { key: 'by', label: 'Người kiểm' }],
        rows: rows.map((l) => ({ at: fmtDateTime(l.checkedAt), code: l.checkpoint.code, name: l.checkpoint.name, kind: INSPECTION_KIND_LABEL[l.checkpoint.kind], result: l.result === 'OK' ? 'Đạt' : 'Bất thường', issues: l.issues.join('; '), readings: l.readings ? JSON.stringify(l.readings) : '', photo: l.photoAssetId ? 'Có' : '', by: l.checkedBy })),
      },
    });
  }

  @Allow(CFG, 'param:propertyId')
  @Perm('HK.INSPECT.CONFIG')
  @Post('properties/:propertyId/inspections/alerts/:id/ack')
  ack(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AlertAckDto, @CurrentUser() u: AuthUser) {
    return this.svc.ack(pid, id, dto.note, u);
  }

  @Allow(CFG, 'param:propertyId')
  @Perm('HK.INSPECT.CONFIG')
  @Post('properties/:propertyId/inspections/scan-missed')
  scanMissed(@Param('propertyId') pid: string) {
    return this.svc.scanMissed(new Date(), pid);
  }

  // Quét QR: cơ sở lấy từ mã trên tem; quyền HK.INSPECT kiểm trong service
  @Allow(DO, 'any')
  @Get('inspections/scan/:token')
  scan(@Param('token') token: string, @CurrentUser() u: AuthUser) {
    return this.svc.scan(token, u);
  }

  @Allow(DO, 'any')
  @Post('inspections/scan/:token/photo')
  @UseInterceptors(uploadInterceptor())
  photo(@Param('token') token: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.uploadPhoto(token, file, u);
  }

  @Allow(DO, 'any')
  @Post('inspections/scan/:token/log')
  record(@Param('token') token: string, @Body() dto: InspectionLogDto, @CurrentUser() u: AuthUser) {
    return this.svc.record(token, dto, u);
  }
}
