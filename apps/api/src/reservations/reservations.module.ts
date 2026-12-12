import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { DashboardService } from './dashboard.service';
import { FrontDeskService } from './front-desk.service';
import { InventoryService } from './inventory.service';
import { ReservationExtrasService } from './reservation-extras.service';
import { ReservationsController } from './reservations.controller';
import { ReservationsService } from './reservations.service';
import { OverbookService } from './overbook.service';

@Module({ imports: [FolioModule], controllers: [ReservationsController], providers: [ReservationsService, InventoryService, DashboardService, FrontDeskService, ReservationExtrasService, OverbookService], exports: [InventoryService, ReservationsService] })
export class ReservationsModule {}
