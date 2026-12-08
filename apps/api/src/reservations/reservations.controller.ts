import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Sensitive } from '../auth/decorators';
import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CancelReservationDto, CreateReservationDto } from './dto';
import { InventoryService } from './inventory.service';
import { ReservationsService } from './reservations.service';

@Controller()
export class ReservationsController {
  constructor(
    private readonly reservations: ReservationsService,
    private readonly inventory: InventoryService,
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
