import { Module } from '@nestjs/common';
import { QaController } from './qa.controller';
import { QaService } from './qa.service';

/** Phase 119: kiểm định chất lượng thương hiệu + CAPA (MediaService, RealtimeGateway, OutboundWebhookService là global) */
@Module({ controllers: [QaController], providers: [QaService], exports: [QaService] })
export class QaModule {}
