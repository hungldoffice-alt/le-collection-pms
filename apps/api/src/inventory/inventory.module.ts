import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { ProcurementController } from './procurement.controller';
import { ProcurementService } from './procurement.service';
import { PurchasingService } from './purchasing.service';
import { LocalPurchaseController, LocalPurchaseService } from './local-purchase';

@Module({ controllers: [InventoryController, ProcurementController, LocalPurchaseController], providers: [InventoryService, PurchasingService, ProcurementService, LocalPurchaseService], exports: [InventoryService] })
export class InventoryModule {}
