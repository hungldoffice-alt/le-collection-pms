import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { BreakfastController } from './breakfast.controller';
import { BreakfastService } from './breakfast.service';

@Module({ imports: [FolioModule], controllers: [BreakfastController], providers: [BreakfastService] })
export class BreakfastModule {}
