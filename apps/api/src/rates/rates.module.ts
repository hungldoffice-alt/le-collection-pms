import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { RatesController } from './rates.controller';
import { RatesService } from './rates.service';

@Module({ imports: [FolioModule], controllers: [RatesController], providers: [RatesService] })
export class RatesModule {}
