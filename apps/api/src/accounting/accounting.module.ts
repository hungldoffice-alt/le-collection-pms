import { DepositLedgerController, DepositLedgerService } from './deposit-ledger';
import { JournalExportController, JournalExportService } from './journal-export';
import { TaxAuditController, TaxAuditService } from './tax-audit';
import { TaxRulesController, TaxRulesService } from './tax-rules';
import { YearEndController, YearEndService } from './year-end';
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
@Module({ controllers: [AccountingController, PayablesController, StatementsController, JournalExportController, TaxAuditController, TaxRulesController, YearEndController, DepositLedgerController], providers: [LedgerService, AccountingService, PayablesService, StatementsService, JournalExportService, TaxAuditService, TaxRulesService, YearEndService, DepositLedgerService], exports: [LedgerService] })
export class AccountingModule {}
