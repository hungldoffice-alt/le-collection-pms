import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { AuthService } from './auth.service';
import type { AuthUser } from './auth.types';
import { Allow, CurrentUser, Public } from './decorators';
import { ChangePasswordDto, CreateUserDto, LoginDto, UpdateUserDto } from './dto';

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('auth/login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.username, dto.password);
  }

  /** Mọi tài khoản đã đăng nhập */
  @Allow(['ADMIN', 'MANAGER', 'FRONT_OFFICE', 'ACCOUNTANT', 'HOUSEKEEPING'], 'any')
  @Get('auth/me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  /** Vé 2 phút để mở WebSocket từ trình duyệt; mọi tài khoản đã đăng nhập */
  @Allow(['ADMIN', 'MANAGER', 'FRONT_OFFICE', 'ACCOUNTANT', 'HOUSEKEEPING', 'SPA', 'FNB', 'SALES', 'VIEWER'], 'any')
  @Post('auth/socket-ticket')
  @HttpCode(200)
  socketTicket(@CurrentUser() user: AuthUser) {
    return this.auth.socketTicket(user);
  }

  @Allow(['ADMIN', 'MANAGER', 'FRONT_OFFICE', 'ACCOUNTANT', 'HOUSEKEEPING'], 'any')
  @Post('auth/change-password')
  @HttpCode(200)
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(user, dto.currentPassword, dto.newPassword);
  }

  // Quản lý tài khoản: chỉ ADMIN (không khai báo @Allow)
  @Get('users')
  list() {
    return this.auth.listUsers();
  }

  @Post('users')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateUserDto) {
    return this.auth.createUser(user, dto);
  }

  @Patch('users/:id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto) {
    return this.auth.updateUser(user, id, dto);
  }
}
