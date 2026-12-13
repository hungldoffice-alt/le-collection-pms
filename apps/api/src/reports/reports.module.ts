import { Module } from '@nestjs/common';
import { ReportMailerService } from './report-mailer.service';
import { ReportSchedulesController } from './report-schedules.controller';
import { ReportSchedulesService } from './report-schedules.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { SegmentMarginController, SegmentMarginService } from './segment-margin';
import { RiskRegisterController, RiskRegisterService } from './risk-register';
import { StatutoryModule } from '../statutory/statutory.module';

@Module({ imports: [StatutoryModule], controllers: [ReportsController, ReportSchedulesController, SegmentMarginController, RiskRegisterController], providers: [ReportsService, ReportMailerService, ReportSchedulesService, SegmentMarginService, RiskRegisterService], exports: [ReportsService] })
export class ReportsModule {}
