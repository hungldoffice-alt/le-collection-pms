import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AnomalyService } from './anomaly.service';

class AckDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** Phase 23: cảnh báo bất thường cho quản lý (quyền SYS.SECURITY) */
@Controller()
export class SecurityController {
  constructor(private readonly anomaly: AnomalyService) {}

  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.SECURITY')
  @Get('security/alerts')
  list(@Query('open') open?: string) {
    return this.anomaly.list({ open: open === '1' || open === 'true' });
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.SECURITY')
  @Post('security/alerts/:id/ack')
  @HttpCode(200)
  ack(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AckDto, @CurrentUser() u: AuthUser) {
    return this.anomaly.ack(id, u.username, dto.note);
  }

  /** Quét ngay (bình thường máy chủ tự quét mỗi 30 giây) */
  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.SECURITY')
  @Post('security/alerts/scan')
  @HttpCode(200)
  scan() {
    return this.anomaly.scan();
  }
}
