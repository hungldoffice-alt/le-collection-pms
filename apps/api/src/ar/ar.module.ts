import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { ArController } from './ar.controller';
import { ArService } from './ar.service';
import { CreditExposureService } from './credit-exposure';
import { DunningController } from './dunning.controller';
import { DunningService } from './dunning.service';

@Module({ imports: [FolioModule], controllers: [ArController, DunningController], providers: [ArService, DunningService, CreditExposureService], exports: [ArService, DunningService, CreditExposureService] })
export class ArModule {}
