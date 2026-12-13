import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { MaintenanceController } from './maintenance.controller';
import { MaintenanceService } from './maintenance.service';
import { SparesService } from './spares.service';

@Module({ imports: [RealtimeModule], controllers: [MaintenanceController], providers: [MaintenanceService, SparesService], exports: [MaintenanceService] })
export class MaintenanceModule {}
