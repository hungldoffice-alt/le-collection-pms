import { Module } from '@nestjs/common';
import { ConciergeController } from './concierge.controller';
import { ConciergeService } from './concierge.service';
import { GuestRequestSlaService } from './sla.service';

@Module({ controllers: [ConciergeController], providers: [ConciergeService, GuestRequestSlaService] })
export class ConciergeModule {}
