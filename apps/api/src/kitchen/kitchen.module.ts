import { Module } from '@nestjs/common';
import { FoodCostReviewService } from './food-cost.service';
import { BreakfastForecastService } from './forecast.service';
import { KitchenController } from './kitchen.controller';

/** Phase 126: bếp: dự báo suất ăn sáng 18:00, rà giá vốn món theo tuần */
@Module({ controllers: [KitchenController], providers: [BreakfastForecastService, FoodCostReviewService], exports: [BreakfastForecastService, FoodCostReviewService] })
export class KitchenModule {}
