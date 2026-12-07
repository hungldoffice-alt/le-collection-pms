import { Module } from '@nestjs/common';
import { ComplianceController } from './compliance.controller';
import { PrivacyService } from './privacy.service';
import { ResidenceService } from './residence.service';

@Module({ controllers: [ComplianceController], providers: [ResidenceService, PrivacyService] })
export class ComplianceModule {}
