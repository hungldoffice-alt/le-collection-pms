import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { IsString, Matches, MaxLength } from 'class-validator';
import type { Request } from 'express';
import { Role } from '@lc/db';
import { AuthService } from './auth.service';
import type { AuthUser } from './auth.types';
import { Allow, CurrentUser, Public } from './decorators';
import { ChangePasswordDto, LoginDto } from './dto';

class SeenReleaseDto {
  @IsString() @MaxLength(40) @Matches(/^[\w.-]+$/) id!: string;
}

/** Mọi tài khoản đã đăng nhập, kể cả chỉ có chức danh */
const ANYONE = Object.values(Role);

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('auth/login')
  @HttpCode(200)
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto.username, dto.password, { ip: req.ip, ua: String(req.headers['user-agent'] ?? '').slice(0, 300) });
  }

  /** Tài khoản đang đăng nhập: vai trò hiệu lực theo cơ sở và quyền chi tiết (để giao diện ẩn mục không dùng được) */
  @Allow(ANYONE, 'any')
  @Get('auth/me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  /** Quyền của tôi: chức danh theo cơ sở, vai trò và mã quyền hiệu lực (trang /me/access) */
  @Allow(ANYONE, 'any')
  @Get('auth/me/access')
  access(@CurrentUser() user: AuthUser) {
    return this.auth.myAccess(user);
  }

  /** Mục "Có gì mới" đã xem gần nhất (thông báo sau mỗi lần cập nhật máy) */
  @Allow(ANYONE, 'any')
  @Get('auth/me/release')
  release(@CurrentUser() user: AuthUser) {
    return this.auth.lastSeenRelease(user.id);
  }

  @Allow(ANYONE, 'any')
  @Post('auth/me/release')
  @HttpCode(200)
  seenRelease(@CurrentUser() user: AuthUser, @Body() dto: SeenReleaseDto) {
    return this.auth.markReleaseSeen(user.id, dto.id);
  }

  /** Vé 2 phút để mở WebSocket từ trình duyệt; mọi tài khoản đã đăng nhập */
  @Allow(ANYONE, 'any')
  @Post('auth/socket-ticket')
  @HttpCode(200)
  socketTicket(@CurrentUser() user: AuthUser) {
    return this.auth.socketTicket(user);
  }

  @Allow(ANYONE, 'any')
  @Post('auth/change-password')
  @HttpCode(200)
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(user, dto.currentPassword, dto.newPassword);
  }
}
