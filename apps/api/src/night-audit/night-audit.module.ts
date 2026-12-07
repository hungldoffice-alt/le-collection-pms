import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { NightAuditController } from './night-audit.controller';
import { NightAuditService } from './night-audit.service';

@Module({ imports: [FolioModule, ReservationsModule], controllers: [NightAuditController], providers: [NightAuditService] })
export class NightAuditModule {}
