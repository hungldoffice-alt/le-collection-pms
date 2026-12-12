import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { NightAuditController } from './night-audit.controller';
import { NightAuditService } from './night-audit.service';
import { AuditExceptionController } from './audit-exception.controller';
import { ExceptionScannerService } from './exception-scanner.service';

@Module({ imports: [FolioModule, ReservationsModule], controllers: [NightAuditController, AuditExceptionController], providers: [NightAuditService, ExceptionScannerService], exports: [ExceptionScannerService] })
export class NightAuditModule {}
