import { assertSopCert, SOP_META } from '../sop/sop-cert';
import type { SopCode } from '@lc/shared';
import { CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { AUDITOR_READ_ROUTES, AuthUser, can, hasPerm, isAuditor, permLabel } from './auth.types';
import { roleDefaultPerms, type RoleCode } from '@lc/shared';
import { Role } from '@lc/db';
import { ALLOW, IS_PUBLIC, ON_PREMISE, PERM, SENSITIVE, Scope } from './decorators';
import { ipInCidr } from '../hr/labor';
import { mfaEnforcedRoles } from './totp';
import { aiGate, isAiAgent } from '../security/ai-gate';
import { API_KEY_RE, matchKey } from '../integrations/api-key';
import { checkSession } from './session-store';
import { LockdownState } from '../common/lockdown-state';
import { MaintenanceState } from '../common/maintenance-state';
import { isMaintenanceSafeWrite } from '@lc/shared';
import { Optional } from '@nestjs/common';

/**
 * Chốt chặn chung cho mọi API: bắt buộc đăng nhập (trừ route @Public), rồi kiểm vai trò theo cơ sở của dữ liệu
 * mà route chạm tới. Route không khai báo @Allow chỉ dành cho ADMIN, để quên khai báo thì an toàn.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    @Optional() private readonly lockdown?: LockdownState,
    @Optional() private readonly maintenance?: MaintenanceState,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const targets = [ctx.getHandler(), ctx.getClass()];
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    // Phase 76: khoá khẩn cấp: route công khai chỉ còn đăng nhập (quản trị) và kiểm tra sức khoẻ; webhook thanh toán trả 503 để ngân hàng gửi lại sau
    const locked = this.lockdown ? await this.lockdown.active() : null;
    // Phase 145: đang bảo trì: chỉ xem; thao tác ghi (kể cả route công khai như đặt phòng web, webhook) trả 503 để thử lại sau,
    // trừ đăng nhập / đăng xuất / vé realtime và lệnh điều khiển bảo trì
    if (this.maintenance && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isMaintenanceSafeWrite(req.path)) {
      const m = await this.maintenance.active();
      if (m) throw MaintenanceState.error(m);
    }
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) {
      if (locked && !/^\/api\/(auth\/login|health)/.test(req.path)) throw LockdownState.error();
      return true;
    }
    const xKey = req.headers['x-api-key'];
    const user = await this.authenticate(req.headers.authorization ?? (typeof xKey === 'string' ? `ApiKey ${xKey}` : undefined), false, req.ip);
    req.user = user;
    if (locked && (user.apiKeyId || !user.roles.some((r) => r.role === Role.ADMIN))) throw LockdownState.error();
    // Phase 64: vai trò bắt buộc 2 lớp (MFA_ENFORCE_ROLES) chưa bật thì chỉ vào được trang tài khoản để bật (khoá API máy gọi máy thì không áp)
    const must = mfaEnforcedRoles();
    if (must.length && !user.apiKeyId && user.roles.some((r) => must.includes(r.role)) && !user.mfa?.enabled && !/^\/api\/auth\//.test(req.path)) {
      throw new ForbiddenException('MFA_REQUIRED: tài khoản của bạn phải bật xác thực 2 lớp. Vào Tài khoản của tôi > Bảo mật đăng nhập để bật.');
    }
    // Phase 39: tài khoản kiểm toán độc lập chỉ đọc, chỉ trong danh sách route tài chính; không route @Sensitive (giấy tờ khách, lương)
    if (isAuditor(user)) {
      const own = req.method === 'POST' && /^\/api\/auth\/(change-password|socket-ticket|me\/release)$/.test(req.path);
      const read = (req.method === 'GET' || req.method === 'HEAD') && AUDITOR_READ_ROUTES.some((r) => r.test(req.path)) && !this.reflector.getAllAndOverride<boolean>(SENSITIVE, targets);
      if (!own && !read) throw new ForbiddenException('Tài khoản kiểm toán chỉ xem được sổ sách, báo cáo tài chính, hoá đơn và nhật ký; không thao tác ghi');
    }
    // Trợ lý AI (MCP) tự khai X-Actor-Type: AI_AGENT: nhật ký ghi rõ để tách khỏi thao tác của nhân viên
    if (String(req.headers['x-actor-type'] ?? '').toUpperCase() === 'AI_AGENT') {
      await this.prisma.auditLog.create({ data: { actor: user.username, action: 'ai.request', entity: 'api', entityId: `${req.method} ${req.path}`.slice(0, 200), actorType: 'AI_AGENT' } });
    }
    const rule = this.reflector.getAllAndOverride<{ roles: AuthUser['roles'][number]['role'][]; scope: Scope } | undefined>(ALLOW, targets);
    if (!rule) {
      if (can(user, [], null)) {
        if (isAiAgent(req)) await aiGate(this.prisma, req, user, null);
        return true;
      }
      throw new ForbiddenException('Chỉ quản trị viên được dùng chức năng này');
    }
    const propertyId = rule.scope === 'any' ? null : await this.resolveProperty(rule.scope, req);
    if (can(user, rule.roles, propertyId)) {
      const perm = this.reflector.getAllAndOverride<string | undefined>(PERM, targets);
      // 'A|B' = có một trong các quyền là đủ
      if (perm && !perm.split('|').some((c) => hasPerm(user, c, propertyId))) throw new ForbiddenException(`Bạn chưa được cấp quyền: ${perm.split('|').map(permLabel).join(' hoặc ')}`);
      // Phase 51: thao tác rủi ro cao cần chứng chỉ SOP còn hạn (khi SOP_CERT_ENFORCE bật)
      const sop = this.reflector.getAllAndOverride<SopCode | undefined>(SOP_META, targets);
      if (sop) await assertSopCert(this.prisma, user, sop);
      // Phase 64: thu chi, huỷ, tải file hàng loạt của lễ tân / thu ngân chỉ trong mạng nội bộ cơ sở
      if (this.reflector.getAllAndOverride<boolean>(ON_PREMISE, targets) || isExport(req)) await this.assertNetwork(user, propertyId, req);
      // Phase 27: thao tác ghi / đọc hàng loạt của trợ lý AI phải có nhân viên duyệt
      if (isAiAgent(req)) await aiGate(this.prisma, req, user, propertyId);
      return true;
    }
    // VIEWER: chỉ đọc. Mọi phương thức ghi, route chỉ ADMIN và route @Sensitive đều bị chặn.
    const readOnly = req.method === 'GET' || req.method === 'HEAD';
    if (readOnly && !this.reflector.getAllAndOverride<boolean>(SENSITIVE, targets) && can(user, [Role.VIEWER], propertyId)) {
      if (isAiAgent(req)) await aiGate(this.prisma, req, user, propertyId);
      return true;
    }
    throw new ForbiddenException(propertyId ? `Bạn không có quyền thao tác này tại ${propertyId}` : 'Bạn không có quyền thao tác này');
  }

  /**
   * Phase 64: lễ tân / thu ngân (ONPREM_ROLES, mặc định FRONT_OFFICE, FNB, SPA) không có vai trò quản lý tại cơ sở đó chỉ
   * thu chi, huỷ, tải file khi IP nằm trong allowed_ip_cidrs của cơ sở. Cơ sở chưa khai dải mạng thì không giới hạn.
   */
  private async assertNetwork(user: AuthUser, propertyId: string | null, req: Request) {
    if (user.ipExempt) return;
    const subject = (process.env.ONPREM_ROLES ?? 'FRONT_OFFICE,FNB,SPA').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
    const at = (pid: string | null) => user.roles.filter((r) => r.propertyId === null || pid === null || r.propertyId === pid).map((r) => r.role as string);
    const pids = propertyId ? [propertyId] : [...new Set(user.roles.filter((r) => r.propertyId && subject.includes(r.role)).map((r) => r.propertyId as string))];
    const check = pids.filter((pid) => { const rs = at(pid); return rs.some((r) => subject.includes(r)) && !rs.some((r) => r === 'ADMIN' || r === 'MANAGER'); });
    if (!check.length) return;
    const props = await this.prisma.property.findMany({ where: { id: { in: check } }, select: { id: true, allowedIpCidrs: true } });
    const ip = req.ip ?? '';
    const bad = props.find((p) => p.allowedIpCidrs.length > 0 && !p.allowedIpCidrs.some((c) => ipInCidr(ip, c)));
    if (!bad) return;
    await this.prisma.auditLog.create({ data: { actor: user.username, propertyId: bad.id, action: 'security.network_block', entity: 'api', entityId: `${req.method} ${req.path}`.slice(0, 200), after: { ip } } });
    throw new ForbiddenException(`Thao tác thu chi / tải file chỉ làm được trong mạng nội bộ của ${bad.id} (máy bạn: ${ip || 'không rõ'}). Liên hệ quản lý nếu cần làm từ xa.`);
  }

  /**
   * @param allowSocketTicket vé WebSocket (typ "ws", sống 2 phút) chỉ dùng được để mở kết nối realtime, không gọi được REST.
   * Nhờ vậy trình duyệt không cần cầm token đăng nhập (cookie httpOnly) để nghe sự kiện.
   */
  async authenticate(header?: string, allowSocketTicket = false, ip?: string): Promise<AuthUser> {
    const k = header?.match(/^ApiKey\s+(\S+)$/i);
    if (k) {
      if (allowSocketTicket) throw new UnauthorizedException('Khoá API không dùng cho kết nối realtime');
      return this.authenticateApiKey(k[1]);
    }
    const m = header?.match(/^Bearer\s+(.+)$/i);
    if (!m) throw new UnauthorizedException('Chưa đăng nhập');
    let sub: string;
    let tv: number;
    let amr: string | undefined;
    let sid: string | undefined;
    try {
      const p = await this.jwt.verifyAsync<{ sub: string; typ?: string; tv?: number; amr?: string; sid?: string }>(m[1]);
      sid = typeof p.sid === 'string' ? p.sid : undefined;
      if (p.typ === 'ws' && !allowSocketTicket) throw new Error('vé WebSocket');
      if (p.typ === 'mfa') throw new Error('vé chờ mã 2 lớp');
      amr = p.amr;
      sub = p.sub;
      tv = p.tv ?? 0;
    } catch {
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
    }
    const u = await this.prisma.user.findUnique({ where: { id: sub }, include: { roles: true, positions: { include: { position: true } }, actingDelegations: actingInclude() } });
    if (!u || !u.isActive) throw new UnauthorizedException(u?.lockReason ? `Tài khoản đang bị khoá: ${u.lockReason}` : 'Tài khoản không còn hoạt động');
    // Mật khẩu đã đổi / đặt lại hoặc tài khoản từng bị khoá sau khi phát token này: bắt đăng nhập lại
    if (tv !== u.tokenVersion) throw new UnauthorizedException('Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại');
    // đã bật 2 lớp mà phiên không qua bước nhập mã (token cũ): đăng nhập lại
    if (u.totpEnabledAt && amr !== 'mfa' && !allowSocketTicket) throw new UnauthorizedException('Tài khoản đã bật xác thực 2 lớp: vui lòng đăng nhập lại');
    // Phase 70: token mang sid thì phiên thiết bị phải còn (thu hồi một máy không ảnh hưởng máy khác). Token cũ không có sid hết hạn tự nhiên.
    if (sid) {
      const bad = await checkSession(this.prisma, sid, u.id, allowSocketTicket ? undefined : ip);
      if (bad) throw new UnauthorizedException(bad);
    }
    return { ...toAuthUser(u), mfa: { enabled: !!u.totpEnabledAt, verified: amr === 'mfa' }, ipExempt: u.ipExempt, sessionId: sid };
  }

  /** Phase 68: khoá API đối tác. Đúng khoá chính, hoặc khoá cũ còn trong ân hạn sau khi xoay; tài khoản gắn khoá phải còn hoạt động. */
  private async authenticateApiKey(raw: string): Promise<AuthUser> {
    const m = raw.match(API_KEY_RE);
    if (!m) throw new UnauthorizedException('Khoá API không hợp lệ');
    const key = await this.prisma.apiKey.findUnique({ where: { prefix: m[1] } });
    const which = key ? matchKey(key, m[2]) : null;
    if (!key || !which) throw new UnauthorizedException('Khoá API không hợp lệ, đã thu hồi hoặc hết thời gian ân hạn');
    const u = await this.prisma.user.findUnique({ where: { id: key.userId }, include: { roles: true, positions: { include: { position: true } } } });
    if (!u || !u.isActive) throw new UnauthorizedException('Tài khoản dịch vụ của khoá API đang bị khoá');
    // ghi lần dùng gần nhất, tối đa 5 phút một lần để không ghi CSDL mỗi request
    if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 300_000) await this.prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
    return { ...toAuthUser(u), mfa: { enabled: false, verified: false }, ipExempt: u.ipExempt, apiKeyId: key.id };
  }

  private async resolveProperty(scope: Exclude<Scope, 'any'>, req: Request): Promise<string> {
    const p = (req.params ?? {}) as Record<string, string>;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
    let pid: string | null | undefined;
    switch (scope) {
      case 'param:propertyId':
        pid = p.propertyId;
        break;
      case 'body:propertyId':
        pid = typeof b.propertyId === 'string' ? b.propertyId : null;
        break;
      case 'folio':
        pid = uuid(p.id) && (await this.prisma.folio.findUnique({ where: { id: p.id as string }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'reservation':
        pid = uuid(p.id) && (await this.prisma.reservation.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'folioLine':
        pid = uuid(p.id) && (await this.prisma.folioLine.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'nightAudit':
        pid = uuid(p.id) && (await this.prisma.nightAudit.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'einvoice':
        pid = uuid(p.id) && (await this.prisma.eInvoice.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'paymentRequest':
        pid = (await this.prisma.paymentRequest.findUnique({ where: { paymentRef: String(p.ref ?? '').toUpperCase() }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'guestMessage':
        pid = uuid(p.id) && (await this.prisma.guestMessage.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'stayIncident':
        pid = uuid(p.id) && (await this.prisma.stayIncident.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'staySurvey':
        pid = uuid(p.id) && (await this.prisma.staySurvey.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'stayFeedback':
        pid = uuid(p.id) && (await this.prisma.stayFeedback.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'room':
        pid = uuid(p.id) && (await this.prisma.room.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'roomType':
        pid = uuid(p.id) && (await this.prisma.roomType.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'outOfOrder':
        pid = uuid(p.id) && (await this.prisma.roomOutOfOrder.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'linenManifest':
        pid = uuid(p.id) && (await this.prisma.linenManifest.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'spaAppointment':
        pid = uuid(p.id) && (await this.prisma.spaAppointment.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'spaService':
        pid = uuid(p.id) && (await this.prisma.spaService.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'fnbOutlet':
        pid = uuid(p.id) && (await this.prisma.fnbOutlet.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'fnbCheck':
        pid = uuid(p.id) && (await this.prisma.fnbCheck.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'fnbCheckItem':
        pid = uuid(p.id) && (await this.prisma.fnbCheckItem.findUnique({ where: { id: p.id }, select: { check: { select: { propertyId: true } } } }))?.check.propertyId;
        break;
      case 'fnbMenuItem':
        pid = uuid(p.id) && (await this.prisma.fnbMenuItem.findUnique({ where: { id: p.id }, select: { outlet: { select: { propertyId: true } } } }))?.outlet.propertyId;
        break;
      case 'employee':
        pid = uuid(p.id) && (await this.prisma.employee.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'scPeriod':
        pid = uuid(p.id) && (await this.prisma.scPeriod.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'guest':
        pid = uuid(p.id) && (await this.prisma.reservation.findFirst({ where: { guestId: p.id }, orderBy: { checkIn: 'desc' }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'contract':
        pid = uuid(p.id) && (await this.prisma.salesContract.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'commission':
        pid = uuid(p.id) && (await this.prisma.commission.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'event':
        pid = uuid(p.id) && (await this.prisma.event.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'eventSession':
        pid = uuid(p.id) && (await this.prisma.eventSession.findUnique({ where: { id: p.id }, select: { event: { select: { propertyId: true } } } }))?.event.propertyId;
        break;
      case 'eventTask':
        pid = uuid(p.id) && (await this.prisma.eventTask.findUnique({ where: { id: p.id }, select: { event: { select: { propertyId: true } } } }))?.event.propertyId;
        break;
      case 'payment':
        pid = uuid(p.id) && (await this.prisma.payment.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'yieldRule':
        pid = uuid(p.id) && (await this.prisma.yieldRule.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'rateLock':
        pid = uuid(p.id) && (await this.prisma.rateLock.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'upgradeOffer':
        pid = uuid(p.id) && (await this.prisma.upgradeOffer.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'eventItem':
        pid = uuid(p.id) && (await this.prisma.eventItem.findUnique({ where: { id: p.id }, select: { session: { select: { event: { select: { propertyId: true } } } } } }))?.session.event.propertyId;
        break;
      case 'functionSpace':
        pid = uuid(p.id) && (await this.prisma.functionSpace.findUnique({ where: { id: p.id }, select: { propertyId: true } }))?.propertyId;
        break;
      case 'body:folioId':
        pid = uuid(b.folioId) && (await this.prisma.folio.findUnique({ where: { id: b.folioId as string }, select: { propertyId: true } }))?.propertyId;
        break;
    }
    if (!pid) {
      // Không tra được cơ sở: để controller trả 400/404 như bình thường, nhưng chỉ khi người dùng có quyền ở đâu đó.
      if (scope.startsWith('body:') || scope === 'param:propertyId') throw new NotFoundException('Không xác định được cơ sở');
      throw new NotFoundException('Không tìm thấy dữ liệu');
    }
    return pid;
  }
}

type UserWithAccess = {
  id: string;
  username: string;
  fullName: string;
  roles: { role: Role; propertyId: string | null }[];
  positions: { propertyId: string | null; position: { code: string; roles: Role[]; perms: string[]; isActive: boolean } }[];
  /** Phase 159: quyền thay có thời hạn (chỉ khi nạp kèm) */
  actingDelegations?: { id: string; propertyId: string | null; startsAt: Date; endsAt: Date; revokedAt: Date | null; position: { code: string; name: string; roles: Role[]; perms: string[]; isActive: boolean } }[];
};
/** Phase 159: nạp kèm quyền thay đang hiệu lực khi tải người dùng cho một request */
export const actingInclude = (now = new Date()) => ({
  where: { revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now } },
  select: { id: true, propertyId: true, startsAt: true, endsAt: true, revokedAt: true, position: { select: { code: true, name: true, roles: true, perms: true, isActive: true } } },
});

/**
 * Vai trò hiệu lực = vai trò gán trực tiếp + vai trò của các chức danh (theo cơ sở).
 * Quyền chi tiết = bộ mặc định của vai trò gán trực tiếp + quyền của các chức danh (kiêm nhiệm cộng dồn).
 */
export function toAuthUser(u: UserWithAccess, now = new Date()): AuthUser {
  // quyền thay: chức danh tạm thời tại đúng cơ sở, chỉ trong khung thời gian, không phải chức danh quản trị
  const acting = (u.actingDelegations ?? []).filter((d) => !d.revokedAt && d.startsAt <= now && now < d.endsAt && d.position.isActive && !d.position.roles.includes(Role.ADMIN));
  const positions = [...u.positions.filter((p) => p.position.isActive), ...acting.map((d) => ({ propertyId: d.propertyId, position: d.position }))];
  const roles = new Map<string, { role: Role; propertyId: string | null }>();
  for (const r of u.roles) roles.set(`${r.role}|${r.propertyId}`, { role: r.role, propertyId: r.propertyId });
  for (const p of positions) for (const role of p.position.roles) roles.set(`${role}|${p.propertyId}`, { role, propertyId: p.propertyId });
  const perms = [
    ...u.roles.map((r) => ({ propertyId: r.propertyId, codes: roleDefaultPerms(r.role as RoleCode) })),
    ...positions.map((p) => ({ propertyId: p.propertyId, codes: p.position.perms })),
  ];
  const out: AuthUser = { id: u.id, username: u.username, fullName: u.fullName, roles: [...roles.values()], perms };
  if (acting.length) out.acting = acting.map((d) => ({ id: d.id, positionCode: d.position.code, positionName: d.position.name, propertyId: d.propertyId, endsAt: d.endsAt.toISOString() }));
  return out;
}

/** Tải file hàng loạt (Excel / CSV / tệp ngân hàng / MISA) */
export function isExport(req: Request) {
  const f = String((req.query as Record<string, unknown> | undefined)?.format ?? '').toLowerCase();
  return f === 'xlsx' || f === 'csv' || /(\.(csv|xlsx|json)|\/(xlsx|csv|bank-file|export))$/i.test(req.path);
}
