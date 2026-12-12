import { Module } from '@nestjs/common';
import { ReservationsModule } from '../reservations/reservations.module';
import { FolioModule } from '../folio/folio.module';
import { HousekeepingController } from './housekeeping.controller';
import { HousekeepingService } from './housekeeping.service';

@Module({ imports: [ReservationsModule, FolioModule], controllers: [HousekeepingController], providers: [HousekeepingService] })
export class HousekeepingModule {}
