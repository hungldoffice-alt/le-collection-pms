import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { RatesController } from './rates.controller';
import { RatesService } from './rates.service';
import { YieldController, YieldService } from './yield.controller';

@Module({ imports: [FolioModule], controllers: [RatesController, YieldController], providers: [RatesService, YieldService] })
export class RatesModule {}
