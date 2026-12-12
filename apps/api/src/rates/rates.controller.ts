import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { LostItemStatus, Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Perm } from '../auth/decorators';
import { BookServiceDto, CloseLostItemDto, ExchangeRateDto, LostItemDto, PackagesDto, PromotionDto, QuoteQuery, RatePlanDto, RatePriceDto, SpecialServiceDto, UpdatePromotionDto, UpdateRatePlanDto, UpdateSpecialServiceDto } from './dto';
import { RATE_ROLES, RatesService, SERVICE_ROLES } from './rates.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VIEW: Role[] = [...R.FRONT, Role.SALES, Role.ACCOUNTANT, Role.HOUSEKEEPING];

@Controller()
export class RatesController {
  constructor(private readonly rates: RatesService) {}

  // mã giá
  @Get('properties/:propertyId/rate-plans')
  @Allow(VIEW, 'param:propertyId')
  plans(@Param('propertyId') pid: string, @Query('all') all?: string) {
    return this.rates.ratePlans(pid, all === '1');
  }
  @Post('properties/:propertyId/rate-plans')
  @Allow(RATE_ROLES, 'param:propertyId')
  @Perm('SM.RATE')
  createPlan(@Param('propertyId') pid: string, @Body() dto: RatePlanDto, @CurrentUser() u: AuthUser) {
    return this.rates.createPlan(pid, dto, u);
  }
  @Patch('rate-plans/:id')
  @Allow(RATE_ROLES, 'any')
  @Perm('SM.RATE')
  updatePlan(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRatePlanDto, @CurrentUser() u: AuthUser) {
    return this.rates.updatePlan(id, dto, u);
  }
  @Post('rate-plans/:id/prices')
  @Allow(RATE_ROLES, 'any')
  @Perm('SM.RATE')
  addPrice(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RatePriceDto, @CurrentUser() u: AuthUser) {
    return this.rates.addPrice(id, dto, u);
  }
  @Delete('rate-plan-prices/:id')
  @Allow(RATE_ROLES, 'any')
  @Perm('SM.RATE')
  deletePrice(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.rates.deletePrice(id, u);
  }
  @Put('rate-plans/:id/packages')
  @Allow(RATE_ROLES, 'any')
  @Perm('SM.RATE')
  packages(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PackagesDto, @CurrentUser() u: AuthUser) {
    return this.rates.setPackages(id, dto, u);
  }
  @Get('properties/:propertyId/rate-quote')
  @Allow(VIEW, 'param:propertyId')
  quote(@Param('propertyId') pid: string, @Query() q: QuoteQuery) {
    return this.rates.quote(pid, q);
  }

  // khuyến mãi (Phase 33)
  @Get('properties/:propertyId/promotions')
  @Allow(VIEW, 'param:propertyId')
  promotions(@Param('propertyId') pid: string, @Query('all') all?: string) {
    return this.rates.promotions(pid, all === '1');
  }
  @Post('properties/:propertyId/promotions')
  @Allow(RATE_ROLES, 'param:propertyId')
  @Perm('SM.RATE')
  createPromotion(@Param('propertyId') pid: string, @Body() dto: PromotionDto, @CurrentUser() u: AuthUser) {
    return this.rates.createPromotion(pid, dto, u);
  }
  @Patch('promotions/:id')
  @Allow(RATE_ROLES, 'any')
  @Perm('SM.RATE')
  updatePromotion(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePromotionDto, @CurrentUser() u: AuthUser) {
    return this.rates.updatePromotion(id, dto, u);
  }

  // tỷ giá
  @Get('exchange-rates')
  @Allow([...R.CASHIER], 'any')
  fx(@Query('from') from?: string, @Query('to') to?: string) {
    const t = to && DATE.test(to) ? to : new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const f = from && DATE.test(from) ? from : t.slice(0, 8) + '01';
    return this.rates.exchangeRates(f, t);
  }
  @Put('exchange-rates')
  @Allow(R.FINANCE, 'any')
  @Perm('SYS.CONFIG.FX')
  setFx(@Body() dto: ExchangeRateDto, @CurrentUser() u: AuthUser) {
    return this.rates.setExchangeRate(dto, u);
  }

  // dịch vụ đặc biệt
  @Get('properties/:propertyId/special-services')
  @Allow([...VIEW, Role.HOUSEKEEPING], 'param:propertyId')
  services(@Param('propertyId') pid: string, @Query('all') all?: string) {
    return this.rates.specialServices(pid, all === '1');
  }
  @Post('properties/:propertyId/special-services')
  @Allow([Role.MANAGER, Role.FRONT_OFFICE], 'param:propertyId')
  @Perm('SM.RATE')
  createService(@Param('propertyId') pid: string, @Body() dto: SpecialServiceDto, @CurrentUser() u: AuthUser) {
    return this.rates.createService(pid, dto, u);
  }
  @Patch('special-services/:id')
  @Allow([Role.MANAGER, Role.FRONT_OFFICE], 'any')
  @Perm('SM.RATE')
  updateService(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSpecialServiceDto, @CurrentUser() u: AuthUser) {
    return this.rates.updateService(id, dto, u);
  }
  @Get('reservations/:id/services')
  @Allow([...R.FRONT, Role.HOUSEKEEPING], 'reservation')
  reservationServices(@Param('id', ParseUUIDPipe) id: string) {
    return this.rates.reservationServices(id);
  }
  @Post('reservations/:id/services')
  @Allow([...R.FRONT, Role.SALES], 'reservation')
  @Perm('FO.RES.EDIT')
  book(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BookServiceDto, @CurrentUser() u: AuthUser) {
    return this.rates.bookService(id, dto, u);
  }
  @Get('reservations/:id/proforma')
  @Allow([...R.FRONT, Role.ACCOUNTANT], 'reservation')
  proforma(@Param('id', ParseUUIDPipe) id: string) {
    return this.rates.proforma(id);
  }
  @Post('reservation-services/:id/done')
  @Allow(SERVICE_ROLES, 'any')
  @Perm('FO.RES.EDIT')
  done(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.rates.completeService(id, u);
  }
  @Post('reservation-services/:id/cancel')
  @Allow(R.FRONT, 'any')
  @Perm('FO.RES.EDIT')
  cancelService(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.rates.cancelService(id, u);
  }
  @Get('properties/:propertyId/service-tasks')
  @Allow(SERVICE_ROLES, 'param:propertyId')
  tasks(@Param('propertyId') pid: string, @Query('date') date?: string) {
    if (date && !DATE.test(date)) throw new BadRequestException('date phải dạng YYYY-MM-DD');
    return this.rates.serviceTasks(pid, date);
  }

  // đồ thất lạc
  @Get('properties/:propertyId/lost-items')
  @Allow(SERVICE_ROLES, 'param:propertyId')
  lost(@Param('propertyId') pid: string, @Query('status') status?: string) {
    return this.rates.lostItems(pid, Object.values(LostItemStatus).includes(status as LostItemStatus) ? (status as LostItemStatus) : undefined);
  }
  @Post('lost-items')
  @Allow(SERVICE_ROLES, 'body:propertyId')
  @Perm('HK.LOSTFOUND')
  createLost(@Body() dto: LostItemDto, @CurrentUser() u: AuthUser) {
    return this.rates.createLost(dto, u);
  }
  @Post('lost-items/:id/close')
  @Allow(SERVICE_ROLES, 'any')
  @Perm('HK.LOSTFOUND')
  closeLost(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CloseLostItemDto, @CurrentUser() u: AuthUser) {
    return this.rates.closeLost(id, dto, u);
  }
}
