import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { LaundryController } from './laundry.controller';
import { LaundryOrdersController, LaundryOrdersService } from './laundry-orders';
import { LaundryService } from './laundry.service';
import { LinenStockService } from './linen-stock.service';

@Module({ imports: [FolioModule], controllers: [LaundryController, LaundryOrdersController], providers: [LaundryService, LinenStockService, LaundryOrdersService], exports: [LinenStockService] })
export class LaundryModule {}
