import { Module } from '@nestjs/common';
import { BankReconController } from './bank-recon.controller';
import { BankReconService } from './bank-recon.service';
import { CashForecastController } from './cash-forecast.controller';
import { CashForecastService } from './cash-forecast.service';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { LeaseAccrualService } from './lease-accrual.service';
import { StatutoryModule } from '../statutory/statutory.module';
import { TaxProvisionController, TaxProvisionService } from './tax-provision';
import { WorkingCapitalController, WorkingCapitalService } from './working-capital';

@Module({ imports: [StatutoryModule], controllers: [FinanceController, BankReconController, CashForecastController, TaxProvisionController, WorkingCapitalController], providers: [FinanceService, BankReconService, CashForecastService, LeaseAccrualService, TaxProvisionService, WorkingCapitalService], exports: [CashForecastService, TaxProvisionService] })
export class FinanceModule {}
