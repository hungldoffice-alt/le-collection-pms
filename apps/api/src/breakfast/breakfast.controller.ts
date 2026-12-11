import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R } from '../auth/decorators';
import { Role } from '@lc/db';
import { BreakfastCheckDto, BreakfastQuery } from './dto';
import { BREAKFAST_ROLES, BreakfastService } from './breakfast.service';

@Controller()
export class BreakfastController {
  constructor(private readonly breakfast: BreakfastService) {}

  @Get('properties/:propertyId/breakfast')
  @Allow(BREAKFAST_ROLES, 'param:propertyId')
  list(@Param('propertyId') pid: string, @Query() q: BreakfastQuery) {
    return this.breakfast.list(pid, q.date);
  }

  @Post('properties/:propertyId/breakfast/checks')
  @Allow(BREAKFAST_ROLES, 'param:propertyId')
  check(@Param('propertyId') pid: string, @Body() dto: BreakfastCheckDto, @CurrentUser() u: AuthUser) {
    return this.breakfast.check(pid, dto, u);
  }

  @Delete('breakfast-checks/:id')
  @Allow(BREAKFAST_ROLES, 'any')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.breakfast.remove(id, u);
  }

  @Get('reservations/:id/breakfast-vouchers')
  @Allow([...R.FRONT, Role.FNB], 'reservation')
  vouchers(@Param('id', ParseUUIDPipe) id: string) {
    return this.breakfast.vouchers(id);
  }
}
