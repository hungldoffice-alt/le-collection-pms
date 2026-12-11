import { Module } from '@nestjs/common';
import { HrController } from './hr.controller';
import { DevelopmentController } from './development.controller';
import { HrService } from './hr.service';
import { TrainingService } from './training.service';
import { WorkforceController } from './workforce.controller';
import { WorkforceService } from './workforce.service';

@Module({ controllers: [HrController, WorkforceController, DevelopmentController], providers: [HrService, WorkforceService, TrainingService], exports: [WorkforceService] })
export class HrModule {}
