import { Module } from '@nestjs/common';
import { ConfigController } from './config.controller';
import { ConfigService } from './config.service';
import { PropertySetupService } from './property-setup.service';

@Module({ controllers: [ConfigController], providers: [ConfigService, PropertySetupService] })
export class PmsConfigModule {}
