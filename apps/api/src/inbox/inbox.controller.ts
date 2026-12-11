import { Controller, Get, Param } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { InboxService } from './inbox.service';

const ANYONE = Object.values(Role);

@Controller()
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  /** Việc đang chờ tại cơ sở (chuông thông báo): số đếm theo vai trò của tài khoản */
  @Allow(ANYONE, 'param:propertyId')
  @Get('properties/:propertyId/inbox')
  get(@Param('propertyId') propertyId: string, @CurrentUser() u: AuthUser) {
    return this.inbox.inbox(propertyId, u);
  }
}
