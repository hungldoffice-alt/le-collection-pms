import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { PurchasingService } from './purchasing.service';

@Module({ controllers: [InventoryController], providers: [InventoryService, PurchasingService], exports: [InventoryService] })
export class InventoryModule {}
