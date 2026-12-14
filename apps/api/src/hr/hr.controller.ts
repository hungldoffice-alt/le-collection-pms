import { Body, Controller, Get, HttpCode, Param, NotFoundException, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { Role } from '@lc/db';
import type { Response } from 'express';
import { ExportService } from '../common/export.service';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Sensitive, Perm } from '../auth/decorators';
import { CreateEmployeeDto, CreatePeriodDto, HeadcountDto, UpdateEmployeeDto, UpdateEntriesDto } from './dto';
import { HrAlertService } from './hr-alert.service';
import { HrService } from './hr.service';

/** Hồ sơ nhân viên và chia SC: quản lý cơ sở thao tác, kế toán xem và xuất file lương. */
const VIEW = [Role.MANAGER, Role.ACCOUNTANT, Role.HR];
const EDIT = [Role.MANAGER];

@Controller()
export class HrController {
  constructor(private readonly hr: HrService, private readonly ex: ExportService, private readonly hrAlerts: HrAlertService) {}

  // ---------------------------------------------------------------- Phase 66: định biên, cảnh báo nhân sự
  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/headcount')
  headcount(@Param('propertyId') pid: string) {
    return this.hrAlerts.headcount(pid);
  }

  @Allow([Role.MANAGER, Role.HR], 'param:propertyId')
  @Perm('HR.HEADCOUNT')
  @Put('properties/:propertyId/headcount')
  setHeadcount(@Param('propertyId') pid: string, @Body() dto: HeadcountDto, @CurrentUser() u: AuthUser) {
    return this.hrAlerts.setHeadcount(pid, dto, u);
  }

  @Allow([Role.MANAGER, Role.HR], 'param:propertyId')
  @Get('properties/:propertyId/hr-alerts')
  hrAlertList(@Param('propertyId') pid: string, @Query('all') all?: string) {
    return this.hrAlerts.alerts(pid, all === '1');
  }

  @Allow([Role.MANAGER, Role.HR], 'param:propertyId')
  @Perm('HR.HEADCOUNT')
  @HttpCode(200)
  @Post('properties/:propertyId/hr-alerts/scan')
  scanHr(@Param('propertyId') pid: string) {
    return this.hrAlerts.scan(new Date(), pid);
  }

  @Allow([Role.MANAGER, Role.HR], 'param:propertyId')
  @Perm('HR.HEADCOUNT')
  @HttpCode(200)
  @Post('properties/:propertyId/hr-alerts/:id/ack')
  async ackHr(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const list = await this.hrAlerts.alerts(pid, true);
    if (!list.some((a) => a.id === id)) throw new NotFoundException('Không có cảnh báo ở cơ sở này');
    return this.hrAlerts.ack(id, u);
  }

  /** 14/12: sơ đồ tổ chức (văn phòng điều hành + từng cơ sở), lọc theo cơ sở người xem có quyền */
  @Allow(VIEW, 'any')
  @Get('org-structure')
  orgStructure(@CurrentUser() u: AuthUser) {
    return this.hr.orgStructure(u);
  }

  @Allow(VIEW, 'any')
  @Get('sc-grades')
  grades() {
    return this.hr.grades();
  }

  @Allow(VIEW, 'param:propertyId')
  @Sensitive()
  @Get('properties/:propertyId/employees')
  employees(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.hr.employees(pid, u);
  }

  /** 15/12/2026: nhân sự khối văn phòng điều hành (mọi cơ sở gốc), chỉ nhân sự toàn chuỗi */
  @Allow(VIEW, 'any')
  @Sensitive()
  @Get('hq/employees')
  hqEmployees(@CurrentUser() u: AuthUser) {
    return this.hr.hqEmployees(u);
  }

  @Allow([Role.MANAGER, Role.HR], 'param:propertyId')
  @Post('properties/:propertyId/employees')
  @Perm('HR.EMPLOYEE')
  createEmployee(@Param('propertyId') pid: string, @Body() dto: CreateEmployeeDto, @CurrentUser() u: AuthUser) {
    return this.hr.createEmployee(pid, dto, u);
  }

  @Allow([Role.MANAGER, Role.HR], 'employee')
  @Patch('employees/:id')
  @Perm('HR.EMPLOYEE')
  updateEmployee(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEmployeeDto, @CurrentUser() u: AuthUser) {
    return this.hr.updateEmployee(id, dto, u);
  }

  @Allow(VIEW, 'param:propertyId')
  @Get('properties/:propertyId/sc-periods')
  periods(@Param('propertyId') pid: string) {
    return this.hr.periods(pid);
  }

  @Allow(EDIT, 'param:propertyId')
  @Post('properties/:propertyId/sc-periods')
  @Perm('HR.SC')
  createPeriod(@Param('propertyId') pid: string, @Body() dto: CreatePeriodDto, @CurrentUser() u: AuthUser) {
    return this.hr.createPeriod(pid, dto, u);
  }

  @Allow(VIEW, 'scPeriod')
  @Sensitive()
  @Get('sc-periods/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.hr.get(id);
  }

  @Allow(EDIT, 'scPeriod')
  @Patch('sc-periods/:id/entries')
  @Perm('HR.SC')
  entries(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEntriesDto, @CurrentUser() u: AuthUser) {
    return this.hr.updateEntries(id, dto, u);
  }

  @Allow(EDIT, 'scPeriod')
  @Post('sc-periods/:id/recompute')
  @Perm('HR.SC')
  recompute(@Param('id', ParseUUIDPipe) id: string) {
    return this.hr.recompute(id);
  }

  @Allow(EDIT, 'scPeriod')
  @Post('sc-periods/:id/approve')
  @Perm('HR.SC.APPROVE')
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.hr.approve(id, u);
  }

  @Allow(VIEW, 'scPeriod')
  @Sensitive()
  @Get('sc-periods/:id/export.csv')
  async csv(@Param('id', ParseUUIDPipe) id: string, @Query('format') format: string | undefined, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const f = await this.hr.exportCsv(id);
    return this.ex.send(res, u, format, { module: `PHI_PHUC_VU_${f.month}`, propertyId: f.propertyId, title: `Chia phí phục vụ tháng ${f.month.split('-').reverse().join('/')}`, grid: f.grid, csvName: f.filename });
  }
}
