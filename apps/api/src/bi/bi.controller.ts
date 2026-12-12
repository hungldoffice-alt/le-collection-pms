import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { BiService } from './bi.service';

/** Phase 48: bảng điều hành toàn chuỗi (OTB, TRevPAR, tiền thu trong ngày) */
@Controller()
export class BiController {
  constructor(private readonly bi: BiService) {}

  @Allow([Role.MANAGER, Role.ACCOUNTANT], 'any')
  @Get('bi/executive')
  executive(@CurrentUser() u: AuthUser, @Query('asOf') asOf?: string) {
    return this.bi.executive(u, asOf);
  }
}
