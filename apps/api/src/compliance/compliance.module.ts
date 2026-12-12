import { Module } from '@nestjs/common';
import { ComplianceController } from './compliance.controller';
import { PrivacyService } from './privacy.service';
import { ResidenceAlertService } from './residence-alert.service';
import { ResidenceService } from './residence.service';

@Module({ controllers: [ComplianceController], providers: [ResidenceService, ResidenceAlertService, PrivacyService] })
export class ComplianceModule {}
