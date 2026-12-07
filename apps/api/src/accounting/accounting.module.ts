import { Global, Module } from '@nestjs/common';
import { AccountingController } from './accounting.controller';
import { AccountingService } from './accounting.service';
import { LedgerService } from './ledger.service';
import { PayablesController } from './payables.controller';
import { PayablesService } from './payables.service';
import { StatementsController } from './statements.controller';
import { StatementsService } from './statements.service';

/** Global: Night Audit, chia SC, hoa hồng ghi sổ qua LedgerService. */
@Global()
@Module({ controllers: [AccountingController, PayablesController, StatementsController], providers: [LedgerService, AccountingService, PayablesService, StatementsService], exports: [LedgerService] })
export class AccountingModule {}
