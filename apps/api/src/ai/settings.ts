import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Put } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, Max, Min, ValidateIf } from 'class-validator';
import { Role } from '@lc/db';
import { AI_OCR_MODES, AI_PROVIDER_LABEL, vnToday, type AiOcrMode } from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiGatewayService } from './gateway.service';

/** Mọi vai trò làm việc tại cơ sở (để biết có hiện nút AI hay không) */
export const AI_STAFF = [Role.FRONT_OFFICE, Role.MANAGER, Role.ACCOUNTANT, Role.SALES, Role.HOUSEKEEPING, Role.HR, Role.STOREKEEPER, Role.SPA, Role.FNB];

export class AiSettingsDto {
  @IsBoolean() enabled: boolean;
  @IsIn(AI_OCR_MODES as unknown as string[]) ocrMode: AiOcrMode;
  @IsBoolean() copilotEnabled: boolean;
  @IsBoolean() conciergeEnabled: boolean;
  /** null = theo AI_DAILY_TOKEN_CAP; 0 = chặn hẳn */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsInt() @Min(0) @Max(50_000_000) dailyTokenCap: number | null;
}

@Injectable()
export class AiSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gw: AiGatewayService,
  ) {}

  /** Nút AI nào hiện được ở cơ sở này cho người dùng này (không trả khoá, không trả mô hình) */
  async status(propertyId: string, u: AuthUser) {
    const st = await this.gw.state(propertyId);
    const why = this.gw.unavailable(st);
    const feature = (on: boolean, perm: string, off: string) => {
      if (why) return { available: false, reason: why };
      if (!on) return { available: false, reason: off };
      if (!hasPerm(u, perm, propertyId)) return { available: false, reason: 'Tài khoản chưa được cấp quyền dùng tính năng này' };
      return { available: true, reason: null };
    };
    return {
      propertyId,
      provider: st.provider ? AI_PROVIDER_LABEL[st.provider as keyof typeof AI_PROVIDER_LABEL] : null,
      ocr: feature(st.ocrMode === 'FALLBACK', 'AI.OCR', 'Đọc giấy tờ bằng AI đang tắt ở cơ sở này'),
      copilot: feature(st.copilotEnabled, 'AI.COPILOT', 'Trợ lý AI điều hành đang tắt ở cơ sở này'),
      concierge: feature(st.conciergeEnabled, 'AI.CONCIERGE', 'Lễ tân AI đang tắt ở cơ sở này'),
    };
  }

  /** Bảng cài đặt: các cơ sở người dùng được quản lý AI, mức dùng hôm nay và 7 ngày */
  async list(u: AuthUser) {
    const cfg = this.gw.config();
    const props = (await this.prisma.property.findMany({ where: { status: { not: 'CLOSED' } }, select: { id: true, name: true }, orderBy: { id: 'asc' } })).filter((p) => hasPerm(u, 'AI.SETTINGS', p.id));
    const since = new Date(Date.parse(vnToday() + 'T00:00:00Z') - 6 * 86_400_000);
    const usage = props.length
      ? await this.prisma.aiUsageLog.groupBy({ by: ['propertyId', 'feature', 'status'], where: { propertyId: { in: props.map((p) => p.id) }, day: { gte: since } }, _sum: { inputTokens: true, outputTokens: true }, _count: { _all: true } })
      : [];
    const rows = await Promise.all(
      props.map(async (p) => {
        const st = await this.gw.state(p.id);
        const mine = usage.filter((x) => x.propertyId === p.id);
        return {
          propertyId: p.id,
          name: p.name,
          enabled: st.enabled,
          ocrMode: st.ocrMode,
          copilotEnabled: st.copilotEnabled,
          conciergeEnabled: st.conciergeEnabled,
          dailyTokenCap: st.dailyTokenCap,
          customCap: (await this.prisma.aiSetting.findUnique({ where: { propertyId: p.id }, select: { dailyTokenCap: true } }))?.dailyTokenCap != null,
          usedToday: st.usedToday,
          week: (['OCR', 'COPILOT', 'CONCIERGE'] as const).map((f) => {
            const xs = mine.filter((x) => x.feature === f);
            return { feature: f, calls: xs.reduce((a, x) => a + x._count._all, 0), failed: xs.filter((x) => x.status !== 'OK').reduce((a, x) => a + x._count._all, 0), tokens: xs.reduce((a, x) => a + (x._sum.inputTokens ?? 0) + (x._sum.outputTokens ?? 0), 0) };
          }),
        };
      }),
    );
    return {
      configured: !cfg.problem,
      problem: cfg.problem,
      provider: cfg.provider ? AI_PROVIDER_LABEL[cfg.provider] : null,
      models: cfg.problem ? null : cfg.models,
      defaultDailyTokenCap: cfg.defaultDailyTokenCap,
      properties: rows,
    };
  }

  async update(propertyId: string, dto: AiSettingsDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.aiSetting.findUnique({ where: { propertyId } });
      const data = { enabled: dto.enabled, ocrMode: dto.ocrMode, copilotEnabled: dto.copilotEnabled, conciergeEnabled: dto.conciergeEnabled, dailyTokenCap: dto.dailyTokenCap ?? null, updatedBy: u.username };
      const after = await tx.aiSetting.upsert({ where: { propertyId }, create: { propertyId, ...data }, update: data });
      const pick = (s: typeof before) => (s ? { enabled: s.enabled, ocrMode: s.ocrMode, copilotEnabled: s.copilotEnabled, conciergeEnabled: s.conciergeEnabled, dailyTokenCap: s.dailyTokenCap } : null);
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'ai.settings_update', entity: 'ai_setting', entityId: propertyId, before: pick(before), after: pick(after), sensitive: true });
      return pick(after);
    });
  }

  /** Tắt khẩn cấp: tắt AI ở mọi cơ sở người dùng được quản lý */
  async pauseAll(u: AuthUser) {
    const props = (await this.prisma.property.findMany({ select: { id: true } })).filter((p) => hasPerm(u, 'AI.SETTINGS', p.id)).map((p) => p.id);
    await this.prisma.$transaction(async (tx) => {
      for (const propertyId of props) {
        await tx.aiSetting.upsert({ where: { propertyId }, create: { propertyId, enabled: false, updatedBy: u.username }, update: { enabled: false, updatedBy: u.username } });
      }
      await this.audit.log(tx, { actor: u.username, action: 'ai.pause_all', entity: 'ai_setting', after: { properties: props }, sensitive: true });
    });
    return { paused: props.length };
  }
}

@Controller()
export class AiSettingsController {
  constructor(private readonly svc: AiSettingsService) {}

  @Allow(AI_STAFF, 'param:propertyId') @Get('properties/:propertyId/ai/status')
  status(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.svc.status(pid, u);
  }
  @Allow([Role.MANAGER], 'any') @Perm('AI.SETTINGS') @Get('ai/settings')
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u);
  }
  @Allow([Role.MANAGER], 'param:propertyId') @Perm('AI.SETTINGS') @Put('properties/:propertyId/ai/settings')
  update(@Param('propertyId') pid: string, @Body() dto: AiSettingsDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(pid, dto, u);
  }
  @Allow([Role.MANAGER], 'any') @Perm('AI.SETTINGS') @Post('ai/settings/pause-all') @HttpCode(200)
  pauseAll(@CurrentUser() u: AuthUser) {
    return this.svc.pauseAll(u);
  }
}
