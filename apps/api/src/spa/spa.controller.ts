import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { fmtDate } from '@lc/shared';
import { ExportService } from '../common/export.service';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BookSpaDto, CompleteSpaDto, CreateResourceDto, CreateSpaServiceDto, CreateTherapistDto, SpaStatementQuery, SpaStatusDto, SpaTipDto, TherapistSkillsDto, UpdateResourceDto, UpdateSpaServiceDto, UpdateTherapistDto } from './dto';
import { SpaService } from './spa.service';

/** Lễ tân spa, quản lý; lễ tân khách sạn cũng đặt lịch spa cho khách được */
const STAFF = [Role.SPA, Role.MANAGER, Role.FRONT_OFFICE];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (d?: string) => {
  if (!d || !DATE.test(d)) throw new BadRequestException('date phải dạng YYYY-MM-DD');
  return d;
};

@Controller()
export class SpaController {
  constructor(private readonly spa: SpaService, private readonly ex: ExportService) {}

  @Allow(STAFF, 'param:propertyId')
  @Get('properties/:propertyId/spa/catalog')
  catalog(@Param('propertyId') pid: string) {
    return this.spa.catalog(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Post('properties/:propertyId/spa/services')
  @Perm('SPA.CONFIG')
  createService(@Param('propertyId') pid: string, @Body() dto: CreateSpaServiceDto, @CurrentUser() u: AuthUser) {
    return this.spa.createService(pid, dto, u);
  }

  @Allow([Role.MANAGER], 'spaService')
  @Patch('spa-services/:id')
  @Perm('SPA.CONFIG')
  updateService(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSpaServiceDto, @CurrentUser() u: AuthUser) {
    return this.spa.updateService(id, dto, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Post('properties/:propertyId/spa/therapists')
  @Perm('SPA.CONFIG')
  createTherapist(@Param('propertyId') pid: string, @Body() dto: CreateTherapistDto) {
    return this.spa.createTherapist(pid, dto);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('SPA.CONFIG')
  @Get('properties/:propertyId/spa/therapists')
  therapists(@Param('propertyId') pid: string) {
    return this.spa.therapistsWithCommission(pid);
  }

  @Allow([Role.MANAGER], 'any')
  @Patch('spa/therapists/:id')
  updateTherapist(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTherapistDto, @CurrentUser() u: AuthUser) {
    return this.spa.updateTherapist(id, dto, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Post('properties/:propertyId/spa/resources')
  @Perm('SPA.CONFIG')
  createResource(@Param('propertyId') pid: string, @Body() dto: CreateResourceDto) {
    return this.spa.createResource(pid, dto);
  }

  /** Rà giao diện 13/12: số liệu thẻ spa trên trang tổng quan (không có dữ liệu khách) */
  @Allow([...STAFF, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/spa/today')
  today(@Param('propertyId') pid: string) {
    return this.spa.todaySummary(pid);
  }

  /** Lịch trong ngày (giờ Việt Nam) */
  @Allow(STAFF, 'param:propertyId')
  @Get('properties/:propertyId/spa/appointments')
  day(@Param('propertyId') pid: string, @Query('date') d?: string) {
    return this.spa.day(pid, date(d));
  }

  @Allow(STAFF, 'param:propertyId')
  @Get('properties/:propertyId/spa/availability')
  availability(@Param('propertyId') pid: string, @Query('serviceId', ParseUUIDPipe) serviceId: string, @Query('date') d?: string, @Query('gender') g?: string) {
    return this.spa.availability(pid, serviceId, date(d), g === 'F' || g === 'M' ? g : undefined);
  }

  @Allow(STAFF, 'param:propertyId')
  @Post('properties/:propertyId/spa/appointments')
  @Perm('SPA.BOOK')
  book(@Param('propertyId') pid: string, @Body() dto: BookSpaDto, @CurrentUser() u: AuthUser) {
    return this.spa.book(pid, dto, u);
  }

  /** Khách đang lưu trú trong chuỗi, để đặt lịch và ghi tiền vào phòng */
  @Allow(STAFF, 'param:propertyId')
  @Get('properties/:propertyId/spa/in-house')
  inHouse(@Param('propertyId') pid: string, @Query('q') q?: string) {
    return this.spa.inHouse(pid, q);
  }

  @Allow(STAFF, 'spaAppointment')
  @Post('spa-appointments/:id/status')
  @Perm('SPA.BOOK')
  status(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SpaStatusDto, @CurrentUser() u: AuthUser) {
    return this.spa.setStatus(id, dto.status, u, dto.reason);
  }

  @Allow(STAFF, 'spaAppointment')
  @Post('spa-appointments/:id/complete')
  @Perm('SPA.BOOK')
  complete(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CompleteSpaDto, @CurrentUser() u: AuthUser) {
    return this.spa.complete(id, dto, u);
  }

  // ------------------------------------------------------------ Phase 125

  /** Dịch vụ kỹ thuật viên được làm (rỗng = mọi dịch vụ); kiểm quyền SPA.CONFIG tại cơ sở của kỹ thuật viên */
  @Allow([Role.MANAGER], 'any')
  @Put('spa/therapists/:id/skills')
  setSkills(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TherapistSkillsDto, @CurrentUser() u: AuthUser) {
    return this.spa.setSkills(id, dto.serviceIds, u);
  }

  /** Số giường (phòng đôi), phòng VIP, ngừng dùng */
  @Allow([Role.MANAGER], 'any')
  @Patch('spa/resources/:id')
  updateResource(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateResourceDto, @CurrentUser() u: AuthUser) {
    return this.spa.updateResource(id, dto, u);
  }

  /** Bảng xoay tua trong ngày */
  @Allow(STAFF, 'param:propertyId')
  @Get('properties/:propertyId/spa/rotation')
  rotation(@Param('propertyId') pid: string, @Query('date') d?: string) {
    return this.spa.rotation(pid, date(d));
  }

  /** Ghi tip của khách cho lịch đã hoàn tất */
  @Allow(STAFF, 'spaAppointment')
  @Post('spa-appointments/:id/tip')
  @Perm('SPA.BOOK')
  tip(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SpaTipDto, @CurrentUser() u: AuthUser) {
    return this.spa.recordTip(id, dto, u);
  }

  /** Bảng kê hoa hồng và tip từng lịch của kỹ thuật viên */
  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId')
  @Perm('SPA.COMMISSION')
  @Get('properties/:propertyId/spa/therapist-statement')
  statement(@Param('propertyId') pid: string, @Query() q: SpaStatementQuery) {
    return this.spa.statement(pid, q.from, q.to, q.therapistId);
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId')
  @Perm('SPA.COMMISSION')
  @Get('properties/:propertyId/spa/therapist-statement/export')
  async statementExport(@Param('propertyId') pid: string, @Query() q: SpaStatementQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const st = await this.spa.statement(pid, q.from, q.to, q.therapistId);
    return this.ex.send(res, u, q.format, { module: 'BANG_KE_HOA_HONG_TIP_SPA', propertyId: pid, title: 'Bảng kê hoa hồng và tip kỹ thuật viên spa', subtitle: `Từ ${fmtDate(q.from)} đến ${fmtDate(q.to)} · hoa hồng tính trên lịch đã thu đủ hoặc đã ghi vào phòng; tip không phải doanh thu`, date: q.to, grid: this.spa.statementGrid(st) });
  }
}
