import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { AssignOrganizationDto, OrganizationDto } from './dto';
import { OrganizationsService } from './organizations.service';

/** Phase 56: pháp nhân riêng theo cơ sở (quản trị toàn chuỗi; kiểm lại trong service) */
@Controller()
export class OrganizationsController {
  constructor(private readonly orgs: OrganizationsService) {}

  @Get('config/organizations')
  @Allow([Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT], 'any')
  list() {
    return this.orgs.list();
  }

  @Post('config/organizations')
  @Allow([Role.ADMIN], 'any')
  create(@Body() dto: OrganizationDto, @CurrentUser() u: AuthUser) {
    return this.orgs.create(dto, u);
  }

  @Patch('config/organizations/:id')
  @Allow([Role.ADMIN], 'any')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: OrganizationDto, @CurrentUser() u: AuthUser) {
    return this.orgs.update(id, dto, u);
  }

  @Put('config/properties/:propertyId/organization')
  @Allow([Role.ADMIN], 'any')
  assign(@Param('propertyId') pid: string, @Body() dto: AssignOrganizationDto, @CurrentUser() u: AuthUser) {
    return this.orgs.assign(pid, dto, u);
  }
}
