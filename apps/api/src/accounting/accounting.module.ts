import { Global, Module } from '@nestjs/common';
import { AccountingController } from './accounting.controller';
import { AccountingService } from './accounting.service';
import { LedgerService } from './ledger.service';

/** Global: Night Audit, chia SC, hoa hồng ghi sổ qua LedgerService. */
@Global()
@Module({ controllers: [AccountingController], providers: [LedgerService, AccountingService], exports: [LedgerService] })
export class AccountingModule {}
