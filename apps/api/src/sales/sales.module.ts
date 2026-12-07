import { Module } from '@nestjs/common';
import { ReservationsModule } from '../reservations/reservations.module';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';

@Module({ imports: [ReservationsModule], controllers: [SalesController], providers: [SalesService], exports: [SalesService] })
export class SalesModule {}
