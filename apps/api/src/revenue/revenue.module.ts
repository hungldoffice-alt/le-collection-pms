import { Module } from '@nestjs/common';
import { ReservationsModule } from '../reservations/reservations.module';
import { RevenueController } from './revenue.controller';
import { RevenueService } from './revenue.service';

@Module({ imports: [ReservationsModule], controllers: [RevenueController], providers: [RevenueService] })
export class RevenueModule {}
