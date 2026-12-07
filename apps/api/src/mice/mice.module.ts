import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { MiceController } from './mice.controller';
import { MiceService } from './mice.service';

@Module({ imports: [ReservationsModule, FolioModule], controllers: [MiceController], providers: [MiceService] })
export class MiceModule {}
