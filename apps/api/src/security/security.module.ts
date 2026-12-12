import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { AnomalyService } from './anomaly.service';
import { AiApprovalsService } from './ai-approvals.service';
import { SecurityController } from './security.controller';

@Module({ imports: [RealtimeModule], controllers: [SecurityController], providers: [AnomalyService, AiApprovalsService], exports: [AnomalyService] })
export class SecurityModule {}
