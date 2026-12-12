import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { ProcurementController } from './procurement.controller';
import { ProcurementService } from './procurement.service';
import { PurchasingService } from './purchasing.service';

@Module({ controllers: [InventoryController, ProcurementController], providers: [InventoryService, PurchasingService, ProcurementService], exports: [InventoryService] })
export class InventoryModule {}
