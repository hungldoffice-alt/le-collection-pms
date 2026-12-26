import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { AccessService } from './access.service';
import { SessionService } from './session.service';
import type { AuthUser } from './auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from './decorators';
import { CreateUserDto, LinkEmployeeDto, LockUserDto, PositionDto, SetPositionsDto, UpdatePositionDto, UpdateUserDto } from './dto';

/** Quản lý tài khoản, chức danh: quản trị hoặc chức danh có quyền SYS.USER (vd trưởng bộ phận CNTT) */
const ANYONE = Object.values(Role);

@Controller()
export class AccessController {
  constructor(
    private readonly access: AccessService,
    private readonly sessions: SessionService,
  ) {}

  /** Danh mục phân hệ, quyền, vai trò, chức danh mẫu: mọi tài khoản (để giao diện hiển thị) */
  @Get('permissions')
  @Allow(ANYONE, 'any')
  catalog() {
    return this.access.catalog();
  }

  @Get('positions')
  @Allow(ANYONE, 'any')
  positions() {
    return this.access.positions();
  }
  @Post('positions')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  createPosition(@Body() dto: PositionDto, @CurrentUser() u: AuthUser) {
    return this.access.createPosition(dto, u);
  }
  @Patch('positions/:id')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  updatePosition(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePositionDto, @CurrentUser() u: AuthUser) {
    return this.access.updatePosition(id, dto, u);
  }
  @Post('positions/load-templates')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  loadTemplates(@CurrentUser() u: AuthUser, @Query('set') set?: string) {
    if (set !== undefined && set !== 'smile' && set !== 'lean') throw new BadRequestException('Bộ chức danh: smile hoặc lean');
    return this.access.loadTemplates(u, (set ?? 'smile') as 'smile' | 'lean');
  }

  @Get('users')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  @Sensitive()
  users(@CurrentUser() u: AuthUser) {
    return this.access.users(u);
  }
  @Get('users/:id/access')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  @Sensitive()
  userAccess(@Param('id', ParseUUIDPipe) id: string) {
    return this.access.access(id);
  }
  @Post('users')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateUserDto) {
    return this.access.createUser(u, dto);
  }
  @Patch('users/:id')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto) {
    return this.access.updateUser(u, id, dto);
  }
  @Put('users/:id/positions')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  setPositions(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetPositionsDto) {
    return this.access.setPositions(u, id, dto.positions);
  }
  /** Phase 70: phiên đăng nhập theo thiết bị của một nhân viên; thu hồi khi mất máy / máy dùng chung */
  @Get('users/:id/sessions')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER|SYS.SESSION')
  async userSessions(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.sessions.assertTarget(u, id);
    return this.sessions.list(id, u.sessionId);
  }
  @Post('users/:id/sessions/:sid/revoke')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER|SYS.SESSION')
  @HttpCode(200)
  async revokeUserSession(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('sid', ParseUUIDPipe) sid: string, @Body() dto: LockUserDto) {
    await this.sessions.assertTarget(u, id);
    return this.sessions.revoke(u, id, sid, dto.reason);
  }
  /** Nhân viên còn làm việc, để gắn với tài khoản đăng nhập */
  @Get('users/linkable-employees')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  @Sensitive()
  linkableEmployees(@CurrentUser() u: AuthUser) {
    return this.access.linkableEmployees(u);
  }
  /** Gắn / bỏ gắn hồ sơ nhân viên với tài khoản (employeeId null = bỏ gắn) */
  @Put('users/:id/employee')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  linkEmployee(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: LinkEmployeeDto) {
    return this.access.linkEmployee(u, id, dto.employeeId ?? null);
  }
  @Post('users/:id/lock')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  lock(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: LockUserDto) {
    return this.access.lock(u, id, dto.reason);
  }
  @Post('users/:id/unlock')
  @Allow(ANYONE, 'any')
  @Perm('SYS.USER')
  unlock(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.access.unlock(u, id);
  }
}
