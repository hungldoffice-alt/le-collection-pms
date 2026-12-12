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
import { ALLOW, IS_PUBLIC, PERM, SENSITIVE, Scope } from './decorators';
import { aiGate, isAiAgent } from '../security/ai-gate';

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
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const user = await this.authenticate(req.headers.authorization);
    req.user = user;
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
   * @param allowSocketTicket vé WebSocket (typ "ws", sống 2 phút) chỉ dùng được để mở kết nối realtime, không gọi được REST.
   * Nhờ vậy trình duyệt không cần cầm token đăng nhập (cookie httpOnly) để nghe sự kiện.
   */
  async authenticate(header?: string, allowSocketTicket = false): Promise<AuthUser> {
    const m = header?.match(/^Bearer\s+(.+)$/i);
    if (!m) throw new UnauthorizedException('Chưa đăng nhập');
    let sub: string;
    let tv: number;
    try {
      const p = await this.jwt.verifyAsync<{ sub: string; typ?: string; tv?: number }>(m[1]);
      if (p.typ === 'ws' && !allowSocketTicket) throw new Error('vé WebSocket');
      sub = p.sub;
      tv = p.tv ?? 0;
    } catch {
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
    }
    const u = await this.prisma.user.findUnique({ where: { id: sub }, include: { roles: true, positions: { include: { position: true } } } });
    if (!u || !u.isActive) throw new UnauthorizedException(u?.lockReason ? `Tài khoản đang bị khoá: ${u.lockReason}` : 'Tài khoản không còn hoạt động');
    // Mật khẩu đã đổi / đặt lại hoặc tài khoản từng bị khoá sau khi phát token này: bắt đăng nhập lại
    if (tv !== u.tokenVersion) throw new UnauthorizedException('Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại');
    return toAuthUser(u);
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
};

/**
 * Vai trò hiệu lực = vai trò gán trực tiếp + vai trò của các chức danh (theo cơ sở).
 * Quyền chi tiết = bộ mặc định của vai trò gán trực tiếp + quyền của các chức danh (kiêm nhiệm cộng dồn).
 */
export function toAuthUser(u: UserWithAccess): AuthUser {
  const positions = u.positions.filter((p) => p.position.isActive);
  const roles = new Map<string, { role: Role; propertyId: string | null }>();
  for (const r of u.roles) roles.set(`${r.role}|${r.propertyId}`, { role: r.role, propertyId: r.propertyId });
  for (const p of positions) for (const role of p.position.roles) roles.set(`${role}|${p.propertyId}`, { role, propertyId: p.propertyId });
  const perms = [
    ...u.roles.map((r) => ({ propertyId: r.propertyId, codes: roleDefaultPerms(r.role as RoleCode) })),
    ...positions.map((p) => ({ propertyId: p.propertyId, codes: p.position.perms })),
  ];
  return { id: u.id, username: u.username, fullName: u.fullName, roles: [...roles.values()], perms };
}
