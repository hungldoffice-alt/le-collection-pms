import { PmsConfigModule } from './config/config.module';
import { RevenueModule } from './revenue/revenue.module';
import { BreakfastModule } from './breakfast/breakfast.module';
import { InboxModule } from './inbox/inbox.module';
import { RatesModule } from './rates/rates.module';
import { InventoryModule } from './inventory/inventory.module';
import { ArModule } from './ar/ar.module';
import { ReportsModule } from './reports/reports.module';
import { MessagingModule } from './messaging/messaging.module';
import { ConciergeModule } from './concierge/concierge.module';
import { Module } from '@nestjs/common';
import { EInvoiceModule } from './einvoice/einvoice.module';
import { AuthModule } from './auth/auth.module';
import { BookingModule } from './booking/booking.module';
import { CommonModule } from './common/common.module';
import { HousekeepingModule } from './housekeeping/housekeeping.module';
import { SpaModule } from './spa/spa.module';
import { FnbModule } from './fnb/fnb.module';
import { VouchersModule } from './vouchers/vouchers.module';
import { ComplianceModule } from './compliance/compliance.module';
import { GuestsModule } from './guests/guests.module';
import { SalesModule } from './sales/sales.module';
import { MiceModule } from './mice/mice.module';
import { AccountingModule } from './accounting/accounting.module';
import { HrModule } from './hr/hr.module';
import { RedisModule } from './redis/redis.module';
import { AssetsModule } from './assets/assets.module';
import { PayrollModule } from './payroll/payroll.module';
import { FolioModule } from './folio/folio.module';
import { NightAuditModule } from './night-audit/night-audit.module';
import { PaymentsModule } from './payments/payments.module';
import { PrismaModule } from './prisma/prisma.module';
import { RealtimeModule } from './realtime/realtime.module';
import { PropertiesController } from './properties/properties.controller';
import { ReservationsModule } from './reservations/reservations.module';

@Module({ imports: [PrismaModule, CommonModule, AuthModule, ReservationsModule, FolioModule, NightAuditModule, RealtimeModule, PaymentsModule, RedisModule, BookingModule, HousekeepingModule, SpaModule, FnbModule, HrModule, ComplianceModule, SalesModule, MiceModule, AccountingModule, ConciergeModule, MessagingModule, EInvoiceModule, RatesModule, InventoryModule, ArModule, ReportsModule, AssetsModule, GuestsModule, PayrollModule, InboxModule, PmsConfigModule, RevenueModule, BreakfastModule, VouchersModule], controllers: [PropertiesController] })
export class AppModule {}
