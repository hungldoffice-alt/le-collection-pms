import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hashPassword, Role, verifyPassword } from '@lc/db';
import { AuditService } from '../common/audit.service';
import { isUniqueViolation, PrismaService } from '../prisma/prisma.service';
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
      throw new UnauthorizedException('Sai tên đăng nhập hoặc mật khẩu');
    }
    await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, action: 'auth.login', entity: 'user', entityId: u.id }));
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

  listUsers() {
    return this.prisma.user.findMany({ orderBy: { username: 'asc' }, select: { id: true, username: true, fullName: true, isActive: true, createdAt: true, roles: { select: { role: true, propertyId: true } } } });
  }

  async createUser(actor: AuthUser, d: { username: string; fullName: string; password: string; roles: { role: Role; propertyId?: string | null }[] }) {
    const props = new Set((await this.prisma.property.findMany({ select: { id: true } })).map((p) => p.id));
    for (const r of d.roles) if (r.propertyId && !props.has(r.propertyId)) throw new BadRequestException(`Không có cơ sở ${r.propertyId}`);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: { username: d.username.trim().toLowerCase(), fullName: d.fullName, passwordHash: hashPassword(d.password), roles: { create: d.roles.map((r) => ({ role: r.role, propertyId: r.propertyId ?? null })) } },
          select: { id: true, username: true, fullName: true, isActive: true, roles: { select: { role: true, propertyId: true } } },
        });
        await this.audit.log(tx, { actor: actor.username, action: 'user.create', entity: 'user', entityId: u.id, after: u, sensitive: true });
        return u;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Tên đăng nhập đã tồn tại');
      throw e;
    }
  }

  async updateUser(actor: AuthUser, id: string, d: { isActive?: boolean; password?: string; roles?: { role: Role; propertyId?: string | null }[] }) {
    const before = await this.prisma.user.findUnique({ where: { id }, include: { roles: true } });
    if (!before) throw new NotFoundException('Không có tài khoản');
    if (id === actor.id && d.isActive === false) throw new BadRequestException('Không tự khoá tài khoản của mình');
    return this.prisma.$transaction(async (tx) => {
      if (d.roles) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: d.roles.map((r) => ({ userId: id, role: r.role, propertyId: r.propertyId ?? null })) });
      }
      const u = await tx.user.update({
        where: { id },
        data: { isActive: d.isActive, passwordHash: d.password ? hashPassword(d.password) : undefined },
        select: { id: true, username: true, fullName: true, isActive: true, roles: { select: { role: true, propertyId: true } } },
      });
      await this.audit.log(tx, { actor: actor.username, action: 'user.update', entity: 'user', entityId: id, before: { isActive: before.isActive, roles: before.roles.map((r) => ({ role: r.role, propertyId: r.propertyId })) }, after: { isActive: u.isActive, roles: u.roles, passwordReset: !!d.password }, sensitive: true });
      return u;
    });
  }
}
