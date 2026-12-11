import { Module } from '@nestjs/common';
import { ReportMailerService } from './report-mailer.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({ controllers: [ReportsController], providers: [ReportsService, ReportMailerService] })
export class ReportsModule {}
