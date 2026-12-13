import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ClearSignalDto, FoundUsedDto, LockImportDto, SignalListQuery } from './dto';
import { OccupancyIntegrityService } from './integrity.service';

/** Phase 123: đối chiếu hoạt động thực tế của phòng với trạng thái PMS / doanh thu */
@Controller()
export class IntegrityController {
  constructor(private readonly svc: OccupancyIntegrityService) {}

  @Allow([Role.MANAGER], 'param:propertyId') @Perm('SEC.INTEGRITY') @Get('properties/:propertyId/occupancy-integrity')
  list(@Param('propertyId') pid: string, @Query() q: SignalListQuery, @CurrentUser() u: AuthUser) {
    return this.svc.list(pid, q, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId') @Perm('SEC.LOCK.IMPORT') @Post('properties/:propertyId/lock-events')
  ingest(@Param('propertyId') pid: string, @Body() dto: LockImportDto, @CurrentUser() u: AuthUser) {
    return this.svc.ingest(pid, dto.events, dto.source, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId') @Perm('SEC.INTEGRITY') @Post('properties/:propertyId/occupancy-integrity/scan')
  scan(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.svc.scanNow(pid, u);
  }

  @Allow([Role.MANAGER], 'any') @Post('occupancy-signals/:id/clear')
  clear(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ClearSignalDto, @CurrentUser() u: AuthUser) {
    return this.svc.clear(id, dto, u);
  }

  /** Buồng phòng: phòng trống mà thấy đã có người ở */
  @Allow([Role.HOUSEKEEPING, Role.MANAGER, Role.FRONT_OFFICE], 'room') @Perm('HK.STATUS') @Post('rooms/:id/found-used')
  foundUsed(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FoundUsedDto, @CurrentUser() u: AuthUser) {
    return this.svc.foundUsed(id, dto, u);
  }
}
