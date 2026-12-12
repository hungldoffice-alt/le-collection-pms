import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { WorkOrderCancelDto, WorkOrderDoneDto, WorkOrderDto, WorkOrderQuery } from './dto';
import { MaintenanceService } from './maintenance.service';

const ENG = [Role.HOUSEKEEPING, Role.MANAGER];

/** Phase 98: phiếu công việc kỹ thuật và điểm sức khoẻ thiết bị trọng yếu */
@Controller()
export class MaintenanceController {
  constructor(private readonly svc: MaintenanceService) {}

  @Allow(ENG, 'param:propertyId')
  @Perm('HK.MAINT')
  @Get('properties/:propertyId/equipment-health')
  health(@Param('propertyId') pid: string) {
    return this.svc.health(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('HK.MAINT')
  @Post('properties/:propertyId/equipment-health/scan')
  @HttpCode(200)
  scan(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.svc.scan(u.username, pid);
  }

  @Allow(ENG, 'param:propertyId')
  @Perm('HK.MAINT')
  @Get('properties/:propertyId/work-orders')
  list(@Param('propertyId') pid: string, @Query() q: WorkOrderQuery) {
    return this.svc.list(pid, q.status);
  }

  @Allow(ENG, 'param:propertyId')
  @Perm('HK.MAINT')
  @Post('properties/:propertyId/work-orders')
  create(@Param('propertyId') pid: string, @Body() dto: WorkOrderDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(pid, dto, u);
  }

  @Allow(ENG, 'param:propertyId')
  @Perm('HK.MAINT')
  @Post('properties/:propertyId/work-orders/:id/start')
  @HttpCode(200)
  start(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.start(pid, id, u);
  }

  @Allow(ENG, 'param:propertyId')
  @Perm('HK.MAINT')
  @Post('properties/:propertyId/work-orders/:id/complete')
  @HttpCode(200)
  complete(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: WorkOrderDoneDto, @CurrentUser() u: AuthUser) {
    return this.svc.complete(pid, id, dto.resultNote, dto.serviced, u);
  }

  @Allow(ENG, 'param:propertyId')
  @Perm('HK.MAINT')
  @Post('properties/:propertyId/work-orders/:id/cancel')
  @HttpCode(200)
  cancel(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: WorkOrderCancelDto, @CurrentUser() u: AuthUser) {
    return this.svc.cancel(pid, id, dto.resultNote, u);
  }
}
