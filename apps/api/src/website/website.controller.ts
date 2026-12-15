import { Controller, Get, Post, ServiceUnavailableException } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { signSsoToken, ssoSecret, websiteUrl } from './sso-token';

const ROLES = [Role.MANAGER, Role.SALES];

/**
 * Module Website trong PMS: nhân viên có quyền SM.WEBSITE vào trang quản trị nội dung lecollection.vn bằng chính tài khoản PMS
 * (không có mật khẩu riêng). Quyền duyệt đăng theo SM.WEBSITE.APPROVE; khoá tài khoản PMS là mất quyền vào website ở lần sau.
 */
@Controller('website')
export class WebsiteController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Allow(ROLES, 'any') @Perm('SM.WEBSITE') @Get('status')
  status(@CurrentUser() u: AuthUser) {
    const url = websiteUrl();
    return { configured: !!ssoSecret() && !!url, siteUrl: url || null, canApprove: hasPerm(u, 'SM.WEBSITE.APPROVE', null) };
  }

  @Allow(ROLES, 'any') @Perm('SM.WEBSITE') @Post('sso')
  async sso(@CurrentUser() u: AuthUser) {
    const secret = ssoSecret();
    const url = websiteUrl();
    if (!secret || !url) throw new ServiceUnavailableException('Chưa cấu hình kết nối website: đặt WEBSITE_SSO_SECRET và WEBSITE_ADMIN_URL trong deploy/.env');
    const approve = hasPerm(u, 'SM.WEBSITE.APPROVE', null);
    const token = signSsoToken(secret, { sub: u.id, username: u.username, name: u.fullName, approve });
    await this.audit.log(this.prisma, { actor: u.username, action: 'website.sso', entity: 'user', entityId: u.id, after: { approve }, sensitive: approve });
    return { url: `${url}/sso?token=${encodeURIComponent(token)}`, expiresIn: 60 };
  }
}
