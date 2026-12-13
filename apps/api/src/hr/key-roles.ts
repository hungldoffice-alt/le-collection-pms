import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { EmploymentStatus, Prisma, Role } from '@lc/db';
import { IsDateString, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { ACTING_MAX_DAYS_DEFAULT, actingWindowError, addDays, fromDbDate, KEY_ROLE_CHAIN_OK, KEY_ROLE_LABEL, KEY_ROLES, keyRoleCoverage, permImplies, toDbDate, type CoverageFlag, type IsoDate, type KeyRole } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { can, hasPerm } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Phase 159: vị trí then chốt (kế toán trưởng, kiểm toán đêm, trưởng buồng phòng, trưởng kỹ thuật, trưởng xưởng) cần
 * người phụ trách và người dự phòng đã được đào tạo / chứng nhận; thiếu dự phòng là điểm hỏng đơn lẻ (ZERO_BACKUP_COVERAGE).
 * Quyền thay (acting) giao một chức danh có thời hạn cho một tài khoản, có nhật ký, hết hạn tự mất hiệu lực.
 */
const todayVN = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) as IsoDate;
export const NIGHT_AUDIT_SOP = 'SOP_NIGHT_AUDIT';
const KEYROLE_ROLES = [Role.MANAGER, Role.HR];
export const actingMaxDays = () => {
  const v = Math.floor(Number(process.env.ACTING_MAX_DAYS ?? ACTING_MAX_DAYS_DEFAULT));
  return Number.isFinite(v) && v >= 1 ? Math.min(v, 90) : ACTING_MAX_DAYS_DEFAULT;
};

export class KeyRoleAssignDto {
  /** null = toàn chuỗi (chỉ kế toán trưởng) */
  @ValidateIf((o) => o.propertyId !== null) @IsString() @MaxLength(40) propertyId!: string | null;
  @IsIn(KEY_ROLES) roleCode!: KeyRole;
  @IsUUID() employeeId!: string;
  @IsIn(['PRIMARY', 'BACKUP']) kind!: 'PRIMARY' | 'BACKUP';
  /** Số chứng chỉ / quyết định / biên bản đào tạo (bắt buộc với người dự phòng) */
  @IsOptional() @IsString() @MaxLength(120) certificationRef?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) certifiedOn?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) validUntil?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class RevokeDto {
  @IsString() @MinLength(5) @MaxLength(500) reason!: string;
}
export class KeyRoleQuery {
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string;
}
export class ActingDto {
  @ValidateIf((o) => o.propertyId !== null) @IsString() @MaxLength(40) propertyId!: string | null;
  @IsUUID() positionId!: string;
  @IsUUID() delegateUserId!: string;
  @IsDateString() startsAt!: string;
  @IsDateString() endsAt!: string;
  @IsString() @MinLength(10) @MaxLength(500) reason!: string;
  @IsOptional() @IsIn(KEY_ROLES) keyRole?: KeyRole;
  /** Người đang vắng mà quyền thay thế chỗ (tên đăng nhập) */
  @IsOptional() @IsString() @MaxLength(80) forUsername?: string;
}
export class ActingQuery {
  @IsOptional() @IsString() @MaxLength(40) propertyId?: string;
  @IsOptional() @IsIn(['live', 'all']) view?: 'live' | 'all';
}

type Db = PrismaService | Prisma.TransactionClient;
export interface KeyRoleCell {
  roleCode: KeyRole;
  label: string;
  flag: CoverageFlag;
  primaries: number;
  backups: number;
  people: { id: string; kind: 'PRIMARY' | 'BACKUP'; chain: boolean; employeeId: string; code: string; fullName: string; homePropertyId: string; live: boolean; why: string | null; certificationRef: string | null; certifiedOn: string | null; validUntil: string | null; expiresSoon: boolean }[];
}

/** Vị trí nào áp dụng cho cơ sở: có phòng thì cần kiểm toán đêm / buồng phòng / kỹ thuật; có xưởng (nước, giặt) thì cần trưởng xưởng */
export async function applicableKeyRoles(db: Db, pids: string[], today: IsoDate): Promise<Map<string, KeyRole[]>> {
  const since = new Date(`${addDays(today, -365)}T00:00:00Z`);
  const [rooms, batches, laundry] = await Promise.all([
    db.room.groupBy({ by: ['propertyId'], where: { propertyId: { in: pids }, isActive: true }, _count: true }),
    db.productionBatch.groupBy({ by: ['propertyId'], where: { propertyId: { in: pids }, runDate: { gte: since } }, _count: true }),
    db.laundryOrder.groupBy({ by: ['plantPropertyId'], where: { plantPropertyId: { in: pids }, receivedAt: { gte: since } }, _count: true }),
  ]);
  const hasRooms = new Set(rooms.map((r) => r.propertyId));
  const hasPlant = new Set([...batches.map((b) => b.propertyId), ...laundry.map((l) => l.plantPropertyId)]);
  return new Map(pids.map((pid) => [pid, KEY_ROLES.filter((r) => r === 'CHIEF_ACCOUNTANT' || (r === 'PLANT_SUPERVISOR' ? hasPlant.has(pid) : hasRooms.has(pid)))]));
}

/** Người có chứng chỉ Night Audit còn hiệu lực hôm nay */
async function nightAuditCertified(db: Db, employeeIds: string[], now: Date): Promise<Set<string>> {
  if (!employeeIds.length) return new Set();
  const certs = await db.sopCertification.findMany({ where: { employeeId: { in: employeeIds }, sopCode: NIGHT_AUDIT_SOP, revokedAt: null, certifiedAt: { lte: now }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { employeeId: true } });
  return new Set(certs.map((c) => c.employeeId));
}

/** Ma trận độ phủ theo cơ sở (dùng cho trang nhân sự, cảnh báo và sổ rủi ro) */
export async function keyRoleMatrixTx(db: Db, pids: string[], today: IsoDate, now = new Date()): Promise<{ propertyId: string; roles: KeyRoleCell[] }[]> {
  if (!pids.length) return [];
  const applicable = await applicableKeyRoles(db, pids, today);
  const rows = await db.keyRoleAssignment.findMany({
    where: { revokedAt: null, OR: [{ propertyId: { in: pids } }, { propertyId: null, roleCode: { in: [...KEY_ROLE_CHAIN_OK] } }] },
    include: { employee: { select: { id: true, code: true, fullName: true, propertyId: true, status: true, endDate: true } } },
    orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }],
  });
  const certified = await nightAuditCertified(db, rows.filter((r) => r.roleCode === 'NIGHT_AUDITOR').map((r) => r.employeeId), now);
  const soon = addDays(today, 30);
  return pids.map((pid) => ({
    propertyId: pid,
    roles: (applicable.get(pid) ?? []).map((roleCode) => {
      const mine = rows.filter((r) => r.roleCode === roleCode && (r.propertyId === pid || r.propertyId === null));
      const people = mine.map((r) => {
        const validUntil = r.validUntil ? fromDbDate(r.validUntil) : null;
        const left = r.employee.status !== EmploymentStatus.ACTIVE && r.employee.status !== EmploymentStatus.ON_LEAVE;
        const ended = !!r.employee.endDate && fromDbDate(r.employee.endDate) < today;
        const expired = !!validUntil && validUntil < today;
        const noCert = roleCode === 'NIGHT_AUDITOR' && !certified.has(r.employeeId);
        const why = left || ended ? 'Đã nghỉ việc' : expired ? 'Chứng nhận hết hạn' : noCert ? 'Chứng chỉ Night Audit không còn hiệu lực' : null;
        return {
          id: r.id, kind: r.kind as 'PRIMARY' | 'BACKUP', chain: r.propertyId === null, employeeId: r.employeeId, code: r.employee.code, fullName: r.employee.fullName, homePropertyId: r.employee.propertyId,
          live: !why, why, certificationRef: r.certificationRef, certifiedOn: r.certifiedOn ? fromDbDate(r.certifiedOn) : null, validUntil, expiresSoon: !!validUntil && validUntil >= today && validUntil <= soon,
        };
      });
      const cov = keyRoleCoverage(people.map((p) => ({ kind: p.kind, employeeId: p.employeeId, active: p.live, validUntil: p.validUntil })), today);
      return { roleCode, label: KEY_ROLE_LABEL[roleCode], flag: cov.flag, primaries: cov.primaries, backups: cov.backups, people };
    }),
  }));
}

/** Quyền ở cấp toàn chuỗi phải là vai trò gán toàn chuỗi (hasPerm với null khớp mọi cơ sở) */
function chainCan(u: AuthUser, roles: Role[], code: string) {
  if (u.roles.some((r) => r.role === Role.ADMIN && r.propertyId === null)) return true;
  return u.roles.some((r) => r.propertyId === null && roles.includes(r.role)) && (u.perms ?? []).some((e) => e.propertyId === null && e.codes.some((c) => permImplies(c, code)));
}
const isAdmin = (u: AuthUser) => u.roles.some((r) => r.role === Role.ADMIN);

@Injectable()
export class KeyRoleService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private scope(u: AuthUser, pids: string[]) {
    return pids.filter((pid) => can(u, KEYROLE_ROLES, pid) && hasPerm(u, 'HR.KEYROLE', pid));
  }
  private assertProperty(u: AuthUser, propertyId: string | null) {
    if (propertyId === null ? !chainCan(u, KEYROLE_ROLES, 'HR.KEYROLE') : !(can(u, KEYROLE_ROLES, propertyId) && hasPerm(u, 'HR.KEYROLE', propertyId)))
      throw new ForbiddenException(propertyId === null ? 'Phân công toàn chuỗi cần vai trò quản lý / nhân sự toàn chuỗi' : 'Không có quyền vị trí then chốt ở cơ sở này');
  }

  async matrix(u: AuthUser, q: KeyRoleQuery) {
    const all = (await this.prisma.property.findMany({ select: { id: true, name: true }, orderBy: { id: 'asc' } }));
    const pids = this.scope(u, q.propertyId ? [q.propertyId] : all.map((p) => p.id));
    if (q.propertyId && !pids.length) throw new ForbiddenException('Không có quyền vị trí then chốt ở cơ sở này');
    const today = todayVN();
    const m = await keyRoleMatrixTx(this.prisma, pids, today);
    const names = new Map(all.map((p) => [p.id, p.name]));
    const gaps = m.flatMap((p) => p.roles.filter((r) => r.flag !== 'OK').map((r) => ({ propertyId: p.propertyId, roleCode: r.roleCode, flag: r.flag })));
    return { today, chainEditable: chainCan(u, KEYROLE_ROLES, 'HR.KEYROLE'), properties: m.map((p) => ({ ...p, name: names.get(p.propertyId) ?? p.propertyId })), gaps };
  }

  /** Nhân viên chọn được: đang làm ở các cơ sở trong phạm vi (người dự phòng có thể ở cơ sở khác trong chuỗi) */
  async candidates(u: AuthUser) {
    const all = await this.prisma.property.findMany({ select: { id: true } });
    const pids = this.scope(u, all.map((p) => p.id));
    if (!pids.length) throw new ForbiddenException('Không có quyền vị trí then chốt');
    const emps = await this.prisma.employee.findMany({ where: { status: EmploymentStatus.ACTIVE }, select: { id: true, code: true, fullName: true, propertyId: true, department: true, position: true }, orderBy: [{ propertyId: 'asc' }, { code: 'asc' }] });
    const cert = await nightAuditCertified(this.prisma, emps.map((e) => e.id), new Date());
    return emps.map((e) => ({ ...e, nightAuditCertified: cert.has(e.id) }));
  }

  async assign(u: AuthUser, dto: KeyRoleAssignDto) {
    const pid = dto.propertyId ?? null;
    if (pid === null && !KEY_ROLE_CHAIN_OK.includes(dto.roleCode)) throw new BadRequestException(`${KEY_ROLE_LABEL[dto.roleCode]} phân công theo từng cơ sở`);
    this.assertProperty(u, pid);
    const today = todayVN();
    if (pid !== null) {
      const app = (await applicableKeyRoles(this.prisma, [pid], today)).get(pid) ?? [];
      if (!app.includes(dto.roleCode)) throw new BadRequestException({ code: 'KEYROLE_NOT_APPLICABLE', message: `Cơ sở này không cần vị trí ${KEY_ROLE_LABEL[dto.roleCode]} (không có phòng / xưởng)` });
    }
    const certRef = dto.certificationRef?.trim() || null;
    if (dto.kind === 'BACKUP' && (!certRef || certRef.length < 3 || !dto.certifiedOn)) throw new BadRequestException({ code: 'KEYROLE_BACKUP_CERT', message: 'Người dự phòng phải ghi số chứng nhận / biên bản đào tạo và ngày cấp' });
    if (dto.certifiedOn && dto.certifiedOn > today) throw new BadRequestException('Ngày cấp chứng nhận không được sau hôm nay');
    if (dto.validUntil && (dto.validUntil < today || (dto.certifiedOn && dto.validUntil < dto.certifiedOn))) throw new BadRequestException('Hạn chứng nhận đã qua hoặc trước ngày cấp');
    const emp = await this.prisma.employee.findUnique({ where: { id: dto.employeeId }, select: { id: true, code: true, fullName: true, status: true, propertyId: true } });
    if (!emp) throw new NotFoundException('Không có nhân viên');
    if (emp.status !== EmploymentStatus.ACTIVE) throw new BadRequestException('Nhân viên không còn đang làm việc');
    if (dto.roleCode === 'NIGHT_AUDITOR' && !(await nightAuditCertified(this.prisma, [emp.id], new Date())).has(emp.id))
      throw new ConflictException({ code: 'KEYROLE_NOT_CERTIFIED', message: `${emp.code} chưa có chứng chỉ Night Audit còn hiệu lực (cấp ở trang Phát triển nhân viên)` });
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`keyrole:${pid ?? '*'}:${dto.roleCode}`}))`;
      const live = await tx.keyRoleAssignment.findMany({ where: { propertyId: pid, roleCode: dto.roleCode, employeeId: emp.id, revokedAt: null } });
      if (live.some((r) => r.kind === dto.kind)) throw new ConflictException({ code: 'KEYROLE_DUPLICATE', message: 'Nhân viên đã được phân công vị trí này' });
      if (live.length) throw new ConflictException({ code: 'KEYROLE_SAME_PERSON', message: 'Người dự phòng phải khác người phụ trách' });
      const r = await tx.keyRoleAssignment.create({
        data: { propertyId: pid, roleCode: dto.roleCode, employeeId: emp.id, kind: dto.kind, certificationRef: certRef, certifiedOn: dto.certifiedOn ? toDbDate(dto.certifiedOn as IsoDate) : null, validUntil: dto.validUntil ? toDbDate(dto.validUntil as IsoDate) : null, note: dto.note?.trim() || null, createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: pid ?? undefined, action: 'hr.keyrole_assign', entity: 'key_role_assignment', entityId: r.id, after: { roleCode: dto.roleCode, kind: dto.kind, employee: emp.code, certificationRef: certRef, validUntil: dto.validUntil ?? null } });
      return r;
    });
  }

  async revoke(u: AuthUser, id: string, dto: RevokeDto) {
    const r = await this.prisma.keyRoleAssignment.findUnique({ where: { id }, include: { employee: { select: { code: true } } } });
    if (!r) throw new NotFoundException('Không có phân công');
    this.assertProperty(u, r.propertyId);
    if (r.revokedAt) throw new ConflictException('Phân công đã thu hồi');
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.keyRoleAssignment.update({ where: { id }, data: { revokedAt: new Date(), revokedBy: u.username, revokeReason: dto.reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId ?? undefined, action: 'hr.keyrole_revoke', entity: 'key_role_assignment', entityId: id, before: { roleCode: r.roleCode, kind: r.kind, employee: r.employee.code }, after: { reason: dto.reason.trim() } });
      return x;
    });
  }
}

@Injectable()
export class ActingService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Acting');
  private timer?: NodeJS.Timeout;
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  onModuleInit() {
    if (!runsBackground()) return;
    const every = +(process.env.ACTING_SCAN_MS ?? 60_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.scan().catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private assertGrant(u: AuthUser, propertyId: string | null) {
    if (propertyId === null ? !isAdmin(u) : !(can(u, [Role.MANAGER], propertyId) && hasPerm(u, 'HR.ACTING', propertyId)))
      throw new ForbiddenException(propertyId === null ? 'Quyền thay toàn chuỗi chỉ quản trị hệ thống giao' : 'Không có quyền giao quyền thay ở cơ sở này');
  }

  async list(u: AuthUser, q: ActingQuery) {
    const all = await this.prisma.property.findMany({ select: { id: true } });
    const pids = (q.propertyId ? [q.propertyId] : all.map((p) => p.id)).filter((pid) => can(u, [Role.MANAGER, Role.HR], pid) && (hasPerm(u, 'HR.ACTING', pid) || hasPerm(u, 'HR.KEYROLE', pid)));
    if (q.propertyId && !pids.length) throw new ForbiddenException('Không có quyền xem quyền thay ở cơ sở này');
    const now = new Date();
    const live = q.view !== 'all';
    const rows = await this.prisma.actingDelegation.findMany({
      where: { OR: [{ propertyId: { in: pids } }, ...(isAdmin(u) ? [{ propertyId: null }] : [])], ...(live ? { revokedAt: null, endsAt: { gt: now } } : {}) },
      include: { position: { select: { code: true, name: true, roles: true } }, delegate: { select: { username: true, fullName: true } } },
      orderBy: [{ endsAt: 'asc' }],
      take: 300,
    });
    return {
      maxDays: actingMaxDays(),
      rows: rows.map((r) => ({ ...r, state: r.revokedAt ? 'REVOKED' : r.endsAt <= now ? 'EXPIRED' : r.startsAt > now ? 'SCHEDULED' : 'ACTIVE', canRevoke: !r.revokedAt && r.endsAt > now && (r.propertyId === null ? isAdmin(u) : can(u, [Role.MANAGER], r.propertyId) && hasPerm(u, 'HR.ACTING', r.propertyId)) })),
    };
  }

  /** Chức danh và tài khoản chọn được khi giao quyền thay */
  async options(u: AuthUser) {
    const all = await this.prisma.property.findMany({ select: { id: true } });
    if (!all.some((p) => can(u, [Role.MANAGER], p.id) && hasPerm(u, 'HR.ACTING', p.id))) throw new ForbiddenException('Không có quyền giao quyền thay');
    const [positions, users] = await Promise.all([
      this.prisma.position.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true, department: true, roles: true, perms: true }, orderBy: { code: 'asc' } }),
      this.prisma.user.findMany({ where: { isActive: true, apiKeys: { none: {} } }, select: { id: true, username: true, fullName: true }, orderBy: { fullName: 'asc' } }),
    ]);
    return { maxDays: actingMaxDays(), positions: positions.map((p) => ({ id: p.id, code: p.code, name: p.name, department: p.department, roles: p.roles, adminOnly: positionAdminOnly(p) })), users: users.filter((x) => x.id !== u.id) };
  }

  async grant(u: AuthUser, dto: ActingDto) {
    const pid = dto.propertyId ?? null;
    this.assertGrant(u, pid);
    const now = new Date();
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    const err = actingWindowError(startsAt, endsAt, now, actingMaxDays());
    if (err) throw new BadRequestException({ code: 'ACTING_WINDOW', message: err });
    if (dto.delegateUserId === u.id) throw new ForbiddenException({ code: 'ACTING_SELF', message: 'Không tự giao quyền thay cho chính mình' });
    const [pos, delegate] = await Promise.all([
      this.prisma.position.findUnique({ where: { id: dto.positionId } }),
      this.prisma.user.findUnique({ where: { id: dto.delegateUserId }, select: { id: true, username: true, isActive: true, roles: { select: { role: true } } } }),
    ]);
    if (!pos || !pos.isActive) throw new NotFoundException('Không có chức danh đang dùng');
    if (!delegate || !delegate.isActive) throw new NotFoundException('Không có tài khoản đang hoạt động');
    if (pos.roles.includes(Role.ADMIN)) throw new BadRequestException({ code: 'ACTING_ADMIN_POSITION', message: 'Không giao quyền quản trị hệ thống qua quyền thay' });
    if (delegate.roles.some((r) => r.role === Role.EXTERNAL_AUDITOR)) throw new BadRequestException('Không giao quyền thay cho tài khoản kiểm toán độc lập');
    if (positionAdminOnly(pos) && !isAdmin(u)) throw new ForbiddenException({ code: 'ACTING_ADMIN_REQUIRED', message: 'Chức danh có vai trò quản lý hoặc quyền giao quyền thay: chỉ quản trị hệ thống giao' });
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`acting:${delegate.id}`}))`;
      const overlap = await tx.actingDelegation.findFirst({ where: { delegateUserId: delegate.id, positionId: pos.id, propertyId: pid, revokedAt: null, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
      if (overlap) throw new ConflictException({ code: 'ACTING_OVERLAP', message: 'Tài khoản đã có quyền thay chức danh này trong khoảng thời gian trùng' });
      const r = await tx.actingDelegation.create({
        data: { propertyId: pid, positionId: pos.id, keyRole: dto.keyRole ?? null, delegateUserId: delegate.id, forUsername: dto.forUsername?.trim() || null, startsAt, endsAt, reason: dto.reason.trim(), createdBy: u.username },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: pid ?? undefined, action: 'hr.acting_grant', entity: 'acting_delegation', entityId: r.id, after: { position: pos.code, roles: pos.roles, perms: pos.perms, delegate: delegate.username, forUsername: r.forUsername, keyRole: r.keyRole, startsAt, endsAt, reason: r.reason }, sensitive: true });
      return r;
    });
  }

  async revoke(u: AuthUser, id: string, dto: RevokeDto) {
    const r = await this.prisma.actingDelegation.findUnique({ where: { id }, include: { position: { select: { code: true } }, delegate: { select: { username: true } } } });
    if (!r) throw new NotFoundException('Không có quyền thay');
    this.assertGrant(u, r.propertyId);
    if (r.revokedAt) throw new ConflictException('Quyền thay đã thu hồi');
    if (r.endsAt <= new Date()) throw new ConflictException('Quyền thay đã hết hạn');
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.actingDelegation.update({ where: { id }, data: { revokedAt: new Date(), revokedBy: u.username, revokeReason: dto.reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: r.propertyId ?? undefined, action: 'hr.acting_revoke', entity: 'acting_delegation', entityId: id, before: { position: r.position.code, delegate: r.delegate.username, endsAt: r.endsAt }, after: { reason: dto.reason.trim() }, sensitive: true });
      return x;
    });
  }

  /** Quyền thay hết hạn: đánh dấu và ghi nhật ký (quyền đã tự mất hiệu lực ở AuthGuard theo thời gian) */
  async scan(now = new Date()) {
    const due = await this.prisma.actingDelegation.findMany({ where: { revokedAt: null, expiredAt: null, endsAt: { lte: now } }, include: { position: { select: { code: true } }, delegate: { select: { username: true } } }, take: 500 });
    for (const d of due) {
      await this.prisma.$transaction(async (tx) => {
        const n = await tx.actingDelegation.updateMany({ where: { id: d.id, expiredAt: null, revokedAt: null }, data: { expiredAt: now } });
        if (n.count) await this.audit.log(tx, { actor: 'system', propertyId: d.propertyId ?? undefined, action: 'hr.acting_expire', entity: 'acting_delegation', entityId: d.id, after: { position: d.position.code, delegate: d.delegate.username, endsAt: d.endsAt }, sensitive: true });
      });
    }
    return { expired: due.length };
  }
}

/** Chức danh có vai trò quản lý hoặc có quyền giao quyền thay: chỉ quản trị hệ thống được giao tạm (không leo thang dây chuyền) */
export const positionAdminOnly = (p: { roles: Role[]; perms: string[] }) => p.roles.includes(Role.MANAGER) || p.perms.some((c) => permImplies(c, 'HR.ACTING') || permImplies(c, 'SYS.USER'));

@Controller()
export class KeyRoleController {
  constructor(private readonly svc: KeyRoleService, private readonly acting: ActingService) {}

  @Allow(KEYROLE_ROLES, 'any') @Perm('HR.KEYROLE') @Get('hr/key-roles')
  matrix(@CurrentUser() u: AuthUser, @Query() q: KeyRoleQuery) {
    return this.svc.matrix(u, q);
  }
  @Allow(KEYROLE_ROLES, 'any') @Perm('HR.KEYROLE') @Get('hr/key-roles/candidates')
  candidates(@CurrentUser() u: AuthUser) {
    return this.svc.candidates(u);
  }
  @Allow(KEYROLE_ROLES, 'any') @Perm('HR.KEYROLE') @Post('hr/key-roles')
  assign(@CurrentUser() u: AuthUser, @Body() dto: KeyRoleAssignDto) {
    return this.svc.assign(u, dto);
  }
  @Allow(KEYROLE_ROLES, 'any') @Perm('HR.KEYROLE') @Post('hr/key-roles/:id/revoke') @HttpCode(200)
  revoke(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RevokeDto) {
    return this.svc.revoke(u, id, dto);
  }

  @Allow([Role.MANAGER, Role.HR], 'any') @Perm('HR.ACTING|HR.KEYROLE') @Get('hr/acting')
  actingList(@CurrentUser() u: AuthUser, @Query() q: ActingQuery) {
    return this.acting.list(u, q);
  }
  @Allow([Role.MANAGER], 'any') @Perm('HR.ACTING') @Get('hr/acting/options')
  actingOptions(@CurrentUser() u: AuthUser) {
    return this.acting.options(u);
  }
  @Allow([Role.MANAGER], 'any') @Perm('HR.ACTING') @Sensitive() @Post('hr/acting')
  grant(@CurrentUser() u: AuthUser, @Body() dto: ActingDto) {
    return this.acting.grant(u, dto);
  }
  @Allow([Role.MANAGER], 'any') @Perm('HR.ACTING') @Sensitive() @Post('hr/acting/:id/revoke') @HttpCode(200)
  actingRevoke(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RevokeDto) {
    return this.acting.revoke(u, id, dto);
  }
}
