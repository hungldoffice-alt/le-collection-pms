import { Global, Module } from '@nestjs/common';
import { ApiKeyService } from './api-key.service';
import { IntegrationsController } from './integrations.controller';
import { OutboundWebhookService } from './outbound-webhook.service';

@Global()
@Module({ controllers: [IntegrationsController], providers: [OutboundWebhookService, ApiKeyService], exports: [OutboundWebhookService] })
export class IntegrationsModule {}
