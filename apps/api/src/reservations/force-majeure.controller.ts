import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, R } from '../auth/decorators';
import { DeclareForceMajeureDto, FmDeferDepositDto, FmExtendDto } from './dto';
import { ForceMajeureService } from './force-majeure.service';
import type { IsoDate } from '@lc/shared';

function isoOr400(v: string): IsoDate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v ?? '')) throw new BadRequestException('Ngày phải dạng YYYY-MM-DD');
  return v as IsoDate;
}

@Controller()
export class ForceMajeureController {
  constructor(private readonly fm: ForceMajeureService) {}

  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/force-majeure')
  list(@Param('propertyId') pid: string) {
    return this.fm.list(pid);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/force-majeure/active')
  active(@Param('propertyId') pid: string) {
    return this.fm.active(pid);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/force-majeure/report')
  report(@Param('propertyId') pid: string, @Query('from') from: string, @Query('to') to: string) {
    return this.fm.report(pid, isoOr400(from), isoOr400(to));
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('FO.FM.DECLARE')
  @Post('properties/:propertyId/force-majeure')
  declare(@Param('propertyId') pid: string, @Body() dto: DeclareForceMajeureDto, @CurrentUser() u: AuthUser) {
    return this.fm.declare(pid, dto, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('FO.FM.DECLARE')
  @HttpCode(200)
  @Post('properties/:propertyId/force-majeure/:id/end')
  end(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.fm.end(pid, id, u);
  }

  @Allow(R.FRONT, 'param:propertyId')
  @Perm('FO.FM.ACTION')
  @HttpCode(200)
  @Post('properties/:propertyId/force-majeure/:id/defer-deposit')
  defer(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: FmDeferDepositDto, @CurrentUser() u: AuthUser) {
    return this.fm.deferDeposit(pid, id, dto, u);
  }

  @Allow(R.FRONT, 'param:propertyId')
  @Perm('FO.FM.ACTION')
  @HttpCode(200)
  @Post('properties/:propertyId/force-majeure/:id/extend')
  extend(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: FmExtendDto, @CurrentUser() u: AuthUser) {
    return this.fm.extend(pid, id, dto, u);
  }
}
