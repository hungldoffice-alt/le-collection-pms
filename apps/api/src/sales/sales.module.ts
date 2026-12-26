import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { ProductionController } from './production.controller';
import { ProductionService } from './production.service';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';
import { AllotmentReleaseService } from './allotment-release.service';
import { AllotmentSettlementService } from './allotment-settlement.service';
import { WholesaleController } from './wholesale.controller';
import { WholesaleService } from './wholesale.service';
import { EContractsController, EContractsService } from './econtracts';

@Module({ imports: [ReservationsModule, FolioModule], controllers: [SalesController, ProductionController, WholesaleController, EContractsController], providers: [SalesService, ProductionService, AllotmentReleaseService, AllotmentSettlementService, WholesaleService, EContractsService], exports: [SalesService] })
export class SalesModule {}
