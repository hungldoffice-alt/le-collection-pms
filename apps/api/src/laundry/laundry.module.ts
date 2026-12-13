import { Module } from '@nestjs/common';
import { LaundryController } from './laundry.controller';
import { LaundryService } from './laundry.service';
import { LinenStockService } from './linen-stock.service';

@Module({ controllers: [LaundryController], providers: [LaundryService, LinenStockService], exports: [LinenStockService] })
export class LaundryModule {}
