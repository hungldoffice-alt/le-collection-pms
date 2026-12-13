import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { ProcurementController } from './procurement.controller';
import { ProcurementService } from './procurement.service';
import { PurchasingService } from './purchasing.service';
import { LocalPurchaseController, LocalPurchaseService } from './local-purchase';
import { PriceGuardController, PriceGuardService } from './price-guard';
import { RebalanceController, RebalanceService } from './rebalance';
import { BrandSpecController, BrandSpecService } from './brand-spec';
import { PlanningModule } from '../planning/planning.module';

@Module({ imports: [PlanningModule], controllers: [InventoryController, ProcurementController, LocalPurchaseController, PriceGuardController, RebalanceController, BrandSpecController], providers: [InventoryService, PurchasingService, ProcurementService, LocalPurchaseService, PriceGuardService, RebalanceService, BrandSpecService], exports: [InventoryService, PriceGuardService] })
export class InventoryModule {}
