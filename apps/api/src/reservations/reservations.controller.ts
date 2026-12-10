import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Sensitive } from '../auth/decorators';
import { Role } from '@lc/db';
import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CancelReservationDto, CreateReservationDto } from './dto';
import { DashboardService } from './dashboard.service';
import { InventoryService } from './inventory.service';
import { ReservationsService } from './reservations.service';

@Controller()
export class ReservationsController {
  constructor(
    private readonly reservations: ReservationsService,
    private readonly inventory: InventoryService,
    private readonly dashboard: DashboardService,
  ) {}

  @Allow(R.FRONT, 'body:propertyId')
  @Post('reservations')
  create(@Body() dto: CreateReservationDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.create(dto, u?.username);
  }

  @Allow(R.CASHIER, 'reservation')
  @Sensitive() // trả cả hồ sơ khách (giấy tờ, ngày sinh)
  @Get('reservations/:id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.reservations.get(id);
    if (!r) throw new NotFoundException('Không có đặt phòng');
    return r;
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelReservationDto, @CurrentUser() u?: AuthUser) {
    return this.reservations.cancel(id, dto.reason, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/check-in')
  checkIn(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u?: AuthUser) {
    return this.reservations.checkIn(id, u?.username);
  }

  @Allow(R.FRONT, 'reservation')
  @Post('reservations/:id/check-out')
  checkOut(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u?: AuthUser) {
    return this.reservations.checkOut(id, u?.username);
  }

  /** Tape Chart: GET /properties/LE_JARDIN/grid?from=2026-12-20&to=2026-12-27 */
  @Allow(R.VIEW_ROOMS, 'param:propertyId')
  @Get('properties/:propertyId/grid')
  grid(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.inventory.grid(propertyId, from, to);
  }

  /** Tổng quan cơ sở: công suất tối nay và N ngày tới (mặc định 30), ADR, RevPAR, nguồn khách, hạng phòng. Số tiền là giá gộp. */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.ACCOUNTANT, Role.SALES], 'param:propertyId')
  @Get('properties/:propertyId/dashboard')
  dashboardOf(@Param('propertyId') propertyId: string, @Query('days') days?: string) {
    return this.dashboard.property(propertyId, days ? Number(days) : 30);
  }

  /** Khách đến, khách đi và khách đang ở của một ngày (mặc định ngày kinh doanh). Không trả giấy tờ tuỳ thân. */
  @Allow(R.VIEW_ROOMS, 'param:propertyId')
  @Get('properties/:propertyId/movements')
  movements(@Param('propertyId') propertyId: string, @Query('date') date?: string) {
    return this.reservations.movements(propertyId, date);
  }

  /** Tồn phòng theo hạng để đẩy lên OTA */
  @Allow(R.FRONT, 'param:propertyId')
  @Get('properties/:propertyId/inventory')
  inv(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.inventory.inventory(propertyId, from, to);
  }
}
