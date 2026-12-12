import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuditService } from './audit.service';
import { IdempotencyInterceptor } from './idempotency.interceptor';

@Global()
@Module({ providers: [AuditService, { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor }], exports: [AuditService] })
export class CommonModule {}
