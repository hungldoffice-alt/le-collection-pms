import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { InspectionsController } from './inspections.controller';
import { InspectionsService } from './inspections.service';

@Module({ imports: [RealtimeModule], controllers: [InspectionsController], providers: [InspectionsService] })
export class InspectionsModule {}
