import { Controller, Get, Param } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { InboxService } from './inbox.service';
import { WorkspaceService } from './workspace.service';

const ANYONE = Object.values(Role);

@Controller()
export class InboxController {
  constructor(
    private readonly inbox: InboxService,
    private readonly ws: WorkspaceService,
  ) {}

  /** Việc đang chờ tại cơ sở (chuông thông báo): số đếm theo vai trò của tài khoản */
  @Allow(ANYONE, 'param:propertyId')
  @Get('properties/:propertyId/inbox')
  get(@Param('propertyId') propertyId: string, @CurrentUser() u: AuthUser) {
    return this.inbox.inbox(propertyId, u);
  }

  /** Trang chủ phân hệ: số liệu hôm nay và việc cần làm (FO, HK, CASHIER, SM, POS, BO, HR); vai trò kiểm theo phân hệ */
  @Allow(ANYONE, 'param:propertyId')
  @Get('properties/:propertyId/workspace/:module')
  workspace(@Param('propertyId') propertyId: string, @Param('module') module: string, @CurrentUser() u: AuthUser) {
    return this.ws.get(propertyId, module.toUpperCase(), u);
  }
}
