import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import type { Request } from 'express';
import { Role } from '@lc/db';
import { ArrayMaxSize, IsArray, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

class NetworkDto {
  @IsArray() @ArrayMaxSize(20) @Matches(/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}\/([0-9]|[12]\d|3[0-2])$/, { each: true, message: 'Dải mạng dạng 192.168.1.0/24' }) allowedIpCidrs!: string[];
  @IsString() @Length(10, 300) reason!: string;
}
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AnomalyService } from './anomaly.service';
import { AiApprovalsService } from './ai-approvals.service';
import { AuditChainService } from './audit-chain.service';
import { PanScanService } from './pan-scan.service';
import { isAiAgent } from './ai-gate';
import { LockdownService } from './lockdown.service';

class RefundAlertDto {
  /** Bỏ trống hoặc null = tắt mức đó */
  @IsOptional() @Matches(/^[1-9]\d{0,14}$/, { message: 'Mức cảnh báo là số tiền VND lớn hơn 0' }) singleLimit?: string | null;
  @IsOptional() @Matches(/^[1-9]\d{0,14}$/, { message: 'Mức cảnh báo là số tiền VND lớn hơn 0' }) shiftLimit?: string | null;
  @IsString() @Length(10, 300) reason!: string;
}

class LockdownDto {
  @IsString() @Length(10, 500) reason!: string;
}
class LockdownEndDto {
  @IsString() @Length(10, 500) note!: string;
}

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
    private readonly lockdown: LockdownService,
    private readonly pan: PanScanService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Phase 64: dải mạng nội bộ của từng cơ sở (lễ tân / thu ngân chỉ thu chi, tải file trong dải này) */
  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.SECURITY')
  @Get('security/network')
  network() {
    return this.prisma.property.findMany({ select: { id: true, name: true, allowedIpCidrs: true }, orderBy: { id: 'asc' } });
  }

  /** Chỉ quản trị chuỗi (không khai @Allow). Danh sách rỗng = bỏ giới hạn. */
  @HttpCode(200)
  @Put('config/properties/:id/network')
  async setNetwork(@Param('id') id: string, @Body() dto: NetworkDto, @CurrentUser() u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.property.findUniqueOrThrow({ where: { id }, select: { allowedIpCidrs: true } });
      const p = await tx.property.update({ where: { id }, data: { allowedIpCidrs: dto.allowedIpCidrs }, select: { id: true, allowedIpCidrs: true } });
      await this.audit.log(tx, { actor: u.username, propertyId: id, action: 'security.network_set', entity: 'property', entityId: id, before, after: { allowedIpCidrs: dto.allowedIpCidrs, reason: dto.reason }, sensitive: true });
      return p;
    });
  }

  /** Mức cảnh báo hoàn tiền từng cơ sở (chưa đặt = tắt) */
  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.SECURITY')
  @Get('security/refund-alert')
  async refundAlert() {
    const ps = await this.prisma.property.findMany({ select: { id: true, name: true, refundAlert: { select: { singleLimit: true, shiftLimit: true } } }, orderBy: { id: 'asc' } });
    return ps.map((p) => ({ id: p.id, name: p.name, singleLimit: p.refundAlert?.singleLimit?.toString() ?? null, shiftLimit: p.refundAlert?.shiftLimit?.toString() ?? null }));
  }

  /** Chỉ quản trị chuỗi (không khai @Allow). Con số do chủ dự án và kế toán trưởng chốt; máy chủ không tự đặt mức nào. */
  @HttpCode(200)
  @Put('config/properties/:id/refund-alert')
  async setRefundAlert(@Param('id') id: string, @Body() dto: RefundAlertDto, @CurrentUser() u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.property.findUniqueOrThrow({ where: { id }, select: { id: true } });
      const before = await tx.refundAlertSetting.findUnique({ where: { propertyId: id }, select: { singleLimit: true, shiftLimit: true } });
      const data = { singleLimit: dto.singleLimit ? BigInt(dto.singleLimit) : null, shiftLimit: dto.shiftLimit ? BigInt(dto.shiftLimit) : null, updatedBy: u.username };
      await tx.refundAlertSetting.upsert({ where: { propertyId: id }, create: { propertyId: id, ...data }, update: data });
      const show = (x: { singleLimit: bigint | null; shiftLimit: bigint | null } | null) => ({ singleLimit: x?.singleLimit?.toString() ?? null, shiftLimit: x?.shiftLimit?.toString() ?? null });
      await this.audit.log(tx, { actor: u.username, propertyId: id, action: 'security.refund_alert_set', entity: 'property', entityId: id, before: show(before), after: { ...show(data), reason: dto.reason }, sensitive: true });
      return { id, ...show(data) };
    });
  }

  /** Phase 62: quét CSDL tìm số thẻ đầy đủ (PCI-DSS). Chỉ trả vị trí và 4 số cuối. */
  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.SECURITY')
  @Get('security/pan-scan')
  panScan(@CurrentUser() u: AuthUser) {
    return this.pan.scan(u);
  }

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

  // Phase 76: khoá khẩn cấp. Không khai báo @Allow = chỉ ADMIN.
  @Get('security/lockdown')
  lockdownStatus() {
    return this.lockdown.status();
  }

  @Perm('SYS.LOCKDOWN')
  @HttpCode(200)
  @Post('security/lockdown')
  startLockdown(@Body() dto: LockdownDto, @CurrentUser() u: AuthUser) {
    return this.lockdown.start(dto.reason, u);
  }

  @Perm('SYS.LOCKDOWN')
  @HttpCode(200)
  @Post('security/lockdown/end')
  endLockdown(@Body() dto: LockdownEndDto, @CurrentUser() u: AuthUser) {
    return this.lockdown.end(dto.note, u);
  }
}
