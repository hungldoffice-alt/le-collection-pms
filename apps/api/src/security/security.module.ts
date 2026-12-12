import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { AnomalyService } from './anomaly.service';
import { AiApprovalsService } from './ai-approvals.service';
import { AuditChainService } from './audit-chain.service';
import { SecurityController } from './security.controller';

@Module({ imports: [RealtimeModule], controllers: [SecurityController], providers: [AnomalyService, AiApprovalsService, AuditChainService], exports: [AnomalyService, AuditChainService] })
export class SecurityModule {}
