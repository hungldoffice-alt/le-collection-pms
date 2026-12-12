import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { DashboardService } from './dashboard.service';
import { FrontDeskService } from './front-desk.service';
import { InventoryService } from './inventory.service';
import { ReservationExtrasService } from './reservation-extras.service';
import { ReservationsController } from './reservations.controller';
import { ReservationsService } from './reservations.service';
import { OverbookService } from './overbook.service';
import { ForceMajeureController } from './force-majeure.controller';
import { ForceMajeureService } from './force-majeure.service';

@Module({ imports: [FolioModule], controllers: [ReservationsController, ForceMajeureController], providers: [ReservationsService, InventoryService, DashboardService, FrontDeskService, ReservationExtrasService, OverbookService, ForceMajeureService], exports: [InventoryService, ReservationsService] })
export class ReservationsModule {}
