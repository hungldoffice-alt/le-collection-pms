import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { AddItemsDto, CreateMenuItemDto, CreateOutletDto, DiscountDto, OpenCheckDto, SettleDto, TransferDto, UpdateMenuItemDto, VoidDto } from './dto';
import { FnbService } from './fnb.service';

/** Phục vụ, thu ngân F&B; quản lý; lễ tân (room service, đặt bàn) */
const STAFF = [Role.FNB, Role.MANAGER, Role.FRONT_OFFICE];

@Controller()
export class FnbController {
  constructor(private readonly fnb: FnbService) {}

  @Allow(STAFF, 'param:propertyId')
  @Get('properties/:propertyId/fnb/outlets')
  outlets(@Param('propertyId') pid: string) {
    return this.fnb.outlets(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Post('properties/:propertyId/fnb/outlets')
  createOutlet(@Param('propertyId') pid: string, @Body() dto: CreateOutletDto) {
    return this.fnb.createOutlet(pid, dto);
  }

  @Allow(STAFF, 'param:propertyId')
  @Get('properties/:propertyId/fnb/in-house')
  inHouse(@Param('propertyId') pid: string, @Query('q') q?: string) {
    return this.fnb.inHouse(pid, q);
  }

  @Allow(STAFF, 'fnbOutlet')
  @Get('fnb-outlets/:id/menu')
  menu(@Param('id', ParseUUIDPipe) id: string) {
    return this.fnb.menu(id);
  }

  @Allow([Role.MANAGER], 'fnbOutlet')
  @Post('fnb-outlets/:id/items')
  createItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateMenuItemDto, @CurrentUser() u: AuthUser) {
    return this.fnb.createItem(id, dto, u);
  }

  @Allow([Role.MANAGER], 'fnbMenuItem')
  @Patch('fnb-items/:id')
  updateItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMenuItemDto, @CurrentUser() u: AuthUser) {
    return this.fnb.updateItem(id, dto, u);
  }

  @Allow(STAFF, 'fnbOutlet')
  @Post('fnb-outlets/:id/checks')
  open(@Param('id', ParseUUIDPipe) id: string, @Body() dto: OpenCheckDto, @CurrentUser() u: AuthUser) {
    return this.fnb.open(id, dto, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Get('fnb-checks/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.fnb.get(id);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/items')
  add(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddItemsDto, @CurrentUser() u: AuthUser) {
    return this.fnb.addItems(id, dto, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/send')
  send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.fnb.send(id, u);
  }

  @Allow(STAFF, 'fnbCheckItem')
  @Post('fnb-check-items/:id/void')
  voidItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidDto, @CurrentUser() u: AuthUser) {
    return this.fnb.voidItem(id, dto.reason, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/discount')
  discount(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DiscountDto, @CurrentUser() u: AuthUser) {
    return this.fnb.discount(id, dto, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/transfer')
  transfer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransferDto, @CurrentUser() u: AuthUser) {
    return this.fnb.transfer(id, dto.tableId, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/void')
  voidCheck(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidDto, @CurrentUser() u: AuthUser) {
    return this.fnb.voidCheck(id, dto.reason, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/settle')
  settle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SettleDto, @CurrentUser() u: AuthUser) {
    return this.fnb.settle(id, dto, u);
  }
}
