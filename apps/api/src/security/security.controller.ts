import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Role } from '@lc/db';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AnomalyService } from './anomaly.service';
import { AiApprovalsService } from './ai-approvals.service';
import { AuditChainService } from './audit-chain.service';
import { isAiAgent } from './ai-gate';

class AckDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** Phase 23: cảnh báo bất thường cho quản lý (quyền SYS.SECURITY) */
@Controller()
export class SecurityController {
  constructor(
    private readonly anomaly: AnomalyService,
    private readonly ai: AiApprovalsService,
    private readonly chain: AuditChainService,
  ) {}

  /** Phase 39: tình trạng chuỗi băm nhật ký (kiểm tra lại toàn chuỗi). Quản lý, kế toán, kiểm toán độc lập. */
  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any')
  @Get('security/audit-chain')
  chainStatus() {
    return this.chain.status();
  }

  /** Niêm phong ngay (bình thường máy chủ tự niêm phong mỗi phút). Chỉ quản trị. */
  @Post('security/audit-chain/seal')
  @HttpCode(200)
  sealNow() {
    return this.chain.seal();
  }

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

  /** Phase 27: thao tác trợ lý AI chờ duyệt */
  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.AI.APPROVE')
  @Get('ai-approvals')
  aiList(@CurrentUser() u: AuthUser, @Query('status') status?: string) {
    return this.ai.list(u, status);
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.AI.APPROVE')
  @Post('ai-approvals/:id/approve')
  @HttpCode(200)
  aiApprove(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AckDto, @CurrentUser() u: AuthUser, @Req() req: Request) {
    return this.ai.decide(id, true, u, dto.note, isAiAgent(req));
  }

  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.AI.APPROVE')
  @Post('ai-approvals/:id/reject')
  @HttpCode(200)
  aiReject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AckDto, @CurrentUser() u: AuthUser, @Req() req: Request) {
    return this.ai.decide(id, false, u, dto.note, isAiAgent(req));
  }
}
