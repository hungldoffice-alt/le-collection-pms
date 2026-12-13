import { Module } from '@nestjs/common';
import { CapexController } from './capex.controller';
import { CapexRetentionController, CapexRetentionService } from './capex-retention';
import { CapexService } from './capex.service';

@Module({ controllers: [CapexController, CapexRetentionController], providers: [CapexService, CapexRetentionService] })
export class CapexModule {}
