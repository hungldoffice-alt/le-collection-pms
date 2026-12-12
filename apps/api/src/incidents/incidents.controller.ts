import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { IncidentDto, IncidentUpdateDto } from './dto';
import { IncidentsService } from './incidents.service';

const STAFF = [Role.FRONT_OFFICE, Role.MANAGER, Role.HOUSEKEEPING, Role.FNB, Role.SPA];

@Controller()
export class IncidentsController {
  constructor(private readonly svc: IncidentsService) {}

  @Allow(STAFF, 'reservation')
  @Get('reservations/:id/incidents')
  list(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.list(id);
  }

  @Allow(STAFF, 'reservation')
  @Post('reservations/:id/incidents')
  create(@Param('id', ParseUUIDPipe) id: string, @Body() dto: IncidentDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(id, dto, u);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'stayIncident')
  @Patch('incidents/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: IncidentUpdateDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, dto, u);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'param:propertyId')
  @Get('properties/:propertyId/incidents')
  open(@Param('propertyId') pid: string) {
    return this.svc.open(pid);
  }
}
