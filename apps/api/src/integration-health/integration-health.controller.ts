import { BadRequestException, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Role } from '@lc/db';
import { CONNECTORS, type ConnectorCode } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { IntegrationHealthService } from './integration-health.service';

/** Phase 132: bảng sức khoẻ kết nối ngoài, chạy lại hàng đợi */
@Controller()
export class IntegrationHealthController {
  constructor(private readonly svc: IntegrationHealthService) {}

  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.INTEGRATION')
  @Get('integrations/health')
  dashboard() {
    return this.svc.dashboard();
  }

  /** Chạy lại có giới hạn một hàng đợi (hoá đơn điện tử, webhook) */
  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.INTEGRATION')
  @Post('integrations/:connector/resync')
  @HttpCode(200)
  resync(@Param('connector') connector: string, @CurrentUser() u: AuthUser) {
    if (!(CONNECTORS as readonly string[]).includes(connector)) throw new BadRequestException('Không có kết nối này');
    return this.svc.resync(connector as ConnectorCode, 'MANUAL', u);
  }

  /** Một lượt giám sát ngay (tác vụ nền chạy mỗi phút) */
  @Allow([Role.MANAGER], 'any')
  @Perm('SYS.INTEGRATION')
  @Post('integrations/health/check')
  @HttpCode(200)
  async check() {
    const r = await this.svc.monitor();
    return { resynced: r.resynced, escalated: r.escalated, busy: 'busy' in r ? r.busy : false };
  }
}
