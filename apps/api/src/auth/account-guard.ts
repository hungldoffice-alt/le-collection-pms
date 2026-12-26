import { ForbiddenException } from '@nestjs/common';
import { type Prisma, Role } from '@lc/db';
import { PRIVILEGE_GROUP_LABELS, privilegeGroups, ROLE_LABELS, roleDefaultPerms, type RoleCode } from '@lc/shared';
import { type AuthUser, hasPerm } from './auth.types';

/**
 * Chốt chặn leo thang quyền khi quản lý tài khoản (quyết định chủ dự án 26/12/2026, QĐ-01 phương án B).
 *
 * Quản trị toàn hệ thống (vai trò Quản trị, phạm vi toàn chuỗi) làm được mọi việc. Người khác giữ SYS.USER chỉ tạo và quản lý
 * nhân viên thông thường ở cơ sở mình quản lý: không cấp quyền đặc quyền hay phạm vi toàn chuỗi, không đụng tài khoản đang giữ
 * chúng. Xét cả vai trò gán trực tiếp, chức danh và quyền thay còn hạn. Chỉ chặn thao tác mới, không gỡ quyền đang có.
 */
export const isChainAdmin = (u: AuthUser) => u.roles.some((r) => r.role === Role.ADMIN && r.propertyId === null);

const ASK = 'nhờ quản trị toàn hệ thống';

/** Một quyền được gán: vai trò trực tiếp hoặc chức danh, tại một cơ sở (null = toàn chuỗi) */
export interface Assignment {
  propertyId: string | null;
  name: string;
  roles: readonly string[];
  perms: readonly string[];
}

export const roleAssignment = (r: { role: Role; propertyId?: string | null }): Assignment => ({
  propertyId: r.propertyId ?? null,
  name: `vai trò ${ROLE_LABELS[r.role as RoleCode]}`,
  roles: [r.role],
  perms: roleDefaultPerms(r.role as RoleCode),
});
export const positionAssignment = (p: { name: string; roles: Role[]; perms: string[] }, propertyId?: string | null): Assignment => ({
  propertyId: propertyId ?? null,
  name: `chức danh ${p.name}`,
  roles: p.roles,
  perms: p.perms,
});

const position = { select: { name: true, roles: true, perms: true } } as const;
/** Mọi quyền một tài khoản đang giữ, kể cả chức danh đã ngừng dùng và quyền thay đã hẹn ngày */
export const heldInclude = (now = new Date()) =>
  ({
    roles: true,
    positions: { include: { position } },
    actingDelegations: { where: { revokedAt: null, endsAt: { gt: now } }, include: { position } },
  }) satisfies Prisma.UserInclude;
export type Held = Prisma.UserGetPayload<{ include: ReturnType<typeof heldInclude> }>;

const heldAssignments = (t: Held): Assignment[] => [...t.roles.map(roleAssignment), ...t.positions.map((p) => positionAssignment(p.position, p.propertyId)), ...t.actingDelegations.map((d) => positionAssignment(d.position, d.propertyId))];

export const managesAt = (actor: AuthUser, propertyId: string | null) => isChainAdmin(actor) || (propertyId !== null && hasPerm(actor, 'SYS.USER', propertyId));

function problem(actor: AuthUser, a: Assignment): 'CHAIN' | 'SITE' | string | null {
  // nêu nhóm theo vai trò trước (Kế toán trưởng là "Kế toán, tài chính" dù có kèm một quyền hệ thống), không có mới nêu theo quyền chi tiết
  const byRole = privilegeGroups(a.roles, []);
  const g = byRole.length ? byRole : privilegeGroups([], a.perms);
  if (g.length) return g.map((x) => PRIVILEGE_GROUP_LABELS[x]).join(' và ');
  if (a.propertyId === null) return 'CHAIN';
  return managesAt(actor, a.propertyId) ? null : 'SITE';
}

/** Không cấp được thì ném lỗi 403 nói rõ vì sao */
export function assertCanGrant(actor: AuthUser, list: Assignment[]) {
  if (isChainAdmin(actor)) return;
  for (const a of list) {
    const p = problem(actor, a);
    if (!p) continue;
    if (p === 'CHAIN') throw new ForbiddenException(`Bạn không cấp được ${a.name} với phạm vi toàn chuỗi: chọn một cơ sở bạn quản lý, hoặc ${ASK}`);
    if (p === 'SITE') throw new ForbiddenException(`Bạn không quản lý tài khoản ở cơ sở được chọn cho ${a.name}: ${ASK}`);
    throw new ForbiddenException(`Bạn không cấp được ${a.name} vì thuộc nhóm ${p}: ${ASK}`);
  }
}

/** Vì sao người này không sửa được tài khoản kia; null = sửa được */
export function whyNotManage(actor: AuthUser, target: Held, employeePropertyId?: string | null): string | null {
  if (isChainAdmin(actor)) return null;
  const ps = heldAssignments(target).map((a) => problem(actor, a));
  const group = ps.find((p) => p && p !== 'CHAIN' && p !== 'SITE');
  if (group) return `Tài khoản này có quyền thuộc nhóm ${group}: ${ASK}`;
  if (ps.includes('CHAIN')) return `Tài khoản này có phạm vi toàn chuỗi: ${ASK}`;
  // tài khoản chưa có quyền nào thì xét theo cơ sở của hồ sơ nhân viên đã gắn
  if (ps.includes('SITE') || (employeePropertyId && !managesAt(actor, employeePropertyId))) return `Tài khoản này thuộc cơ sở bạn không quản lý: ${ASK}`;
  return null;
}

/** Tài khoản có quyền quản trị hệ thống từ bất kỳ nguồn nào (vai trò trực tiếp hoặc chức danh) */
export const holdsAdmin = (t: Held) => heldAssignments(t).some((a) => a.roles.includes(Role.ADMIN));
