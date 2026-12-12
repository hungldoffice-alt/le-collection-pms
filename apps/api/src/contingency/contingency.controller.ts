import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { Allow, CurrentUser } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { ContingencyService } from './contingency.service';

@Controller()
export class ContingencyController {
  constructor(
    private readonly svc: ContingencyService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Bản dự phòng lập ngay (HTML để in / lưu offline, hoặc JSON với ?format=json). Có ghi nhật ký vì chứa dữ liệu khách. */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'param:propertyId')
  @Get('properties/:propertyId/contingency')
  @Header('Cache-Control', 'no-store')
  async get(@Param('propertyId') propertyId: string, @Query('format') format: string | undefined, @CurrentUser() u: AuthUser) {
    const s = await this.svc.build(propertyId);
    await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u?.username, propertyId, action: 'contingency.view', entity: 'property', entityId: propertyId, after: { format: format ?? 'html' } }));
    if (format === 'json') return s;
    return this.svc.render(s);
  }
}
