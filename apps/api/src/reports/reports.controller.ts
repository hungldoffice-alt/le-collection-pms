import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { attachment, tableToXlsx, XLSX_TYPE } from '../common/xlsx';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { ReportsService, type ReportQuery } from './reports.service';

const ANY: Role[] = [Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER, Role.SALES];

/** Quyền chi tiết từng báo cáo kiểm trong ReportsService (theo vai trò tại cơ sở được chọn). */
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @Allow(ANY, 'any')
  catalog(@CurrentUser() u: AuthUser) {
    return this.reports.catalog(u);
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
    const buf = await tableToXlsx(r);
    await this.audit.log(this.prisma as unknown as Tx, { actor: u.username, propertyId: r.params.pid ?? undefined, action: 'report.export', entity: 'report', entityId: key, after: r.params });
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', attachment(`${key}-${r.params.pid ?? 'all'}-${r.params.from}-${r.params.to}.xlsx`));
    res.send(buf);
  }
}
