import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { DispatchDto, LinenItemDto, ReceiveDto } from './dto';
import { LaundryService } from './laundry.service';

const HKM = [Role.HOUSEKEEPING, Role.MANAGER];

/** Phase 25: giao nhận đồ vải với xưởng giặt */
@Controller()
export class LaundryController {
  constructor(private readonly laundry: LaundryService) {}

  @Allow([...HKM, Role.ACCOUNTANT], 'any')
  @Get('linen-items')
  items() {
    return this.laundry.items();
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('HK.LINEN')
  @Post('linen-items')
  saveItem(@Body() dto: LinenItemDto, @CurrentUser() u: AuthUser) {
    return this.laundry.saveItem(dto, u);
  }

  @Allow([...HKM, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/linen-manifests')
  list(@Param('propertyId') propertyId: string, @Query('status') status?: string) {
    return this.laundry.list(propertyId, status);
  }

  @Allow(HKM, 'param:propertyId')
  @Perm('HK.LINEN')
  @Post('properties/:propertyId/linen-manifests')
  dispatch(@Param('propertyId') propertyId: string, @Body() dto: DispatchDto, @CurrentUser() u: AuthUser) {
    return this.laundry.dispatch(propertyId, dto, u);
  }

  @Allow(HKM, 'linenManifest')
  @Perm('HK.LINEN')
  @Post('linen-manifests/:id/receive')
  receive(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReceiveDto, @CurrentUser() u: AuthUser) {
    return this.laundry.receive(id, dto, u);
  }
}
