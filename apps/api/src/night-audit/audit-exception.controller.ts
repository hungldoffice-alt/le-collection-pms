import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AuditExceptionStatus, Role } from '@lc/db';
import { IsEnum, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { ExceptionScannerService } from './exception-scanner.service';

class ExceptionQuery {
  @IsOptional() @IsEnum(AuditExceptionStatus) status?: AuditExceptionStatus;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;
}
class ClearDto {
  @IsString() @MinLength(10) @MaxLength(500) note: string;
}

/** Phase 67: ngoại lệ kiểm soát nội bộ sau Night Audit. Kiểm toán độc lập đọc được (như kế toán). */
@Controller()
export class AuditExceptionController {
  constructor(private readonly scanner: ExceptionScannerService) {}

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId')
  @Get('properties/:propertyId/audit-exceptions')
  list(@Param('propertyId') pid: string, @Query() q: ExceptionQuery) {
    return this.scanner.list(pid, { status: q.status, date: q.date as IsoDate | undefined });
  }

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'param:propertyId')
  @Perm('SYS.AUDIT.EXCEPTION')
  @HttpCode(200)
  @Post('properties/:propertyId/audit-exceptions/:id/clear')
  clear(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ClearDto, @CurrentUser() u: AuthUser) {
    return this.scanner.clear(pid, id, dto.note, u);
  }

  /** Quét lại một Night Audit (ví dụ sau khi sửa ngưỡng). Không tạo trùng phát hiện cũ. */
  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('SYS.AUDIT.EXCEPTION')
  @HttpCode(200)
  @Post('properties/:propertyId/night-audits/:id/scan-exceptions')
  async rescan(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.scanner.scan(id, new Date(), pid);
    if (!r) throw new BadRequestException('Không quét được');
    return r;
  }
}
