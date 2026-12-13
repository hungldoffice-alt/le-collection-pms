import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { PurchaseOrderStatus, PurchaseRequestStatus, Role, StockDocType } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BudgetOverrideDto, CancelDocDto, DecideDto, PurchaseOrderDto, PurchaseRequestDto, ReceiveDto, StockDocDto, StockItemDto, UpdateStockItemDto, WarehouseDto } from './dto';
import { InventoryService, STOCK_VIEW_ROLES, STORE_ROLES } from './inventory.service';
import { BUY_ROLES, PurchasingService, REQUEST_ROLES } from './purchasing.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v: string | undefined, name: string) => {
  if (!v || !DATE.test(v)) throw new BadRequestException(`${name} phải có dạng YYYY-MM-DD`);
  return v;
};
const oneOf = <T extends string>(v: string | undefined, all: readonly T[]) => (v && (all as readonly string[]).includes(v) ? (v as T) : undefined);

/** Kiểm quyền theo cơ sở nằm trong service (kho, phiếu, PR, PO đều mang propertyId) */
@Controller()
export class InventoryController {
  constructor(
    private readonly inv: InventoryService,
    private readonly buy: PurchasingService,
  ) {}

  // danh mục
  @Get('stock-items')
  @Allow([...STOCK_VIEW_ROLES, ...REQUEST_ROLES], 'any')
  items(@Query('all') all?: string) {
    return this.inv.items(all === '1');
  }
  @Post('stock-items')
  @Allow(STORE_ROLES, 'any')
  @Perm('IV.ITEM')
  createItem(@Body() dto: StockItemDto, @CurrentUser() u: AuthUser) {
    return this.inv.createItem(dto, u);
  }
  @Patch('stock-items/:id')
  @Allow(STORE_ROLES, 'any')
  @Perm('IV.ITEM')
  updateItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStockItemDto, @CurrentUser() u: AuthUser) {
    return this.inv.updateItem(id, dto, u);
  }

  @Get('warehouses')
  @Allow([...STOCK_VIEW_ROLES, ...REQUEST_ROLES], 'any')
  warehouses(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId?: string) {
    return this.inv.warehouses(u, propertyId);
  }
  @Post('warehouses')
  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'body:propertyId')
  @Perm('IV.ITEM')
  createWarehouse(@Body() dto: WarehouseDto, @CurrentUser() u: AuthUser) {
    return this.inv.createWarehouse(dto, u);
  }

  // tồn kho
  @Get('stock/balances')
  @Allow(STOCK_VIEW_ROLES, 'any')
  balances(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId?: string, @Query('warehouseId') warehouseId?: string) {
    return this.inv.balances(u, propertyId, warehouseId);
  }
  @Get('stock/card')
  @Allow(STOCK_VIEW_ROLES, 'any')
  card(@CurrentUser() u: AuthUser, @Query('warehouseId', ParseUUIDPipe) warehouseId: string, @Query('itemId', ParseUUIDPipe) itemId: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.inv.card(u, warehouseId, itemId, date(from, 'from'), date(to, 'to'));
  }

  // phiếu kho
  @Get('stock-docs')
  @Allow(STOCK_VIEW_ROLES, 'any')
  docs(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string, @Query('propertyId') propertyId?: string, @Query('type') type?: string) {
    return this.inv.docs(u, { from: date(from, 'from'), to: date(to, 'to'), propertyId, type: oneOf(type, Object.values(StockDocType)) });
  }
  @Get('stock-docs/:id')
  @Allow(STOCK_VIEW_ROLES, 'any')
  doc(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.inv.doc(u, id);
  }
  @Post('stock-docs')
  @Allow(STORE_ROLES, 'any')
  @Perm('IV.DOC')
  createDoc(@Body() dto: StockDocDto, @CurrentUser() u: AuthUser) {
    return this.inv.createDoc(dto, u);
  }
  @Post('stock-docs/:id/cancel')
  @Allow([Role.ACCOUNTANT, Role.MANAGER], 'any')
  @Perm('IV.DOC')
  cancelDoc(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelDocDto, @CurrentUser() u: AuthUser) {
    return this.inv.cancelDoc(id, dto, u);
  }

  // yêu cầu mua
  @Get('purchase-requests')
  @Allow(REQUEST_ROLES, 'any')
  requests(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId?: string, @Query('status') status?: string) {
    return this.buy.requests(u, propertyId, oneOf(status, Object.values(PurchaseRequestStatus)));
  }
  @Get('purchase-requests/:id')
  @Allow(REQUEST_ROLES, 'any')
  request(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.buy.request(u, id);
  }
  @Post('purchase-requests')
  @Allow(REQUEST_ROLES, 'body:propertyId')
  @Perm('PC.REQUEST')
  createRequest(@Body() dto: PurchaseRequestDto, @CurrentUser() u: AuthUser) {
    return this.buy.createRequest(dto, u);
  }
  @Post('purchase-requests/:id/decide')
  @Allow([Role.MANAGER], 'any')
  @Perm('PC.APPROVE')
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideDto, @CurrentUser() u: AuthUser) {
    return this.buy.decide(id, dto, u);
  }
  /** Phase 113: ban giám đốc duyệt / từ chối yêu cầu vượt ngân sách (quyền kiểm theo cơ sở trong service) */
  @Post('purchase-requests/:id/budget-override')
  @Allow([Role.MANAGER], 'any')
  @Perm('FIN.BUDGET.OVERRIDE')
  @HttpCode(200)
  budgetOverride(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BudgetOverrideDto, @CurrentUser() u: AuthUser) {
    return this.buy.budgetOverride(id, dto, u);
  }
  @Post('purchase-requests/:id/cancel')
  @Allow(REQUEST_ROLES, 'any')
  @Perm('PC.REQUEST')
  cancelRequest(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.buy.cancelRequest(id, u);
  }

  // đơn mua
  @Get('purchase-orders')
  @Allow([...BUY_ROLES, Role.STOREKEEPER], 'any')
  orders(@CurrentUser() u: AuthUser, @Query('propertyId') propertyId?: string, @Query('status') status?: string) {
    return this.buy.orders(u, propertyId, oneOf(status, Object.values(PurchaseOrderStatus)));
  }
  @Get('purchase-orders/:id')
  @Allow([...BUY_ROLES, Role.STOREKEEPER], 'any')
  order(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.buy.order(u, id);
  }
  @Post('purchase-orders')
  @Allow(BUY_ROLES, 'any')
  @Perm('PC.ORDER')
  createOrder(@Body() dto: PurchaseOrderDto, @CurrentUser() u: AuthUser) {
    return this.buy.createOrder(dto, u);
  }
  @Post('purchase-orders/:id/cancel')
  @Allow(BUY_ROLES, 'any')
  @Perm('PC.ORDER')
  cancelOrder(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.buy.cancelOrder(id, u);
  }
  @Post('purchase-orders/:id/receive')
  @Allow(STORE_ROLES, 'any')
  @Perm('PC.RECEIVE')
  receive(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReceiveDto, @CurrentUser() u: AuthUser) {
    return this.buy.receive(id, dto, u);
  }
}
