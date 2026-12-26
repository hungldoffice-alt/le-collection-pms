import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, R } from '../auth/decorators';
import { CalendarQuery, CheckQuery, DailyPriceDto, RestrictionDto } from './dto';
import { REVENUE_ROLES, RevenueService } from './revenue.service';

const VIEW: Role[] = [...R.FRONT, Role.SALES, Role.ACCOUNTANT];

@Controller()
export class RevenueController {
  constructor(private readonly revenue: RevenueService) {}

  @Get('properties/:propertyId/rate-calendar')
  @Allow(VIEW, 'param:propertyId')
  calendar(@Param('propertyId') pid: string, @Query() q: CalendarQuery) {
    return this.revenue.calendar(pid, q);
  }

  @Put('properties/:propertyId/restrictions')
  @Allow(REVENUE_ROLES, 'param:propertyId')
  @Perm('SM.RATE')
  restrictions(@Param('propertyId') pid: string, @Body() dto: RestrictionDto, @CurrentUser() u: AuthUser) {
    return this.revenue.setRestrictions(pid, dto, u);
  }

  @Put('rate-plans/:id/daily-prices')
  @Allow(REVENUE_ROLES, 'any')
  @Perm('SM.RATE')
  dailyPrice(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DailyPriceDto, @CurrentUser() u: AuthUser) {
    return this.revenue.setDailyPrice(id, dto, u);
  }

  @Get('properties/:propertyId/restriction-check')
  @Allow(VIEW, 'param:propertyId')
  check(@Param('propertyId') pid: string, @Query() q: CheckQuery) {
    return this.revenue.check(pid, q.roomTypeId, q.checkIn, q.checkOut, q.rooms);
  }
}
