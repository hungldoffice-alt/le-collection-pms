import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { AnomalyService } from './anomaly.service';
import { AiApprovalsService } from './ai-approvals.service';
import { AuditChainService } from './audit-chain.service';
import { PanScanService } from './pan-scan.service';
import { SecurityController } from './security.controller';
import { LockdownService } from './lockdown.service';
import { MaintenanceWindowController, MaintenanceWindowService } from './maintenance-window';

@Module({ imports: [RealtimeModule], controllers: [SecurityController, MaintenanceWindowController], providers: [LockdownService, MaintenanceWindowService, AnomalyService, AiApprovalsService, AuditChainService, PanScanService], exports: [AnomalyService, AuditChainService] })
export class SecurityModule {}
