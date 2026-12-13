import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { ProductionController } from './production.controller';
import { ProductionService } from './production.service';
import { WaterTraceController, WaterTraceService } from './water-trace';

@Module({ imports: [InventoryModule], controllers: [ProductionController, WaterTraceController], providers: [ProductionService, WaterTraceService] })
export class ProductionModule {}
