import { Module } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { ReservationsController } from './reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({ controllers: [ReservationsController], providers: [ReservationsService, InventoryService], exports: [InventoryService] })
export class ReservationsModule {}
