import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Role } from '@lc/db';
import { AUTOMATION_TRIGGERS } from '@lc/shared';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AutomationService } from './automation.service';

export class AutomationRuleDto {
  /** Có mã = tạo phiên bản mới của quy tắc đó (bản đang dùng ngừng, giữ lịch sử) */
  @IsOptional() @Matches(/^[A-Z0-9_-]{2,20}$/i) code?: string;
  @IsString() @MinLength(3) @MaxLength(120) name!: string;
  @IsIn(AUTOMATION_TRIGGERS) trigger!: string;
  @IsOptional() @IsIn(['ALL', 'ANY']) match?: string;
  /** Kiểm chi tiết bằng validateRuleDef (trường, phép so sánh, giá trị theo danh sách) */
  @IsArray() @ArrayMaxSize(10) @IsObject({ each: true }) conditions!: { field: string; op: string; value?: unknown }[];
  @IsArray() @ArrayMaxSize(5) @IsObject({ each: true }) actions!: { kind: string; params?: Record<string, unknown> }[];
  @IsOptional() @IsInt() @Min(1) @Max(1000) maxRunsPerDay?: number;
}

export class AutomationPreviewDto extends AutomationRuleDto {
  @IsString() @MinLength(3) @MaxLength(40) reservationCode!: string;
}

/** Phase 124: quy tắc tự động theo cơ sở */
@Controller()
export class AutomationController {
  constructor(private readonly svc: AutomationService) {}

  @Allow([Role.MANAGER], 'param:propertyId') @Perm('SYS.AUTOMATION') @Get('properties/:propertyId/automation-rules')
  list(@Param('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    return this.svc.list(pid, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId') @Perm('SYS.AUTOMATION') @Post('properties/:propertyId/automation-rules')
  save(@Param('propertyId') pid: string, @Body() dto: AutomationRuleDto, @CurrentUser() u: AuthUser) {
    return this.svc.save(pid, dto, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId') @Perm('SYS.AUTOMATION') @Post('properties/:propertyId/automation-rules/preview')
  preview(@Param('propertyId') pid: string, @Body() dto: AutomationPreviewDto, @CurrentUser() u: AuthUser) {
    return this.svc.preview(pid, dto, u);
  }

  @Allow([Role.MANAGER], 'any') @Post('automation-rules/:id/deactivate')
  deactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.svc.deactivate(id, u);
  }
}
