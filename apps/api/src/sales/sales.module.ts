import { Module } from '@nestjs/common';
import { ReservationsModule } from '../reservations/reservations.module';
import { ProductionController } from './production.controller';
import { ProductionService } from './production.service';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';
import { AllotmentReleaseService } from './allotment-release.service';

@Module({ imports: [ReservationsModule], controllers: [SalesController, ProductionController], providers: [SalesService, ProductionService, AllotmentReleaseService], exports: [SalesService] })
export class SalesModule {}
