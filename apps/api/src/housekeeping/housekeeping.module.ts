import { Module } from '@nestjs/common';
import { ReservationsModule } from '../reservations/reservations.module';
import { FolioModule } from '../folio/folio.module';
import { MediaModule } from '../media/media.module';
import { HousekeepingController } from './housekeeping.controller';
import { HousekeepingService } from './housekeeping.service';
import { HkCreditController, HkCreditService } from './credits';
import { HkMediaPurgeService, RoomChecksController, RoomChecksService } from './room-checks';

@Module({ imports: [ReservationsModule, FolioModule, MediaModule], controllers: [HousekeepingController, HkCreditController, RoomChecksController], providers: [HousekeepingService, HkCreditService, RoomChecksService, HkMediaPurgeService], exports: [HousekeepingService, RoomChecksService] })
export class HousekeepingModule {}
