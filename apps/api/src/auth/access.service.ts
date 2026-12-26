import { revokeAllSessionsTx } from './session-store';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { hashPassword, Role } from '@lc/db';
import { expandPerms, MODULES, PERM_CODES, PERMISSIONS, PRIVILEGE_GROUP_LABELS, privilegeGroups, POSITION_TEMPLATES, ROLE_LABELS, TEMPLATE_SETS, type TemplateSet, LEAN_POSITION_TEMPLATES, roleDefaultPerms, type RoleCode } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { RedisService } from '../redis/redis.service';
import { isUniqueViolation, PrismaService } from '../prisma/prisma.service';
import { actingInclude, toAuthUser } from './auth.guard';
import { type AuthUser, rolesAt } from './auth.types';
import { assertCanGrant, heldInclude, isChainAdmin as isAdmin, managesAt, positionAssignment, roleAssignment, whyNotManage } from './account-guard';

const USER_SELECT = {
  id: true,
  username: true,
  fullName: true,
  isActive: true,
  lockReason: true,
  lockedAt: true,
  lockedBy: true,
  lastLoginAt: true,
  createdAt: true,
  roles: { select: { role: true, propertyId: true } },
  positions: { select: { id: true, propertyId: true, position: { select: { id: true, code: true, name: true, department: true } } } },
} as const;

/**
 * Tài khoản và chức danh theo quy định phân quyền Smile:
 * - chức danh định nghĩa vai trò (màn hình) và quyền chi tiết (thao tác nhạy cảm), cấp theo cơ sở, kiêm nhiệm cộng dồn;
 * - khoá tạm thời có lý do (điều tra, vi phạm), khoá vĩnh viễn khi nghỉ việc; mọi thay đổi ghi nhật ký.
 */
@Injectable()
export class AccessService implements OnModuleInit {
  private readonly log = new Logger(AccessService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly realtime: RealtimeGateway,
  ) {}

  /** Lần đầu chạy (bảng chức danh trống): nạp chức danh mẫu */
  async onModuleInit() {
    try {
      if ((await this.prisma.position.count()) === 0) {
        const n = await this.loadTemplates(null, 'all');
        this.log.log(`Đã nạp ${n.created} chức danh mẫu`);
      }
    } catch (e) {
      this.log.warn(`Không nạp được chức danh mẫu: ${(e as Error).message}`);
    }
  }

  catalog() {
    return { modules: MODULES, permissions: PERMISSIONS, roles: Object.entries(ROLE_LABELS).map(([code, label]) => ({ code, label, perms: roleDefaultPerms(code as RoleCode) })), templates: POSITION_TEMPLATES.map((t) => ({ ...t, perms: expandPerms(t.perms) })), leanTemplates: LEAN_POSITION_TEMPLATES.map((t) => ({ ...t, perms: expandPerms(t.perms) })) };
  }

  // ------------------------------------------------------------ chức danh

  async positions() {
    const rows = await this.prisma.position.findMany({ orderBy: [{ department: 'asc' }, { name: 'asc' }], include: { _count: { select: { users: true } } } });
    return rows.map(({ _count, ...p }) => ({ ...p, userCount: _count.users, privileged: privilegeGroups(p.roles, p.perms).map((g) => PRIVILEGE_GROUP_LABELS[g]) }));
  }

  /** Nạp các chức danh mẫu còn thiếu (theo mã) của một bộ (Smile đầy đủ hoặc bộ gọn kiêm nhiệm); không ghi đè chức danh đã có */
  async loadTemplates(u: AuthUser | null, set: TemplateSet | 'all' = 'smile') {
    if (u) this.checkSharedPositions(u);
    const existing = new Set((await this.prisma.position.findMany({ select: { code: true } })).map((p) => p.code));
    const pool = set === 'all' ? [...TEMPLATE_SETS.smile, ...TEMPLATE_SETS.lean] : TEMPLATE_SETS[set];
    const todo = pool.filter((t) => !existing.has(t.code));
    await this.prisma.$transaction(async (tx) => {
      for (const t of todo) await tx.position.create({ data: { code: t.code, name: t.name, department: t.department, roles: t.roles as Role[], perms: expandPerms(t.perms), updatedBy: u?.username ?? 'system' } });
      if (todo.length) await this.audit.log(tx, { actor: u?.username ?? 'system', action: 'position.templates', entity: 'position', after: { created: todo.map((t) => t.code) } });
    });
    return { created: todo.length, codes: todo.map((t) => t.code) };
  }

  async createPosition(d: { code: string; name: string; department: string; roles: Role[]; perms: string[]; isActive?: boolean; note?: string }, u: AuthUser) {
    this.checkSharedPositions(u);
    const perms = this.cleanPerms(d.perms);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const p = await tx.position.create({ data: { code: d.code, name: d.name.trim(), department: d.department.trim(), roles: d.roles, perms, isActive: d.isActive ?? true, note: d.note ?? null, updatedBy: u.username } });
        await this.audit.log(tx, { actor: u.username, action: 'position.create', entity: 'position', entityId: p.id, after: p });
        return p;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Mã chức danh đã có');
      throw e;
    }
  }

  async updatePosition(id: string, d: { name?: string; department?: string; roles?: Role[]; perms?: string[]; isActive?: boolean; note?: string }, u: AuthUser) {
    this.checkSharedPositions(u);
    const before = await this.prisma.position.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có chức danh');
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.position.update({ where: { id }, data: { name: d.name?.trim(), department: d.department?.trim(), roles: d.roles, perms: d.perms ? this.cleanPerms(d.perms) : undefined, isActive: d.isActive, note: d.note, updatedBy: u.username } });
      const added = p.perms.filter((c) => !before.perms.includes(c));
      const removed = before.perms.filter((c) => !p.perms.includes(c));
      await this.audit.log(tx, { actor: u.username, action: 'position.update', entity: 'position', entityId: id, before: { roles: before.roles, isActive: before.isActive }, after: { roles: p.roles, isActive: p.isActive, added, removed } });
      return p;
    });
  }

  // ------------------------------------------------------------ tài khoản

  async users(actor: AuthUser) {
    const [users, emps, held] = await Promise.all([
      this.prisma.user.findMany({ orderBy: { username: 'asc' }, select: USER_SELECT }),
      this.prisma.employee.findMany({ where: { userId: { not: null } }, select: { id: true, userId: true, code: true, fullName: true, propertyId: true, status: true } }),
      isAdmin(actor) ? [] : this.prisma.user.findMany({ include: heldInclude() }),
    ]);
    const heldBy = new Map(held.map((h) => [h.id, h]));
    // lockedFor: vì sao người đang xem không sửa được tài khoản này (null = sửa được)
    return users.map((x) => {
      const employee = emps.find((e) => e.userId === x.id) ?? null;
      const h = heldBy.get(x.id);
      return { ...x, employee, lockedFor: h ? whyNotManage(actor, h, employee?.propertyId) : null };
    });
  }

  /** Quyền hiệu lực của một tài khoản theo từng cơ sở (để kiểm tra trước khi bàn giao) */
  async access(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, include: { roles: true, positions: { include: { position: true } }, actingDelegations: actingInclude() } });
    if (!u) throw new NotFoundException('Không có tài khoản');
    const au = toAuthUser(u);
    const props = await this.prisma.property.findMany({ select: { id: true, name: true }, orderBy: { id: 'asc' } });
    return props.map((p) => {
      const roles = [...rolesAt(au, p.id)];
      const admin = roles.includes(Role.ADMIN);
      const codes = admin ? PERMISSIONS.map((x) => x.code) : [...new Set((au.perms ?? []).filter((e) => e.propertyId === null || e.propertyId === p.id).flatMap((e) => e.codes))];
      return { propertyId: p.id, propertyName: p.name, roles, perms: codes.sort() };
    });
  }

  async createUser(actor: AuthUser, d: { username: string; fullName: string; password: string; roles?: { role: Role; propertyId?: string | null }[]; positions?: { positionId: string; propertyId?: string | null }[] }) {
    const roles = d.roles ?? [];
    const positions = d.positions ?? [];
    if (!roles.length && !positions.length) throw new BadRequestException('Cần ít nhất một chức danh hoặc một vai trò');
    await this.checkProps([...roles, ...positions].map((r) => r.propertyId ?? null));
    assertCanGrant(actor, roles.map(roleAssignment));
    await this.checkPositions(actor, positions);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: {
            username: d.username.trim().toLowerCase(),
            fullName: d.fullName.trim(),
            passwordHash: hashPassword(d.password),
            roles: { create: roles.map((r) => ({ role: r.role, propertyId: r.propertyId ?? null })) },
            positions: { create: positions.map((p) => ({ positionId: p.positionId, propertyId: p.propertyId ?? null, createdBy: actor.username })) },
          },
          select: USER_SELECT,
        });
        await this.audit.log(tx, { actor: actor.username, action: 'user.create', entity: 'user', entityId: u.id, after: { username: u.username, roles: u.roles, positions: u.positions.map((p) => ({ code: p.position.code, propertyId: p.propertyId })) }, sensitive: true });
        return u;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Tên đăng nhập đã tồn tại');
      throw e;
    }
  }

  async updateUser(actor: AuthUser, id: string, d: { fullName?: string; isActive?: boolean; password?: string; roles?: { role: Role; propertyId?: string | null }[] }) {
    const before = await this.prisma.user.findUnique({ where: { id }, include: { roles: true } });
    if (!before) throw new NotFoundException('Không có tài khoản');
    if (id === actor.id && d.isActive === false) throw new BadRequestException('Không tự khoá tài khoản của mình');
    if (d.roles) this.checkNotSelf(actor, id);
    // tự sửa họ tên của mình vẫn được; mật khẩu của mình đổi ở trang Tài khoản của tôi (phải nhập mật khẩu cũ)
    const ownName = id === actor.id && !d.roles && d.password === undefined && d.isActive === undefined;
    if (!ownName) await this.checkTarget(actor, id);
    if (d.roles) {
      await this.checkProps(d.roles.map((r) => r.propertyId ?? null));
      assertCanGrant(actor, d.roles.map(roleAssignment));
    }
    return this.prisma.$transaction(async (tx) => {
      if (d.roles) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: d.roles.map((r) => ({ userId: id, role: r.role, propertyId: r.propertyId ?? null })) });
      }
      const lock = d.isActive === false && before.isActive ? { lockReason: before.lockReason ?? 'Khoá bởi quản trị', lockedAt: new Date(), lockedBy: actor.username } : d.isActive === true ? { lockReason: null, lockedAt: null, lockedBy: null } : {};
      const u = await tx.user.update({ where: { id }, data: { fullName: d.fullName?.trim(), isActive: d.isActive, passwordHash: d.password ? hashPassword(d.password) : undefined, ...lock, ...(d.password || d.isActive === false ? { tokenVersion: { increment: 1 } } : {}) }, select: USER_SELECT });
      if (d.password || (d.isActive === false && before.isActive)) await revokeAllSessionsTx(tx, id, actor.username, d.password ? 'Quản trị đặt lại mật khẩu' : 'Khoá tài khoản');
      await this.audit.log(tx, { actor: actor.username, action: 'user.update', entity: 'user', entityId: id, before: { isActive: before.isActive, roles: before.roles.map((r) => ({ role: r.role, propertyId: r.propertyId })) }, after: { isActive: u.isActive, roles: u.roles, passwordReset: !!d.password }, sensitive: true });
      return u;
    });
  }

  /** Thay toàn bộ chức danh của tài khoản (kiêm nhiệm: nhiều chức danh, mỗi chức danh một cơ sở hoặc toàn chuỗi) */
  async setPositions(actor: AuthUser, id: string, positions: { positionId: string; propertyId?: string | null }[]) {
    const before = await this.prisma.user.findUnique({ where: { id }, include: { roles: true, positions: { include: { position: true } } } });
    if (!before) throw new NotFoundException('Không có tài khoản');
    this.checkNotSelf(actor, id);
    await this.checkTarget(actor, id);
    await this.checkProps(positions.map((p) => p.propertyId ?? null));
    await this.checkPositions(actor, positions);
    const key = (p: { positionId: string; propertyId?: string | null }) => `${p.positionId}|${p.propertyId ?? ''}`;
    const uniq = [...new Map(positions.map((p) => [key(p), p])).values()];
    return this.prisma.$transaction(async (tx) => {
      await tx.userPosition.deleteMany({ where: { userId: id } });
      if (uniq.length) await tx.userPosition.createMany({ data: uniq.map((p) => ({ userId: id, positionId: p.positionId, propertyId: p.propertyId ?? null, createdBy: actor.username })) });
      const u = await tx.user.findUniqueOrThrow({ where: { id }, select: USER_SELECT });
      await this.audit.log(tx, {
        actor: actor.username,
        action: 'user.positions',
        entity: 'user',
        entityId: id,
        before: before.positions.map((p) => ({ code: p.position.code, propertyId: p.propertyId })),
        after: u.positions.map((p) => ({ code: p.position.code, propertyId: p.propertyId })),
        sensitive: true,
      });
      return u;
    });
  }

  async lock(actor: AuthUser, id: string, reason: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, include: { roles: true } });
    if (!u) throw new NotFoundException('Không có tài khoản');
    await this.checkTarget(actor, id);
    if (id === actor.id) throw new BadRequestException('Không tự khoá tài khoản của mình');
    if (!u.isActive) throw new ConflictException('Tài khoản đã bị khoá');
    const r = await this.prisma.$transaction(async (tx) => {
      const r = await tx.user.update({ where: { id }, data: { isActive: false, lockReason: reason.trim(), lockedAt: new Date(), lockedBy: actor.username, tokenVersion: { increment: 1 } }, select: USER_SELECT });
      await this.audit.log(tx, { actor: actor.username, action: 'user.lock', entity: 'user', entityId: id, after: { reason }, sensitive: true });
      await revokeAllSessionsTx(tx, id, actor.username, `Khoá tài khoản: ${reason.trim()}`.slice(0, 300));
      return r;
    });
    this.realtime.disconnectUser(id);
    return r;
  }

  /** Nhân viên để gắn với tài khoản (ô chọn trong hộp sửa tài khoản): còn làm việc hoặc đã gắn sẵn */
  async linkableEmployees(actor: AuthUser) {
    const rows = await this.prisma.employee.findMany({
      where: { status: { not: 'TERMINATED' } },
      orderBy: [{ propertyId: 'asc' }, { code: 'asc' }],
      select: { id: true, code: true, fullName: true, propertyId: true, position: true, status: true, userId: true },
    });
    return rows.filter((e) => managesAt(actor, e.propertyId));
  }

  /**
   * Gắn (hoặc bỏ gắn, employeeId = null) tài khoản đăng nhập với hồ sơ nhân viên. Một tài khoản một nhân viên.
   * Khi đã gắn, nhân viên nghỉ việc / tạm đình chỉ thì tài khoản tự khoá; chấm công, ca, nhật ký thao tác khớp đúng người.
   */
  async linkEmployee(actor: AuthUser, id: string, employeeId: string | null) {
    const u = await this.prisma.user.findUnique({ where: { id }, include: { roles: true } });
    if (!u) throw new NotFoundException('Không có tài khoản');
    await this.checkTarget(actor, id);
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.employee.findFirst({ where: { userId: id }, select: { id: true, code: true } });
      let after: { id: string; code: string; fullName: string } | null = null;
      if (employeeId) {
        const e = await tx.employee.findUnique({ where: { id: employeeId }, select: { id: true, code: true, fullName: true, status: true, userId: true, propertyId: true } });
        if (!e) throw new NotFoundException('Không có nhân viên');
        if (!managesAt(actor, e.propertyId)) throw new ForbiddenException('Nhân viên này thuộc cơ sở bạn không quản lý: nhờ quản trị toàn hệ thống');
        if (e.status === 'TERMINATED') throw new ConflictException(`Nhân viên ${e.code} đã nghỉ việc, không gắn tài khoản được`);
        if (e.userId && e.userId !== id) throw new ConflictException(`Nhân viên ${e.code} đã gắn với tài khoản khác. Bỏ gắn ở tài khoản đó trước`);
        after = e;
      }
      if (before?.id === after?.id) return { employee: after ? { id: after.id, code: after.code, fullName: after.fullName } : null, changed: false };
      if (before) await tx.employee.update({ where: { id: before.id }, data: { userId: null } });
      if (after) await tx.employee.update({ where: { id: after.id }, data: { userId: id } });
      await this.audit.log(tx, { actor: actor.username, action: 'user.employee_link', entity: 'user', entityId: id, before: { employee: before?.code ?? null }, after: { employee: after?.code ?? null }, sensitive: true });
      return { employee: after ? { id: after.id, code: after.code, fullName: after.fullName } : null, changed: true };
    });
  }

  async unlock(actor: AuthUser, id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, include: { roles: true } });
    if (!u) throw new NotFoundException('Không có tài khoản');
    await this.checkTarget(actor, id);
    if (u.isActive) {
      // tài khoản không bị khoá nhưng đang bị chặn tạm do đăng nhập sai nhiều lần: xoá bộ đếm
      const { count } = await this.redis.peek(`login:user:${u.username}`).catch(() => ({ count: 0, ttl: 0 }));
      if (count === 0) throw new ConflictException('Tài khoản đang hoạt động');
      await this.redis.clear(`login:user:${u.username}`);
      await this.prisma.$transaction((tx) => this.audit.log(tx, { actor: actor.username, action: 'user.unlock_login', entity: 'user', entityId: id, before: { fails: count }, sensitive: true }));
      return this.prisma.user.findUniqueOrThrow({ where: { id }, select: USER_SELECT });
    }
    const emp = await this.prisma.employee.findFirst({ where: { userId: id } });
    if (emp?.status === 'TERMINATED') throw new ConflictException(`Nhân viên ${emp.code} đã nghỉ việc: tài khoản khoá vĩnh viễn, tạo tài khoản mới nếu quay lại làm`);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.user.update({ where: { id }, data: { isActive: true, lockReason: null, lockedAt: null, lockedBy: null }, select: USER_SELECT });
      await this.audit.log(tx, { actor: actor.username, action: 'user.unlock', entity: 'user', entityId: id, before: { reason: u.lockReason }, sensitive: true });
      return r;
    }).then(async (r) => {
      // mở khoá cũng xoá bộ đếm đăng nhập sai
      await this.redis.clear(`login:user:${u.username}`).catch(() => undefined);
      return r;
    });
  }

  // ------------------------------------------------------------ chốt chặn leo thang quyền

  /** Không sửa tài khoản đặc quyền, tài khoản toàn chuỗi hay tài khoản ở cơ sở mình không quản lý (xem account-guard.ts) */
  private async checkTarget(actor: AuthUser, id: string) {
    if (isAdmin(actor)) return;
    const [t, emp] = await Promise.all([this.prisma.user.findUniqueOrThrow({ where: { id }, include: heldInclude() }), this.prisma.employee.findFirst({ where: { userId: id }, select: { propertyId: true } })]);
    const why = whyNotManage(actor, t, emp?.propertyId);
    if (why) throw new ForbiddenException(why);
  }
  /** Kiểm toán 14/12/2026: người giữ SYS.USER không tự đổi vai trò / chức danh của chính mình */
  private checkNotSelf(actor: AuthUser, targetId: string) {
    if (targetId === actor.id && !isAdmin(actor)) throw new ForbiddenException('Không tự đổi vai trò / chức danh của chính mình: nhờ quản trị toàn hệ thống');
  }
  /** Chức danh dùng chung mọi cơ sở: sửa một chức danh là đổi quyền của mọi người đang giữ, nên chỉ quản trị toàn hệ thống */
  private checkSharedPositions(actor: AuthUser) {
    if (!isAdmin(actor)) throw new ForbiddenException('Chức danh dùng chung cho mọi cơ sở: chỉ quản trị toàn hệ thống được thêm hoặc sửa');
  }
  private async checkPositions(actor: AuthUser, list: { positionId: string; propertyId?: string | null }[]) {
    if (!list.length) return;
    const ids = list.map((p) => p.positionId);
    const ps = new Map((await this.prisma.position.findMany({ where: { id: { in: ids } } })).map((p) => [p.id, p]));
    if (ps.size !== new Set(ids).size) throw new BadRequestException('Có chức danh không tồn tại');
    const off = [...ps.values()].filter((p) => !p.isActive);
    if (off.length) throw new BadRequestException(`Chức danh đã ngừng dùng: ${off.map((p) => p.code).join(', ')}`);
    assertCanGrant(actor, list.map((x) => positionAssignment(ps.get(x.positionId)!, x.propertyId)));
  }
  private async checkProps(ids: (string | null)[]) {
    const props = new Set((await this.prisma.property.findMany({ select: { id: true } })).map((p) => p.id));
    for (const id of ids) if (id && !props.has(id)) throw new BadRequestException(`Không có cơ sở ${id}`);
  }
  private cleanPerms(perms: string[]) {
    const bad = perms.filter((c) => !PERM_CODES.has(c));
    if (bad.length) throw new BadRequestException(`Quyền không có trong danh mục: ${bad.join(', ')}`);
    return [...new Set(perms)].sort();
  }
}

