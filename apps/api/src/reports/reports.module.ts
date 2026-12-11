import { Module } from '@nestjs/common';
import { ReportMailerService } from './report-mailer.service';
import { ReportSchedulesController } from './report-schedules.controller';
import { ReportSchedulesService } from './report-schedules.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({ controllers: [ReportsController, ReportSchedulesController], providers: [ReportsService, ReportMailerService, ReportSchedulesService] })
export class ReportsModule {}
