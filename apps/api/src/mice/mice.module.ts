import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { MiceController } from './mice.controller';
import { MiceService } from './mice.service';
import { GroupsService } from './groups.service';
import { AttritionController, AttritionService } from './attrition';

@Module({ imports: [ReservationsModule, FolioModule], controllers: [MiceController, AttritionController], providers: [MiceService, GroupsService, AttritionService] })
export class MiceModule {}
