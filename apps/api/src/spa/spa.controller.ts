import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BookSpaDto, CompleteSpaDto, CreateResourceDto, CreateSpaServiceDto, CreateTherapistDto, SpaStatusDto, UpdateSpaServiceDto, UpdateTherapistDto } from './dto';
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
  constructor(private readonly spa: SpaService) {}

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
}
