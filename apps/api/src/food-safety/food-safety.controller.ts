import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { FoodAlertAckDto, FoodSafetyLogDto, FoodSampleDto } from './dto';
import { FoodSafetyService } from './food-safety.service';

const KITCHEN = [Role.FNB, Role.MANAGER];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Phase 86: sổ kiểm thực 3 bước + lưu mẫu 24 giờ */
@Controller('properties/:propertyId/food-safety')
export class FoodSafetyController {
  constructor(private readonly svc: FoodSafetyService) {}

  @Allow(KITCHEN, 'param:propertyId')
  @Get()
  day(@Param('propertyId') pid: string, @Query('date') date?: string, @Query('outletId') outletId?: string) {
    if (date && !ISO.test(date)) throw new BadRequestException('Ngày không hợp lệ');
    if (outletId && !/^[0-9a-f-]{36}$/i.test(outletId)) throw new BadRequestException('Điểm bán không hợp lệ');
    return this.svc.day(pid, date, outletId);
  }

  @Allow(KITCHEN, 'param:propertyId')
  @Perm('POS.HACCP')
  @Post('logs')
  record(@Param('propertyId') pid: string, @Body() dto: FoodSafetyLogDto, @CurrentUser() u: AuthUser) {
    return this.svc.record(pid, dto, u);
  }

  @Allow(KITCHEN, 'param:propertyId')
  @Perm('POS.HACCP')
  @Post('samples')
  sample(@Param('propertyId') pid: string, @Body() dto: FoodSampleDto, @CurrentUser() u: AuthUser) {
    return this.svc.addSample(pid, dto, u);
  }

  @Allow(KITCHEN, 'param:propertyId')
  @Perm('POS.HACCP')
  @Post('samples/:id/discard')
  discard(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.discardSample(pid, id, u);
  }

  @Allow(KITCHEN, 'param:propertyId')
  @Get('alerts')
  alerts(@Param('propertyId') pid: string, @Query('open') open?: string) {
    return this.svc.alerts(pid, open !== '0');
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Post('alerts/:id/ack')
  ack(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: FoodAlertAckDto, @CurrentUser() u: AuthUser) {
    return this.svc.ack(pid, id, dto.note, u);
  }

  /** Chạy quét ngay (quản lý) */
  @Allow([Role.MANAGER], 'param:propertyId')
  @Post('scan')
  scan(@Param('propertyId') pid: string) {
    return this.svc.scan(new Date(), pid);
  }
}
