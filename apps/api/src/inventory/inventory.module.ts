import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { ProcurementController } from './procurement.controller';
import { ProcurementService } from './procurement.service';
import { PurchasingService } from './purchasing.service';
import { LocalPurchaseController, LocalPurchaseService } from './local-purchase';
import { PriceGuardController, PriceGuardService } from './price-guard';

@Module({ controllers: [InventoryController, ProcurementController, LocalPurchaseController, PriceGuardController], providers: [InventoryService, PurchasingService, ProcurementService, LocalPurchaseService, PriceGuardService], exports: [InventoryService, PriceGuardService] })
export class InventoryModule {}
