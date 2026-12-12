import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuditService } from './audit.service';
import { ExportService } from './export.service';
import { IdempotencyInterceptor } from './idempotency.interceptor';

@Global()
@Module({ providers: [AuditService, ExportService, { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor }], exports: [AuditService, ExportService] })
export class CommonModule {}
