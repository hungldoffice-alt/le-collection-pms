import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import { IsBoolean, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { Request } from 'express';
import { Role } from '@lc/db';
import { AuthService } from './auth.service';
import type { AuthUser } from './auth.types';
import { Allow, CurrentUser, Public } from './decorators';
import { ChangePasswordDto, LoginDto } from './dto';

class MfaLoginDto {
  @IsString() @MaxLength(2000) mfaToken!: string;
  @IsString() @MaxLength(20) code!: string;
}
class MfaCodeDto {
  @IsString() @Matches(/^\d{6}$/, { message: 'Mã gồm 6 chữ số' }) code!: string;
}
class MfaDisableDto {
  @IsString() @MaxLength(200) password!: string;
  @IsString() @Matches(/^\d{6}$/, { message: 'Mã gồm 6 chữ số' }) code!: string;
}
class AdminReasonDto {
  @IsString() @MinLength(10) @MaxLength(300) reason!: string;
}
class IpExemptDto {
  @IsBoolean() exempt!: boolean;
  @IsString() @MinLength(10) @MaxLength(300) reason!: string;
}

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

  /** Phase 64: bước 2 của đăng nhập khi đã bật xác thực 2 lớp */
  @Public()
  @Post('auth/login/mfa')
  @HttpCode(200)
  loginMfa(@Body() dto: MfaLoginDto, @Req() req: Request) {
    return this.auth.loginMfa(dto.mfaToken, dto.code, { ip: req.ip, ua: String(req.headers['user-agent'] ?? '').slice(0, 300) });
  }

  @Allow(ANYONE, 'any')
  @Get('auth/mfa')
  mfa(@CurrentUser() u: AuthUser) {
    return this.auth.mfaStatus(u);
  }

  @Allow(ANYONE, 'any')
  @HttpCode(200)
  @Post('auth/mfa/setup')
  mfaSetup(@CurrentUser() u: AuthUser) {
    return this.auth.mfaSetup(u);
  }

  @Allow(ANYONE, 'any')
  @HttpCode(200)
  @Post('auth/mfa/enable')
  mfaEnable(@Body() dto: MfaCodeDto, @CurrentUser() u: AuthUser) {
    return this.auth.mfaEnable(u, dto.code);
  }

  @Allow(ANYONE, 'any')
  @HttpCode(200)
  @Post('auth/mfa/disable')
  mfaDisable(@Body() dto: MfaDisableDto, @CurrentUser() u: AuthUser) {
    return this.auth.mfaDisable(u, dto.password, dto.code);
  }

  /** Quản trị: đặt lại 2 lớp khi nhân viên mất điện thoại (không khai @Allow = chỉ ADMIN) */
  @HttpCode(200)
  @Post('users/:id/mfa/reset')
  mfaReset(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminReasonDto, @CurrentUser() u: AuthUser) {
    return this.auth.mfaReset(id, dto.reason, u);
  }

  /** Quản trị: miễn giới hạn mạng nội bộ cho tài khoản */
  @HttpCode(200)
  @Put('users/:id/ip-exempt')
  ipExempt(@Param('id', ParseUUIDPipe) id: string, @Body() dto: IpExemptDto, @CurrentUser() u: AuthUser) {
    return this.auth.setIpExempt(id, dto.exempt, dto.reason, u);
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
