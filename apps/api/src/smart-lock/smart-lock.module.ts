import { Global, Module } from '@nestjs/common';
import { lockProviderFromEnv, SMART_LOCK_PROVIDER } from './provider';
import { SmartLockController } from './smart-lock.controller';
import { SmartLockService } from './smart-lock.service';

@Global()
@Module({ controllers: [SmartLockController], providers: [SmartLockService, { provide: SMART_LOCK_PROVIDER, useFactory: lockProviderFromEnv }], exports: [SmartLockService] })
export class SmartLockModule {}
