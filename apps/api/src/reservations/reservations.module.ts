import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { DashboardService } from './dashboard.service';
import { FrontDeskService } from './front-desk.service';
import { InventoryService } from './inventory.service';
import { ReservationsController } from './reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({ imports: [FolioModule], controllers: [ReservationsController], providers: [ReservationsService, InventoryService, DashboardService, FrontDeskService], exports: [InventoryService, ReservationsService] })
export class ReservationsModule {}
