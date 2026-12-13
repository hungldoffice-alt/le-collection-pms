import { OpeningReadinessController, OpeningReadinessService } from './opening-readiness';
import { Module } from '@nestjs/common';
import { ConfigController } from './config.controller';
import { ConfigService } from './config.service';
import { PropertySetupService } from './property-setup.service';

@Module({ controllers: [ConfigController, OpeningReadinessController], providers: [ConfigService, PropertySetupService, OpeningReadinessService] })
export class PmsConfigModule {}
