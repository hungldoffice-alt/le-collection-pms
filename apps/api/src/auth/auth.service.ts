import { LockdownState } from '../common/lockdown-state';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger, Optional, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hashPassword, verifyPassword } from '@lc/db';
import { isNewerRelease } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import type { AuthUser } from './auth.types';
import { heldInclude, isChainAdmin, whyNotManage } from './account-guard';
import { revokeAllSessionsTx, SessionService, type DeviceInfo } from './session.service';
import { hashRecovery, mfaEnforcedRoles, newRecoveryCodes, newSecret, openSecret, otpauthUri, sealSecret, verifyTotp } from './totp';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly sessions: SessionService,
    @Optional() private readonly lockdown?: LockdownState,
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
    return { ticket: await this.jwt.signAsync({ sub: user.id, typ: 'ws', tv: tokenVersion, ...(user.sessionId ? { sid: user.sessionId } : {}) }, { expiresIn: '2m' }), expiresIn: 120 };
  }

  async login(username: string, password: string, device?: DeviceInfo) {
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
    // Phase 64: đã bật xác thực 2 lớp: mật khẩu đúng mới chỉ nhận vé chờ mã (5 phút), chưa có phiên đăng nhập
    if (u.totpEnabledAt) {
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, action: 'auth.mfa_challenge', entity: 'user', entityId: u.id, after: device }));
      return { mfaRequired: true as const, mfaToken: await this.jwt.signAsync({ sub: u.id, typ: 'mfa', tv: u.tokenVersion }, { expiresIn: '5m' }) };
    }
    return this.finishLogin(u, device, false);
  }

  private async finishLogin(u: { id: string; username: string; fullName: string; tokenVersion: number; roles: { role: string; propertyId: string | null }[] }, device: DeviceInfo | undefined, mfa: boolean) {
    // Phase 76: đang khoá khẩn cấp thì chỉ quản trị hệ thống được đăng nhập
    if (this.lockdown && (await this.lockdown.active()) && !u.roles.some((r) => r.role === 'ADMIN')) {
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, action: 'auth.login_blocked_lockdown', entity: 'user', entityId: u.id, after: device }));
      throw LockdownState.error();
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
      await this.audit.log(tx, { actor: u.username, action: 'auth.login', entity: 'user', entityId: u.id, after: { ...device, mfa } });
    });
    const sid = await this.sessions.create(u.id, device);
    const accessToken = await this.jwt.signAsync({ sub: u.id, username: u.username, tv: u.tokenVersion, sid, ...(mfa ? { amr: 'mfa' } : {}) });
    return { accessToken, user: { id: u.id, username: u.username, fullName: u.fullName, roles: u.roles.map((r) => ({ role: r.role, propertyId: r.propertyId })) } };
  }

  /** Bước 2 khi đăng nhập: mã 6 số từ ứng dụng xác thực, hoặc một mã khôi phục (dùng một lần). Sai nhiều lần thì khoá như mật khẩu sai. */
  async loginMfa(mfaToken: string, code: string, device?: DeviceInfo) {
    let sub: string;
    let tv: number;
    try {
      const p = await this.jwt.verifyAsync<{ sub: string; typ?: string; tv?: number }>(mfaToken);
      if (p.typ !== 'mfa') throw new Error('typ');
      sub = p.sub;
      tv = p.tv ?? 0;
    } catch {
      throw new UnauthorizedException('Phiên nhập mã đã hết hạn: đăng nhập lại');
    }
    const u = await this.prisma.user.findUnique({ where: { id: sub }, include: { roles: true } });
    if (!u || !u.isActive || u.tokenVersion !== tv || !u.totpEnabledAt || !u.totpSecret) throw new UnauthorizedException('Phiên nhập mã đã hết hạn: đăng nhập lại');
    const lim = this.loginLimits();
    const userKey = `login:user:${u.username}`;
    const byUser = await this.safe(() => this.redis.peek(userKey), { count: 0, ttl: 0 });
    if (byUser.count >= lim.userMax) this.tooMany(byUser.ttl);
    const clean = code.replace(/\s/g, '');
    let ok = false;
    let usedRecovery = false;
    if (/^\d{6}$/.test(clean)) {
      const step = verifyTotp(openSecret(u.totpSecret), clean);
      // một mã chỉ dùng được một lần (chặn người nhìn trộm dùng lại trong 30 giây)
      if (step !== null) ok = await this.safe(async () => (await this.redis.client.set(`totp:${u.id}:${step}`, '1', 'EX', 120, 'NX')) === 'OK', true);
    } else {
      const h = hashRecovery(clean);
      if (u.totpRecovery.includes(h)) {
        await this.prisma.user.update({ where: { id: u.id }, data: { totpRecovery: u.totpRecovery.filter((x) => x !== h) } });
        ok = true;
        usedRecovery = true;
      }
    }
    if (!ok) {
      const n = await this.safe(() => this.redis.bump(userKey, lim.windowSec), 0);
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, action: n >= lim.userMax ? 'auth.login_locked' : 'auth.mfa_failed', entity: 'user', entityId: u.id, after: { ...device, fails: n } }));
      throw new UnauthorizedException('Mã xác thực không đúng hoặc đã dùng');
    }
    await this.safe(() => this.redis.clear(userKey), undefined);
    if (usedRecovery) await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: u.username, action: 'auth.mfa_recovery_used', entity: 'user', entityId: u.id, after: { left: u.totpRecovery.length - 1 }, sensitive: true }));
    return this.finishLogin(u, device, true);
  }

  async mfaStatus(user: AuthUser) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { totpEnabledAt: true, totpRecovery: true } });
    const roles = mfaEnforcedRoles();
    return { enabled: !!u.totpEnabledAt, enabledAt: u.totpEnabledAt, recoveryLeft: u.totpRecovery.length, required: user.roles.some((r) => roles.includes(r.role)) };
  }

  /** Bắt đầu bật 2 lớp: tạo mã bí mật mới (chưa có hiệu lực đến khi nhập đúng một mã) */
  async mfaSetup(user: AuthUser) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (u.totpEnabledAt) throw new ConflictException('Đã bật xác thực 2 lớp. Tắt trước nếu muốn đổi điện thoại.');
    const secret = newSecret();
    await this.prisma.user.update({ where: { id: u.id }, data: { totpSecret: sealSecret(secret) } });
    return { secret, otpauth: otpauthUri(secret, u.username) };
  }

  async mfaEnable(user: AuthUser, code: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (u.totpEnabledAt) throw new ConflictException('Đã bật xác thực 2 lớp');
    if (!u.totpSecret) throw new BadRequestException('Bấm Bắt đầu để lấy mã QR trước');
    const step = verifyTotp(openSecret(u.totpSecret), code.replace(/\s/g, ''));
    if (step === null) throw new BadRequestException('Mã không đúng: kiểm tra giờ trên điện thoại và nhập mã đang hiện');
    await this.safe(() => this.redis.client.set(`totp:${u.id}:${step}`, '1', 'EX', 120, 'NX'), null);
    const codes = newRecoveryCodes();
    // đăng xuất mọi máy khác: lần sau phải nhập mã
    const n = await this.prisma.$transaction(async (tx) => {
      const n = await tx.user.update({ where: { id: u.id }, data: { totpEnabledAt: new Date(), totpRecovery: codes.map(hashRecovery), tokenVersion: { increment: 1 } } });
      await this.audit.log(tx, { actor: u.username, action: 'auth.mfa_enable', entity: 'user', entityId: u.id, sensitive: true });
      await revokeAllSessionsTx(tx, u.id, u.username, 'Bật xác thực 2 lớp', user.sessionId);
      return n;
    });
    return { recoveryCodes: codes, accessToken: await this.jwt.signAsync({ sub: u.id, username: u.username, tv: n.tokenVersion, amr: 'mfa', ...(user.sessionId ? { sid: user.sessionId } : {}) }) };
  }

  /** Tắt 2 lớp: cần mật khẩu và một mã hiện tại. Vai trò bắt buộc thì tắt xong sẽ phải bật lại mới làm việc được. */
  async mfaDisable(user: AuthUser, password: string, code: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!u.totpEnabledAt || !u.totpSecret) throw new BadRequestException('Chưa bật xác thực 2 lớp');
    if (!verifyPassword(password, u.passwordHash)) throw new UnauthorizedException('Mật khẩu không đúng');
    if (verifyTotp(openSecret(u.totpSecret), code.replace(/\s/g, '')) === null) throw new BadRequestException('Mã không đúng');
    const n = await this.prisma.$transaction(async (tx) => {
      const n = await tx.user.update({ where: { id: u.id }, data: { totpEnabledAt: null, totpSecret: null, totpRecovery: [], tokenVersion: { increment: 1 } } });
      await this.audit.log(tx, { actor: u.username, action: 'auth.mfa_disable', entity: 'user', entityId: u.id, sensitive: true });
      await revokeAllSessionsTx(tx, u.id, u.username, 'Tắt xác thực 2 lớp', user.sessionId);
      return n;
    });
    return { ok: true, accessToken: await this.jwt.signAsync({ sub: u.id, username: u.username, tv: n.tokenVersion, ...(user.sessionId ? { sid: user.sessionId } : {}) }) };
  }

  /** Quản trị của riêng một cơ sở không gỡ 2 lớp / giới hạn mạng của tài khoản đặc quyền hay tài khoản cơ sở khác */
  private async assertManages(admin: AuthUser, userId: string) {
    if (isChainAdmin(admin)) return;
    const t = await this.prisma.user.findUnique({ where: { id: userId }, include: heldInclude() });
    if (!t) throw new BadRequestException('Không có tài khoản');
    const emp = await this.prisma.employee.findFirst({ where: { userId }, select: { propertyId: true } });
    const why = whyNotManage(admin, t, emp?.propertyId);
    if (why) throw new ForbiddenException(why);
  }

  /** Quản trị đặt lại 2 lớp khi nhân viên mất điện thoại (có lý do, nhật ký nhạy cảm) */
  async mfaReset(userId: string, reason: string, admin: AuthUser) {
    await this.assertManages(admin, userId);
    return this.prisma.$transaction(async (tx) => {
      const u = await tx.user.findUnique({ where: { id: userId } });
      if (!u) throw new BadRequestException('Không có tài khoản');
      await tx.user.update({ where: { id: userId }, data: { totpEnabledAt: null, totpSecret: null, totpRecovery: [], tokenVersion: { increment: 1 } } });
      await revokeAllSessionsTx(tx, userId, admin.username, 'Quản trị đặt lại xác thực 2 lớp');
      await this.audit.log(tx, { actor: admin.username, action: 'auth.mfa_reset', entity: 'user', entityId: userId, after: { username: u.username, reason }, sensitive: true });
      return { ok: true };
    });
  }

  /** Miễn giới hạn mạng nội bộ cho một tài khoản (ví dụ trưởng ca làm từ xa có duyệt) */
  async setIpExempt(userId: string, exempt: boolean, reason: string, admin: AuthUser) {
    await this.assertManages(admin, userId);
    return this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({ where: { id: userId }, data: { ipExempt: exempt } });
      await this.audit.log(tx, { actor: admin.username, action: 'auth.ip_exempt', entity: 'user', entityId: userId, after: { username: u.username, exempt, reason }, sensitive: true });
      return { ok: true };
    });
  }

  async changePassword(user: AuthUser, current: string, next: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!verifyPassword(current, u.passwordHash)) throw new UnauthorizedException('Mật khẩu hiện tại không đúng');
    if (current === next) throw new BadRequestException('Mật khẩu mới phải khác mật khẩu cũ');
    // Đổi mật khẩu: các phiên cũ (máy khác, token bị lộ) hết hiệu lực; trả token mới cho phiên hiện tại
    const n = await this.prisma.$transaction(async (tx) => {
      const n = await tx.user.update({ where: { id: u.id }, data: { passwordHash: hashPassword(next), tokenVersion: { increment: 1 } } });
      await this.audit.log(tx, { actor: u.username, action: 'auth.change_password', entity: 'user', entityId: u.id, sensitive: true });
      await revokeAllSessionsTx(tx, u.id, u.username, 'Đổi mật khẩu', user.sessionId);
      return n;
    });
    return { ok: true, accessToken: await this.jwt.signAsync({ sub: u.id, username: u.username, tv: n.tokenVersion, ...(user.sessionId ? { sid: user.sessionId } : {}) }) };
  }

  /** Quyền của tôi: chức danh (theo cơ sở), vai trò gán trực tiếp, mã quyền hiệu lực. Không trả mật khẩu hay dữ liệu khác. */
  async lastSeenRelease(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { lastSeenRelease: true } });
    return { lastSeen: u?.lastSeenRelease ?? null };
  }

  /**
   * Chỉ tiến lên: id ghi chú dạng YYYY-MM-DD-<số>. So theo ngày rồi SỐ thứ tự (compareReleaseId); so chuỗi thì
   * "2026-12-12-7" > "2026-12-12-33", không ghi nhận được bản mới nhất và hộp "Có gì mới" hiện lại ở mọi trang.
   */
  async markReleaseSeen(userId: string, id: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { lastSeenRelease: true } });
    const forward = isNewerRelease(id, u?.lastSeenRelease);
    if (forward) await this.prisma.user.update({ where: { id: userId }, data: { lastSeenRelease: id } });
    return { lastSeen: forward ? id : u!.lastSeenRelease };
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
