import { Module } from '@nestjs/common';
import { AffiliatesController } from './affiliates.controller';
import { AffiliatesService } from './affiliates.service';

/** Phase 134: cộng tác viên giới thiệu, hoa hồng theo điều kiện thanh toán, sổ khấu trừ TNCN (LedgerService, ExportService là global) */
@Module({ controllers: [AffiliatesController], providers: [AffiliatesService], exports: [AffiliatesService] })
export class AffiliatesModule {}
