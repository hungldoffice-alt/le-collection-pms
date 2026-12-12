import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ShiftLogEntryDto, ShiftLogResolveDto } from './dto';
import { ShiftLogService } from './shift-log.service';

const OPS = [Role.FRONT_OFFICE, Role.HOUSEKEEPING, Role.FNB, Role.ACCOUNTANT, Role.MANAGER];

/** Phase 87: sổ giao ca */
@Controller('properties/:propertyId/shift-log')
export class ShiftLogController {
  constructor(private readonly svc: ShiftLogService) {}

  @Allow(OPS, 'param:propertyId')
  @Get()
  list(@Param('propertyId') pid: string, @Query('status') status?: string, @Query('category') category?: string) {
    return this.svc.list(pid, { status, category });
  }

  /** việc phải xác nhận khi mở ca (thu ngân lễ tân cũng cần đọc, kể cả không có quyền ghi sổ) */
  @Allow(OPS, 'param:propertyId')
  @Get('pending-ack')
  pending(@Param('propertyId') pid: string) {
    return this.svc.pendingAck(pid);
  }

  @Allow(OPS, 'param:propertyId')
  @Perm('HK.SHIFTLOG')
  @Post()
  create(@Param('propertyId') pid: string, @Body() dto: ShiftLogEntryDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(pid, dto, u);
  }

  @Allow(OPS, 'param:propertyId')
  @Perm('HK.SHIFTLOG')
  @Post(':id/resolve')
  resolve(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ShiftLogResolveDto, @CurrentUser() u: AuthUser) {
    return this.svc.resolve(pid, id, dto.resolution, u);
  }
}
