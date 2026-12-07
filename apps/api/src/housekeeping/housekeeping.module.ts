import { Module } from '@nestjs/common';
import { ReservationsModule } from '../reservations/reservations.module';
import { HousekeepingController } from './housekeeping.controller';
import { HousekeepingService } from './housekeeping.service';

@Module({ imports: [ReservationsModule], controllers: [HousekeepingController], providers: [HousekeepingService] })
export class HousekeepingModule {}
