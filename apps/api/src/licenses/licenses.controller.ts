import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { ComplianceDocDto, RenewDocDto } from './dto';
import { LicensesService } from './licenses.service';

const ROLES = [Role.MANAGER, Role.ACCOUNTANT];

/** Phase 47: kho giấy phép, bảo hiểm, hợp đồng bảo trì */
@Controller()
export class LicensesController {
  constructor(private readonly svc: LicensesService, private readonly prisma: PrismaService) {}

  /** Cả chuỗi (các cơ sở người dùng có quyền) hoặc một cơ sở */
  @Allow(ROLES, 'any')
  @Get('compliance-documents')
  async list(@CurrentUser() u: AuthUser, @Query('propertyId') pid?: string) {
    const all = (await this.prisma.property.findMany({ select: { id: true } })).map((p) => p.id);
    const ids = all.filter((id) => (!pid || id === pid) && hasPerm(u, 'SYS.COMPLIANCE', id));
    return this.svc.list(ids);
  }

  /** Phase 95: chi phí gia hạn tài sản số 12 tháng tới */
  @Allow(ROLES, 'any')
  @Get('digital-assets/renewal-budget')
  async budget(@CurrentUser() u: AuthUser) {
    const all = (await this.prisma.property.findMany({ select: { id: true } })).map((p) => p.id);
    return this.svc.renewalBudget(all.filter((id) => hasPerm(u, 'SYS.COMPLIANCE', id)));
  }

  @Allow(ROLES, 'param:propertyId')
  @Perm('SYS.COMPLIANCE')
  @Post('properties/:propertyId/compliance-documents')
  create(@Param('propertyId') pid: string, @Body() dto: ComplianceDocDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(pid, dto, u);
  }

  @Allow(ROLES, 'any')
  @Put('compliance-documents/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ComplianceDocDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(id, dto, u);
  }

  @Allow(ROLES, 'any')
  @Post('compliance-documents/:id/renew')
  renew(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RenewDocDto, @CurrentUser() u: AuthUser) {
    return this.svc.renew(id, dto, u);
  }

  @Allow(ROLES, 'any')
  @HttpCode(200)
  @Post('compliance-alerts/:id/ack')
  ack(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.ack(id, u);
  }
}
