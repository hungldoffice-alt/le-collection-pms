import { Module } from '@nestjs/common';
import { EInvoiceModule } from '../einvoice/einvoice.module';
import { IntegrationHealthController } from './integration-health.controller';
import { IntegrationHealthService } from './integration-health.service';

/** Phase 132: sức khoẻ kết nối ngoài, tự chạy lại hàng đợi trễ, báo quản trị khi sự cố kéo dài */
@Module({ imports: [EInvoiceModule], controllers: [IntegrationHealthController], providers: [IntegrationHealthService] })
export class IntegrationHealthModule {}
