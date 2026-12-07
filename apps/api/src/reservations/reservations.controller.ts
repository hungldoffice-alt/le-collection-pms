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

  @Post('reservations')
  create(@Body() dto: CreateReservationDto) {
    return this.reservations.create(dto);
  }

  @Get('reservations/:id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.reservations.get(id);
    if (!r) throw new NotFoundException('Không có đặt phòng');
    return r;
  }

  @Post('reservations/:id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelReservationDto) {
    return this.reservations.cancel(id, dto.reason);
  }

  @Post('reservations/:id/check-in')
  checkIn(@Param('id', ParseUUIDPipe) id: string) {
    return this.reservations.checkIn(id);
  }

  @Post('reservations/:id/check-out')
  checkOut(@Param('id', ParseUUIDPipe) id: string) {
    return this.reservations.checkOut(id);
  }

  /** Tape Chart: GET /properties/LE_JARDIN/grid?from=2026-12-20&to=2026-12-27 */
  @Get('properties/:propertyId/grid')
  grid(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.inventory.grid(propertyId, from, to);
  }

  /** Tồn phòng theo hạng để đẩy lên OTA */
  @Get('properties/:propertyId/inventory')
  inv(@Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.inventory.inventory(propertyId, from, to);
  }
}
