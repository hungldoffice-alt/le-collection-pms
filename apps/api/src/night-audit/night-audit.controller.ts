import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { RunNightAuditDto } from './dto';
import { NightAuditService } from './night-audit.service';

@Controller()
export class NightAuditController {
  constructor(private readonly na: NightAuditService) {}

  /** Danh sách việc còn tồn trước khi chốt ngày */
  @Get('properties/:propertyId/night-audit/preview')
  preview(@Param('propertyId') propertyId: string) {
    return this.na.preview(propertyId);
  }

  @Post('properties/:propertyId/night-audit')
  run(@Param('propertyId') propertyId: string, @Body() dto: RunNightAuditDto) {
    return this.na.run(propertyId, { markNoShows: dto.markNoShows });
  }

  @Get('properties/:propertyId/night-audits')
  list(@Param('propertyId') propertyId: string) {
    return this.na.list(propertyId);
  }

  @Get('night-audits/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.na.get(id);
  }

  /** File bút toán tổng hợp nhập vào MISA */
  @Get('night-audits/:id/misa.csv')
  async misa(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const f = await this.na.misaCsv(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${f.filename}"`);
    res.send(f.body);
  }
}
