import { Module } from '@nestjs/common';
import { BrandFeeService } from './brand-fee.service';
import { FeasibilityService } from './feasibility.service';
import { StrategyController } from './strategy.controller';

@Module({ controllers: [StrategyController], providers: [FeasibilityService, BrandFeeService] })
export class StrategyModule {}
