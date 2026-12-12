import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser } from '../auth/decorators';
import { JobQueueService } from './job-queue.service';

@Controller()
export class JobsController {
  constructor(private readonly jobs: JobQueueService) {}

  /** Trạng thái việc nặng đã đẩy vào hàng đợi (người tạo việc hoặc quản trị) */
  @Allow([Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER, Role.SALES, Role.HR, Role.STOREKEEPER, Role.FNB, Role.SPA, Role.HOUSEKEEPING], 'any')
  @Get('jobs/:id')
  status(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.jobs.status(id, u);
  }
}
