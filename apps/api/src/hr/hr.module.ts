import { Module } from '@nestjs/common';
import { HrController } from './hr.controller';
import { HrService } from './hr.service';
import { WorkforceController } from './workforce.controller';
import { WorkforceService } from './workforce.service';

@Module({ controllers: [HrController, WorkforceController], providers: [HrService, WorkforceService], exports: [WorkforceService] })
export class HrModule {}
