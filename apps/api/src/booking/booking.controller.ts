import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../auth/decorators';
import { BookingService } from './booking.service';
import { AvailabilityQuery, ConfirmHoldDto, CreateHoldDto } from './dto';

/** API công khai cho website đặt phòng (booking engine). */
@Public()
@Controller('booking')
export class BookingController {
  constructor(private readonly booking: BookingService) {}

  /** Cơ sở lưu trú đang hoạt động, cho website chọn nơi ở */
  @Get('properties')
  properties() {
    return this.booking.properties();
  }

  @Get('availability')
  availability(@Query() q: AvailabilityQuery) {
    return this.booking.availability(q.propertyId, q.checkIn, q.checkOut);
  }

  /** Giữ một phòng 10 phút */
  @Post('holds')
  hold(@Body() dto: CreateHoldDto, @Req() req: Request) {
    return this.booking.hold(dto, req.ip ?? 'unknown');
  }

  @Get('holds/:token')
  status(@Param('token') token: string) {
    return this.booking.status(token);
  }

  @Post('holds/:token/confirm')
  @HttpCode(200)
  confirm(@Param('token') token: string, @Body() dto: ConfirmHoldDto) {
    return this.booking.confirm(token, dto);
  }

  @Post('holds/:token/release')
  @HttpCode(200)
  release(@Param('token') token: string) {
    return this.booking.release(token);
  }
}
