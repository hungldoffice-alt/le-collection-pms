import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hashPassword, verifyPassword } from '@lc/db';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import type { AuthUser } from './auth.types';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
  ) {}

  private readonly log = new Logger('Auth');

  /** Giới hạn đăng nhập sai: theo tên đăng nhập (mặc định 5 lần / 15 phút) và theo IP (30 lần / 15 phút). */
  private loginLimits() {
    return {
      userMax: +(process.env.LOGIN_MAX_FAILS ?? 5),
      ipMax: +(process.env.LOGIN_IP_MAX_FAILS ?? 30),
      windowSec: +(process.env.LOGIN_LOCK_SECONDS ?? 900),
    };
  }

  /** Redis lỗi thì không chặn đăng nhập (ghi log), để sự cố Redis không khoá cả khách sạn. */
  private async safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      this.log.warn(`Giới hạn đăng nhập bỏ qua do Redis lỗi: ${(e as Error).message}`);
      return fallback;
    }
  }

  private tooMany(ttl: number): never {
    const min = Math.max(1, Math.ceil(ttl / 60));
    throw new HttpException({ statusCode: 429, message: `Đăng nhập sai quá nhiều lần. Thử lại sau ${min} phút hoặc liên hệ CNTT để mở khoá.` }, HttpStatus.TOO_MANY_REQUESTS);
  }

  /** Vé ngắn hạn để trình duyệt mở WebSocket realtime (không gọi REST được) */
  async socketTicket(user: AuthUser) {
    const { tokenVersion } = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { tokenVersion: true } });
    return { ticket: await this.jwt.signAsync({ sub: user.id, typ: 'ws', tv: tokenVersion }, { expiresIn: '2m' }), expiresIn: 120 };
  }

  async login(username: string, password: string, device?: { ip?: string; ua?: string }) {
    const ip = device?.ip || 'unknown';
    const name = username.trim().toLowerCase();
    const lim = this.loginLimits();
    const userKey = `login:user:${name}`;
    const ipKey = `login:ip:${ip}`;
    const [byUser, byIp] = await this.safe(() => Promise.all([this.redis.peek(userKey), this.redis.peek(ipKey)]), [{ count: 0, ttl: 0 }, { count: 0, ttl: 0 }]);
    if (byUser.count >= lim.userMax) this.tooMany(byUser.ttl);
    if (byIp.count >= lim.ipMax) this.tooMany(byIp.ttl);
    const u = await this.prisma.user.findUnique({ where: { username: name }, include: { roles: true } });
    // Luôn chạy scrypt kể cả khi không có tài khoản để thời gian phản hồi không lộ tên đăng nhập.
    const ok = verifyPassword(password, u?.passwordHash ?? 'scrypt$00000000000000000000000000000000$' + '0'.repeat(64));
    if (!u || !ok || !u.isActive) {
      const [nUser] = await this.safe(() => Promise.all([this.redis.bump(userKey, lim.windowSec), this.redis.bump(ipKey, lim.windowSec)]), [0, 0]);
      const locked = nUser >= lim.userMax;
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: username, action: locked ? 'auth.login_locked' : 'auth.login_failed', entity: 'user', entityId: u?.id, after: { ...device, fails: nUser } }));
      // chỉ nói tài khoản bị khoá khi mật khẩu đúng, để không lộ tài khoản nào tồn tại
      if (u && ok && !u.isActive) throw new UnauthorizedException(`Tài khoản đang bị khoá${u.lockReason ? `: ${u.lockReason}` : ''}. Liên hệ bộ phận CNTT.`);
      throw new UnauthorizedException('Sai tên đăng nhập hoặc mật khẩu');
    }
    await this.safe(() => this.redis.clear(userKey), undefined);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, action: 'auth.login', entity: 'user', entityId: u.id, after: device });
    });
    const accessToken = await this.jwt.signAsync({ sub: u.id, username: u.username, tv: u.tokenVersion });
    return { accessToken, user: { id: u.id, username: u.username, fullName: u.fullName, roles: u.roles.map((r) => ({ role: r.role, propertyId: r.propertyId })) } };
  }

  async changePassword(user: AuthUser, current: string, next: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!verifyPassword(current, u.passwordHash)) throw new UnauthorizedException('Mật khẩu hiện tại không đúng');
    if (current === next) throw new BadRequestException('Mật khẩu mới phải khác mật khẩu cũ');
    // Đổi mật khẩu: các phiên cũ (máy khác, token bị lộ) hết hiệu lực; trả token mới cho phiên hiện tại
    const n = await this.prisma.$transaction(async (tx) => {
      const n = await tx.user.update({ where: { id: u.id }, data: { passwordHash: hashPassword(next), tokenVersion: { increment: 1 } } });
      await this.audit.log(tx, { actor: u.username, action: 'auth.change_password', entity: 'user', entityId: u.id, sensitive: true });
      return n;
    });
    return { ok: true, accessToken: await this.jwt.signAsync({ sub: u.id, username: u.username, tv: n.tokenVersion }) };
  }

  /** Quyền của tôi: chức danh (theo cơ sở), vai trò gán trực tiếp, mã quyền hiệu lực. Không trả mật khẩu hay dữ liệu khác. */
  async lastSeenRelease(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { lastSeenRelease: true } });
    return { lastSeen: u?.lastSeenRelease ?? null };
  }

  /** Chỉ tiến lên: id ghi chú dạng YYYY-MM-DD-<số>, so sánh chuỗi */
  async markReleaseSeen(userId: string, id: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { lastSeenRelease: true } });
    if (!u?.lastSeenRelease || u.lastSeenRelease < id) await this.prisma.user.update({ where: { id: userId }, data: { lastSeenRelease: id } });
    return { lastSeen: !u?.lastSeenRelease || u.lastSeenRelease < id ? id : u.lastSeenRelease };
  }

  async myAccess(user: AuthUser) {
    const positions = await this.prisma.userPosition.findMany({
      where: { userId: user.id },
      select: { propertyId: true, position: { select: { code: true, name: true, department: true } } },
      orderBy: [{ propertyId: 'asc' }],
    });
    return {
      username: user.username,
      fullName: user.fullName,
      roles: user.roles,
      positions: positions.map((p) => ({ propertyId: p.propertyId, code: p.position.code, name: p.position.name, department: p.position.department })),
      perms: user.perms ?? [],
    };
  }
}
