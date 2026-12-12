import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { uploadInterceptor } from '../media/media.controller';
import { CapexCertifyDto, CapexInvoiceLinkDto, CapexMilestoneDto, CapexProjectDto, CapexProjectUpdateDto, CapexRoomsDto, CapexStatusDto } from './dto';
import { CapexService } from './capex.service';

const VIEW = [Role.MANAGER, Role.ACCOUNTANT, Role.FRONT_OFFICE, Role.HOUSEKEEPING];
const EDIT = [Role.MANAGER, Role.ACCOUNTANT];

/** Phase 85: dự án cải tạo, mốc thanh toán nhà thầu, vùng phòng thi công */
@Controller('properties/:propertyId/capex')
export class CapexController {
  constructor(private readonly svc: CapexService) {}

  @Allow(VIEW, 'param:propertyId')
  @Get()
  list(@Param('propertyId') pid: string) {
    return this.svc.list(pid);
  }

  @Allow(EDIT, 'param:propertyId')
  @Perm('FA.CAPEX')
  @Post()
  create(@Param('propertyId') pid: string, @Body() dto: CapexProjectDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(pid, dto, u);
  }

  @Allow(EDIT, 'param:propertyId')
  @Perm('FA.CAPEX')
  @Patch(':id')
  update(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CapexProjectUpdateDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(pid, id, dto, u);
  }

  @Allow(EDIT, 'param:propertyId')
  @Perm('FA.CAPEX')
  @Post(':id/milestones')
  milestone(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CapexMilestoneDto, @CurrentUser() u: AuthUser) {
    return this.svc.addMilestone(pid, id, dto, u);
  }

  @Allow(EDIT, 'param:propertyId')
  @Perm('FA.CAPEX')
  @Post(':id/milestones/:mid/invoice')
  link(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Param('mid', ParseUUIDPipe) mid: string, @Body() dto: CapexInvoiceLinkDto, @CurrentUser() u: AuthUser) {
    return this.svc.linkInvoice(pid, id, mid, dto.purchaseInvoiceId, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('FA.CAPEX.CERTIFY')
  @Post(':id/milestones/:mid/certificate')
  @UseInterceptors(uploadInterceptor())
  certificate(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Param('mid', ParseUUIDPipe) mid: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    return this.svc.uploadCertificate(pid, id, mid, file, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('FA.CAPEX.CERTIFY')
  @Post(':id/milestones/:mid/certify')
  certify(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Param('mid', ParseUUIDPipe) mid: string, @Body() dto: CapexCertifyDto, @CurrentUser() u: AuthUser) {
    return this.svc.certify(pid, id, mid, dto, u);
  }

  @Allow(EDIT, 'param:propertyId')
  @Perm('FA.CAPEX')
  @Put(':id/rooms')
  rooms(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CapexRoomsDto, @CurrentUser() u: AuthUser) {
    return this.svc.setRooms(pid, id, dto, u);
  }

  @Allow(EDIT, 'param:propertyId')
  @Perm('FA.CAPEX')
  @Post(':id/status')
  status(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CapexStatusDto, @CurrentUser() u: AuthUser) {
    return this.svc.setStatus(pid, id, dto, u);
  }
}
