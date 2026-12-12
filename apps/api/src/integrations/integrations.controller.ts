import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { WebhookStatus } from '@lc/db';
import { ArrayMaxSize, IsArray, IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { ApiKeyService } from './api-key.service';
import { OutboundWebhookService } from './outbound-webhook.service';

class WebhookQuery {
  @IsOptional() @IsEnum(WebhookStatus) status?: WebhookStatus;
  @IsOptional() @IsString() @MaxLength(60) topic?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}
class ReplayDto {
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids?: string[];
  @IsOptional() @IsString() @MaxLength(60) topic?: string;
}
class CreateKeyDto {
  @IsString() @MinLength(3) @MaxLength(80) name: string;
  @IsString() @Matches(/^[a-zA-Z0-9._-]{3,60}$/) username: string;
}
class RotateDto {
  @IsOptional() @IsInt() @Min(0) @Max(168) graceHours?: number;
}
class RevokeDto {
  @IsString() @MinLength(10) @MaxLength(200) reason: string;
}

/** Phase 68: hàng đợi webhook gửi đi (xem, gửi lại) và khoá API đối tác. Không khai @Allow: chỉ quản trị chuỗi. */
@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly hooks: OutboundWebhookService, private readonly keys: ApiKeyService) {}

  @Get('webhooks')
  list(@Query() q: WebhookQuery) {
    return this.hooks.list(q);
  }

  @HttpCode(200)
  @Post('webhooks/:id/replay')
  replayOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.hooks.replay([id], undefined, u);
  }

  @HttpCode(200)
  @Post('webhooks/replay')
  replay(@Body() dto: ReplayDto, @CurrentUser() u: AuthUser) {
    return this.hooks.replay(dto.ids ?? null, dto.topic, u);
  }

  @Get('api-keys')
  listKeys() {
    return this.keys.list();
  }

  @Post('api-keys')
  create(@Body() dto: CreateKeyDto, @CurrentUser() u: AuthUser) {
    return this.keys.create(dto, u);
  }

  @HttpCode(200)
  @Post('api-keys/:id/rotate')
  rotate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RotateDto, @CurrentUser() u: AuthUser) {
    return this.keys.rotate(id, dto.graceHours, u);
  }

  @HttpCode(200)
  @Post('api-keys/:id/expire-old')
  expireOld(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.keys.expireSecondary(id, u);
  }

  @HttpCode(200)
  @Post('api-keys/:id/revoke')
  revoke(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RevokeDto, @CurrentUser() u: AuthUser) {
    return this.keys.revoke(id, dto.reason, u);
  }
}
