import { Global, Module } from '@nestjs/common';
import { lockProviderFromEnv, SMART_LOCK_PROVIDER } from './provider';
import { LockHealthController, LockHealthService } from './lock-health';
import { SmartLockController } from './smart-lock.controller';
import { SmartLockService } from './smart-lock.service';

@Global()
@Module({ controllers: [SmartLockController, LockHealthController], providers: [SmartLockService, LockHealthService, { provide: SMART_LOCK_PROVIDER, useFactory: lockProviderFromEnv }], exports: [SmartLockService, LockHealthService] })
export class SmartLockModule {}
