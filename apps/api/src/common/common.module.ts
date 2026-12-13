import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuditService } from './audit.service';
import { ExportService } from './export.service';
import { IdempotencyInterceptor } from './idempotency.interceptor';
import { PanRedactInterceptor } from './pan-redact.interceptor';
import { LockdownState } from './lockdown-state';
import { MaintenanceState } from './maintenance-state';
import { ShutdownService } from './shutdown.service';

@Global()
@Module({ providers: [AuditService, ExportService, LockdownState, MaintenanceState, ShutdownService, { provide: APP_INTERCEPTOR, useClass: PanRedactInterceptor }, { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor }], exports: [AuditService, ExportService, LockdownState, MaintenanceState] })
export class CommonModule {}
