import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { FnbController } from './fnb.controller';
import { FnbService } from './fnb.service';

@Module({ imports: [FolioModule], controllers: [FnbController], providers: [FnbService] })
export class FnbModule {}
