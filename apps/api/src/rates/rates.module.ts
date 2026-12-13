import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { PackageEntitlementsController, PackageEntitlementsService } from './package-entitlements';
import { RatesController } from './rates.controller';
import { RatesService } from './rates.service';
import { YieldController, YieldService } from './yield.controller';

@Module({ imports: [FolioModule], controllers: [RatesController, YieldController, PackageEntitlementsController], providers: [RatesService, YieldService, PackageEntitlementsService] })
export class RatesModule {}
