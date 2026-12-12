import { BadRequestException, Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Role } from '@lc/db';
import { IsOptional, Matches } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { ExportService } from '../common/export.service';
import { attachment, exportFilename, XLSX_TYPE } from '../common/xlsx';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { ReportMailerService } from './report-mailer.service';
import { ReportsService, type ReportQuery } from './reports.service';

class EmailFlashDto {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày dạng YYYY-MM-DD' }) date?: string;
}

const ANY: Role[] = [Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER, Role.SALES];

/** Quyền chi tiết từng báo cáo kiểm trong ReportsService (theo vai trò tại cơ sở được chọn). */
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ex: ExportService,
    private readonly mailer: ReportMailerService,
  ) {}

  @Get()
  @Allow(ANY, 'any')
  catalog(@CurrentUser() u: AuthUser) {
    return this.reports.catalog(u);
  }

  /** Gửi ngay email báo cáo nhanh của một ngày (mặc định hôm qua theo giờ VN) tới REPORT_EMAIL_TO */
  @Post('flash/email')
  @Allow([Role.MANAGER], 'any')
  emailFlash(@Body() b: EmailFlashDto, @CurrentUser() u: AuthUser) {
    const date = b?.date ?? new Date(Date.now() + 7 * 3600_000 - 864e5).toISOString().slice(0, 10);
    return this.mailer.send(date, u.username);
  }

  @Get('email/status')
  @Allow([Role.MANAGER], 'any')
  emailStatus() {
    return { configured: this.mailer.email.configured(), recipients: this.mailer.recipients().length, hour: +(process.env.REPORT_EMAIL_HOUR ?? 7) };
  }

  /** Màn Số dư gộp của một cơ sở (cọc, đang ở, đã đi còn số dư, công nợ, cân đối hôm nay) */
  @Get('balances/summary')
  @Allow(ANY, 'any')
  balances(@Query('propertyId') pid: string, @CurrentUser() u: AuthUser) {
    if (!pid) throw new BadRequestException('Chọn cơ sở');
    return this.reports.balancesSummary(pid, u);
  }

  @Get(':key')
  @Allow(ANY, 'any')
  run(@Param('key') key: string, @Query() q: ReportQuery, @CurrentUser() u: AuthUser) {
    return this.reports.run(key, q, u);
  }

  @Get(':key/xlsx')
  @Allow(ANY, 'any')
  async xlsx(@Param('key') key: string, @Query() q: ReportQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const r = await this.reports.run(key, q, u);
    const buf = await this.ex.xlsxBuffer({ module: key, propertyId: r.params.pid, title: r.title, table: r, date: r.params.to ?? undefined }, u.username);
    await this.audit.log(this.prisma as unknown as Tx, { actor: u.username, propertyId: r.params.pid ?? undefined, action: 'report.export', entity: 'report', entityId: key, after: r.params });
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', attachment(exportFilename(r.title.slice(0, 40), r.params.pid, r.params.to ?? undefined)));
    res.send(buf);
  }
}
