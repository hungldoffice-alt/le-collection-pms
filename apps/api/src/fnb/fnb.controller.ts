import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Perm, OnPremise } from '../auth/decorators';
import { AddItemsDto, CloseShiftDto, CreateMenuItemDto, CreateOutletDto, DiscountDto, FireDto, MergeDto, OpenCheckDto, OpenShiftDto, PayDto, RecipeDto, SettleDto, SplitDto, TicketDoneDto, TransferDto, UpdateMenuItemDto, VoidDto, CancelCheckDto } from './dto';
import { FnbService } from './fnb.service';
import { ShiftsService } from './shifts.service';
import { RecipeService } from './recipe.service';

/** Phục vụ, thu ngân F&B; quản lý; lễ tân (room service, đặt bàn) */
const STAFF = [Role.FNB, Role.MANAGER, Role.FRONT_OFFICE];

@Controller()
export class FnbController {
  constructor(
    private readonly fnb: FnbService,
    private readonly shifts: ShiftsService,
    private readonly recipes: RecipeService,
  ) {}

  // ------------------------------------------------------------ tách, gộp bill, thanh toán nhiều hình thức

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/split')
  @Perm('POS.SPLIT')
  split(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SplitDto, @CurrentUser() u: AuthUser) {
    return this.fnb.split(id, dto, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/merge')
  @Perm('POS.SPLIT')
  merge(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MergeDto, @CurrentUser() u: AuthUser) {
    return this.fnb.merge(id, dto.fromCheckId, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/pay')
  @OnPremise()
  @Perm('POS.PAY')
  pay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PayDto, @CurrentUser() u: AuthUser) {
    return this.fnb.pay(id, dto, u);
  }

  // ------------------------------------------------------------ ca thu ngân (F&B, spa, lễ tân)

  /** Ca đang mở của chính mình tại cơ sở, kèm số đã thu theo hình thức */
  @Allow(R.CASHIER, 'param:propertyId')
  @Get('properties/:propertyId/shifts/current')
  currentShift(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.shifts.current(pid, u);
  }

  @Allow(R.CASHIER, 'param:propertyId')
  @Post('properties/:propertyId/shifts')
  @Perm('POS.SHIFT|CH.PAYMENT')
  openShift(@Param('propertyId') pid: string, @Body() dto: OpenShiftDto, @CurrentUser() u: AuthUser) {
    return this.shifts.open(pid, dto, u);
  }

  /** Danh sách ca theo ngày kinh doanh: kế toán, quản lý */
  @Allow(R.FINANCE, 'param:propertyId')
  @Get('properties/:propertyId/shifts')
  listShifts(@Param('propertyId') pid: string, @Query('date') date?: string) {
    return this.shifts.list(pid, date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined);
  }

  @Allow(R.CASHIER, 'any')
  @Get('cashier-shifts/:id')
  getShift(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.shifts.get(id, u);
  }

  @Allow(R.CASHIER, 'any')
  @Post('cashier-shifts/:id/close')
  @Perm('POS.SHIFT|CH.PAYMENT')
  closeShift(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CloseShiftDto, @CurrentUser() u: AuthUser) {
    return this.shifts.close(id, dto, u);
  }

  @Allow(STAFF, 'param:propertyId')
  @Get('properties/:propertyId/fnb/outlets')
  outlets(@Param('propertyId') pid: string) {
    return this.fnb.outlets(pid);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Post('properties/:propertyId/fnb/outlets')
  @Perm('POS.MENU')
  createOutlet(@Param('propertyId') pid: string, @Body() dto: CreateOutletDto) {
    return this.fnb.createOutlet(pid, dto);
  }

  @Allow(STAFF, 'any')
  @Get('fnb/ar-agents')
  arAgents() {
    return this.fnb.arAgents();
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
  @Perm('POS.MENU')
  createItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateMenuItemDto, @CurrentUser() u: AuthUser) {
    return this.fnb.createItem(id, dto, u);
  }

  @Allow([Role.MANAGER], 'fnbMenuItem')
  @Patch('fnb-items/:id')
  @Perm('POS.MENU')
  updateItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMenuItemDto, @CurrentUser() u: AuthUser) {
    return this.fnb.updateItem(id, dto, u);
  }

  /** Phase 44: định mức nguyên liệu (BOM) */
  @Allow([Role.MANAGER, Role.FNB, Role.STOREKEEPER, Role.ACCOUNTANT], 'fnbMenuItem')
  @Get('fnb-items/:id/recipe')
  recipe(@Param('id', ParseUUIDPipe) id: string) {
    return this.recipes.get(id);
  }

  @Allow([Role.MANAGER], 'fnbMenuItem')
  @Put('fnb-items/:id/recipe')
  @Perm('POS.MENU')
  putRecipe(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RecipeDto, @CurrentUser() u: AuthUser) {
    return this.recipes.put(id, dto, u);
  }

  @Allow(STAFF, 'fnbOutlet')
  @Post('fnb-outlets/:id/checks')
  @Perm('POS.ORDER')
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
  @Perm('POS.ORDER')
  add(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddItemsDto, @CurrentUser() u: AuthUser) {
    return this.fnb.addItems(id, dto, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/send')
  @Perm('POS.ORDER')
  send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.fnb.send(id, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/fire')
  @Perm('POS.ORDER')
  fire(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FireDto, @CurrentUser() u: AuthUser) {
    return this.fnb.fire(id, dto.course, u);
  }

  /** Màn hình bếp, bar: phiếu chưa xong theo khu chế biến */
  @Allow(STAFF, 'param:propertyId')
  @Get('properties/:propertyId/kitchen')
  kitchen(@Param('propertyId') pid: string, @Query('station') station?: string, @Query('outletId') outletId?: string) {
    return this.fnb.kitchen(pid, station || undefined, outletId && /^[0-9a-f-]{36}$/i.test(outletId) ? outletId : undefined);
  }

  @Allow(STAFF, 'param:propertyId')
  @Post('properties/:propertyId/kitchen/clear-leftover')
  clearLeftover(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.fnb.clearLeftover(pid, u);
  }

  @Allow(STAFF, 'any')
  @Post('fnb-tickets/:id/done')
  bump(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TicketDoneDto, @CurrentUser() u: AuthUser) {
    return this.fnb.bump(id, dto.done !== false, u);
  }

  @Allow(STAFF, 'fnbCheckItem')
  @Post('fnb-check-items/:id/void')
  @OnPremise()
  @Perm('POS.VOID')
  voidItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidDto, @CurrentUser() u: AuthUser) {
    return this.fnb.voidItem(id, dto.reason, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/discount')
  @Perm('POS.DISCOUNT')
  discount(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DiscountDto, @CurrentUser() u: AuthUser) {
    return this.fnb.discount(id, dto, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/transfer')
  @Perm('POS.SPLIT')
  transfer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransferDto, @CurrentUser() u: AuthUser) {
    return this.fnb.transfer(id, dto.tableId, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/void')
  @OnPremise()
  @Perm('POS.VOID')
  voidCheck(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidDto, @CurrentUser() u: AuthUser) {
    return this.fnb.voidCheck(id, dto.reason, u);
  }

  /** Huỷ order chưa có món (mở nhầm, khách không gọi): phục vụ mở bàn được thì huỷ được */
  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/cancel')
  @Perm('POS.ORDER')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelCheckDto, @CurrentUser() u: AuthUser) {
    return this.fnb.cancelEmpty(id, dto.reason, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/reopen')
  @Perm('POS.REOPEN')
  reopen(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidDto, @CurrentUser() u: AuthUser) {
    return this.fnb.reopen(id, dto.reason, u);
  }

  @Allow(STAFF, 'fnbCheck')
  @Post('fnb-checks/:id/settle')
  @OnPremise()
  @Perm('POS.PAY')
  settle(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SettleDto, @CurrentUser() u: AuthUser) {
    return this.fnb.settle(id, dto, u);
  }
}
