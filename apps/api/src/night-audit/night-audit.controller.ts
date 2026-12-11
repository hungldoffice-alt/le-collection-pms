import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Perm } from '../auth/decorators';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { RunNightAuditDto } from './dto';
import { NightAuditService } from './night-audit.service';

@Controller()
export class NightAuditController {
  constructor(private readonly na: NightAuditService) {}

  /** Danh sách việc còn tồn trước khi chốt ngày */
  @Allow(R.AUDIT, 'param:propertyId')
  @Get('properties/:propertyId/night-audit/preview')
  preview(@Param('propertyId') propertyId: string) {
    return this.na.preview(propertyId);
  }

  @Allow(R.AUDIT, 'param:propertyId')
  @Post('properties/:propertyId/night-audit')
  @Perm('FO.NA')
  run(@Param('propertyId') propertyId: string, @Body() dto: RunNightAuditDto, @CurrentUser() u?: AuthUser) {
    return this.na.run(propertyId, { markNoShows: dto.markNoShows }, u?.username);
  }

  @Allow(R.AUDIT, 'param:propertyId')
  @Get('properties/:propertyId/night-audits')
  list(@Param('propertyId') propertyId: string) {
    return this.na.list(propertyId);
  }

  @Allow(R.AUDIT, 'nightAudit')
  @Get('night-audits/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.na.get(id);
  }

  /** File bút toán tổng hợp nhập vào MISA */
  @Allow(R.FINANCE, 'nightAudit')
  @Get('night-audits/:id/misa.csv')
  async misa(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const f = await this.na.misaCsv(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${f.filename}"`);
    res.send(f.body);
  }
}
