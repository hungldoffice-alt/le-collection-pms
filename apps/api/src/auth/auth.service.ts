import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hashPassword, verifyPassword } from '@lc/db';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from './auth.types';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  /** Vé ngắn hạn để trình duyệt mở WebSocket realtime (không gọi REST được) */
  async socketTicket(user: AuthUser) {
    return { ticket: await this.jwt.signAsync({ sub: user.id, typ: 'ws' }, { expiresIn: '2m' }), expiresIn: 120 };
  }

  async login(username: string, password: string) {
    const u = await this.prisma.user.findUnique({ where: { username: username.trim().toLowerCase() }, include: { roles: true } });
    // Luôn chạy scrypt kể cả khi không có tài khoản để thời gian phản hồi không lộ tên đăng nhập.
    const ok = verifyPassword(password, u?.passwordHash ?? 'scrypt$00000000000000000000000000000000$' + '0'.repeat(64));
    if (!u || !ok || !u.isActive) {
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: username, action: 'auth.login_failed', entity: 'user', entityId: u?.id }));
      // chỉ nói tài khoản bị khoá khi mật khẩu đúng, để không lộ tài khoản nào tồn tại
      if (u && ok && !u.isActive) throw new UnauthorizedException(`Tài khoản đang bị khoá${u.lockReason ? `: ${u.lockReason}` : ''}. Liên hệ bộ phận CNTT.`);
      throw new UnauthorizedException('Sai tên đăng nhập hoặc mật khẩu');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, action: 'auth.login', entity: 'user', entityId: u.id });
    });
    const accessToken = await this.jwt.signAsync({ sub: u.id, username: u.username });
    return { accessToken, user: { id: u.id, username: u.username, fullName: u.fullName, roles: u.roles.map((r) => ({ role: r.role, propertyId: r.propertyId })) } };
  }

  async changePassword(user: AuthUser, current: string, next: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!verifyPassword(current, u.passwordHash)) throw new UnauthorizedException('Mật khẩu hiện tại không đúng');
    if (current === next) throw new BadRequestException('Mật khẩu mới phải khác mật khẩu cũ');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: u.id }, data: { passwordHash: hashPassword(next) } });
      await this.audit.log(tx, { actor: u.username, action: 'auth.change_password', entity: 'user', entityId: u.id, sensitive: true });
    });
    return { ok: true };
  }
}
