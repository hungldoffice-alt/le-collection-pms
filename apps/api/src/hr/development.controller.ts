import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { CompGrantDto, TrainingDto } from './dto';
import { TrainingService } from './training.service';
import { HR_EDIT, HR_VIEW, WorkforceService } from './workforce.service';

/** Nghỉ bù và hồ sơ đào tạo */
@Controller()
export class DevelopmentController {
  constructor(
    private readonly wf: WorkforceService,
    private readonly training: TrainingService,
  ) {}

  @Get('employees/:id/comp-leave')
  @Allow(HR_VIEW, 'employee')
  comp(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.wf.compCredits(id, u);
  }

  @Post('comp-leave')
  @Allow(HR_EDIT, 'any')
  @Perm('HR.ATTENDANCE')
  grant(@Body() dto: CompGrantDto, @CurrentUser() u: AuthUser) {
    return this.wf.grantComp(dto, u);
  }

  @Post('comp-leave/:id/revoke')
  @Allow(HR_EDIT, 'any')
  @Perm('HR.ATTENDANCE')
  revoke(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.wf.revokeComp(id, u);
  }

  @Get('properties/:propertyId/training')
  @Allow(HR_VIEW, 'param:propertyId')
  list(@Param('propertyId') pid: string, @Query('year') year?: string) {
    if (year && !/^\d{4}$/.test(year)) throw new BadRequestException('year phải là 4 chữ số');
    return this.training.list(pid, year ? Number(year) : undefined);
  }

  @Get('employees/:id/training')
  @Allow(HR_VIEW, 'employee')
  forEmployee(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.training.forEmployee(id, u);
  }

  @Post('training')
  @Allow(HR_EDIT, 'any')
  @Perm('HR.EMPLOYEE')
  create(@Body() dto: TrainingDto, @CurrentUser() u: AuthUser) {
    return this.training.create(dto, u);
  }

  @Put('training/:id')
  @Allow(HR_EDIT, 'any')
  @Perm('HR.EMPLOYEE')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TrainingDto, @CurrentUser() u: AuthUser) {
    return this.training.update(id, dto, u);
  }

  @Delete('training/:id')
  @Allow(HR_EDIT, 'any')
  @Perm('HR.EMPLOYEE')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.training.remove(id, u);
  }
}
