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
import { NoShowController, NoShowService } from './noshow.service';
import { RampUpController, RampUpService } from './ramp-up';
import { TentativeSweeper } from './tentative-sweeper';

@Module({ imports: [FolioModule], controllers: [ReservationsController, ForceMajeureController, NoShowController, RampUpController], providers: [ReservationsService, InventoryService, DashboardService, FrontDeskService, ReservationExtrasService, OverbookService, ForceMajeureService, NoShowService, RampUpService, TentativeSweeper], exports: [InventoryService, ReservationsService] })
export class ReservationsModule {}
