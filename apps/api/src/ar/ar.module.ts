import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { ArController } from './ar.controller';
import { ArService } from './ar.service';

@Module({ imports: [FolioModule], controllers: [ArController], providers: [ArService], exports: [ArService] })
export class ArModule {}
