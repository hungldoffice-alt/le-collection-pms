import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PaymentAccountsService } from './payment-accounts';

@Module({ imports: [FolioModule], controllers: [PaymentsController], providers: [PaymentsService, PaymentAccountsService], exports: [PaymentsService] })
export class PaymentsModule {}
