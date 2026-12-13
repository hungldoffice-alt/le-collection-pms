import { Module } from '@nestjs/common';
import { ReportMailerService } from './report-mailer.service';
import { ReportSchedulesController } from './report-schedules.controller';
import { ReportSchedulesService } from './report-schedules.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { SegmentMarginController, SegmentMarginService } from './segment-margin';

@Module({ controllers: [ReportsController, ReportSchedulesController, SegmentMarginController], providers: [ReportsService, ReportMailerService, ReportSchedulesService, SegmentMarginService] })
export class ReportsModule {}
