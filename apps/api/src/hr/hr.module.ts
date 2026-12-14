import { TipController, TipService } from './tips';
import { ActingService, KeyRoleController, KeyRoleService } from './key-roles';
import { PreopeningHiringController, PreopeningHiringService } from './preopening-hiring';
import { Module } from '@nestjs/common';
import { HrController } from './hr.controller';
import { DevelopmentController } from './development.controller';
import { HrService } from './hr.service';
import { HrAlertService } from './hr-alert.service';
import { LaborForecastController, LaborForecastService } from './labor-forecast.service';
import { TrainingService } from './training.service';
import { WorkforceController } from './workforce.controller';
import { WorkforceService } from './workforce.service';
import { AttendanceImportService } from './attendance-import.service';

@Module({ controllers: [HrController, WorkforceController, DevelopmentController, LaborForecastController, TipController, KeyRoleController, PreopeningHiringController], providers: [AttendanceImportService, HrService, HrAlertService, LaborForecastService, WorkforceService, TrainingService, TipService, KeyRoleService, ActingService, PreopeningHiringService], exports: [WorkforceService, KeyRoleService] })
export class HrModule {}
