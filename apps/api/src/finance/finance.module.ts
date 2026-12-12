import { Module } from '@nestjs/common';
import { BankReconController } from './bank-recon.controller';
import { BankReconService } from './bank-recon.service';
import { CashForecastController } from './cash-forecast.controller';
import { CashForecastService } from './cash-forecast.service';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { LeaseAccrualService } from './lease-accrual.service';

@Module({ controllers: [FinanceController, BankReconController, CashForecastController], providers: [FinanceService, BankReconService, CashForecastService, LeaseAccrualService], exports: [CashForecastService] })
export class FinanceModule {}
