import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { BookingController } from './booking.controller';
import { BookingService } from './booking.service';

@Module({ imports: [ReservationsModule, PaymentsModule], controllers: [BookingController], providers: [BookingService], exports: [BookingService] })
export class BookingModule {}
