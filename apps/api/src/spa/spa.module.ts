import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { SpaController } from './spa.controller';
import { SpaService } from './spa.service';

@Module({ imports: [FolioModule], controllers: [SpaController], providers: [SpaService] })
export class SpaModule {}
