import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BREAKFAST_ROLES } from '../breakfast/breakfast.service';
import { FoodCostExplainDto, FoodCostListQuery, FoodCostRunDto, ForecastHistoryQuery, ForecastQuery, ForecastRunDto } from './dto';
import { FoodCostReviewService } from './food-cost.service';
import { BreakfastForecastService } from './forecast.service';

const FOODCOST_ROLES = [Role.FNB, Role.MANAGER, Role.ACCOUNTANT];

/** Phase 126: dự báo suất ăn sáng cho bếp, rà giá vốn món theo tuần */
@Controller()
export class KitchenController {
  constructor(private readonly forecast: BreakfastForecastService, private readonly foodCost: FoodCostReviewService) {}

  @Allow(BREAKFAST_ROLES, 'param:propertyId')
  @Get('properties/:propertyId/breakfast/forecast')
  get(@Param('propertyId') pid: string, @Query() q: ForecastQuery) {
    return this.forecast.get(pid, q.date);
  }

  @Allow(BREAKFAST_ROLES, 'param:propertyId')
  @Post('properties/:propertyId/breakfast/forecast')
  run(@Param('propertyId') pid: string, @Body() dto: ForecastRunDto, @CurrentUser() u: AuthUser) {
    return this.forecast.run(pid, dto.date, u.username);
  }

  @Allow(BREAKFAST_ROLES, 'param:propertyId')
  @Get('properties/:propertyId/breakfast/forecast-history')
  history(@Param('propertyId') pid: string, @Query() q: ForecastHistoryQuery) {
    return this.forecast.history(pid, q.from, q.to);
  }

  @Allow(FOODCOST_ROLES, 'any')
  @Perm('POS.FOODCOST')
  @Get('food-cost/reviews')
  list(@CurrentUser() u: AuthUser, @Query() q: FoodCostListQuery) {
    return this.foodCost.list(u, q.propertyId);
  }

  @Allow(FOODCOST_ROLES, 'param:propertyId')
  @Perm('POS.FOODCOST')
  @Post('properties/:propertyId/food-cost/reviews')
  review(@Param('propertyId') pid: string, @Body() dto: FoodCostRunDto, @CurrentUser() u: AuthUser) {
    return this.foodCost.review(pid, dto.weekFrom as IsoDate, u.username);
  }

  @Allow(FOODCOST_ROLES, 'any')
  @Perm('POS.FOODCOST')
  @Post('food-cost/reviews/:id/explain')
  explain(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FoodCostExplainDto, @CurrentUser() u: AuthUser) {
    return this.foodCost.explain(id, dto.explanation, u);
  }
}
