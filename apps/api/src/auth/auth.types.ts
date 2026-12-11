import { Role } from '@lc/db';
import { PERMISSIONS, permImplies } from '@lc/shared';

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  roles: { role: Role; propertyId: string | null }[];
  /** Quyền chi tiết theo cơ sở: từ vai trò gán trực tiếp (bộ mặc định) và từ chức danh. Thiếu = suy từ vai trò. */
  perms?: { propertyId: string | null; codes: string[] }[];
}

/** Vai trò có hiệu lực tại một cơ sở: vai trò gán riêng cho cơ sở đó cộng vai trò toàn chuỗi. */
export function rolesAt(u: AuthUser, propertyId: string | null): Set<Role> {
  return new Set(u.roles.filter((r) => r.propertyId === null || (propertyId !== null && r.propertyId === propertyId)).map((r) => r.role));
}

export function can(u: AuthUser, roles: Role[], propertyId: string | null): boolean {
  const have = propertyId === null ? new Set(u.roles.map((r) => r.role)) : rolesAt(u, propertyId);
  if (have.has(Role.ADMIN)) return true;
  return roles.some((r) => have.has(r));
}

/** Có quyền chi tiết tại cơ sở (propertyId null = ở bất kỳ cơ sở nào). Quản trị luôn có. */
export function hasPerm(u: AuthUser, code: string, propertyId: string | null): boolean {
  const roles = propertyId === null ? new Set(u.roles.map((r) => r.role)) : rolesAt(u, propertyId);
  if (roles.has(Role.ADMIN)) return true;
  const entries = u.perms ?? u.roles.map((r) => ({ propertyId: r.propertyId, codes: PERMISSIONS.filter((p) => p.roles.includes(r.role as never)).map((p) => p.code) }));
  return entries.some((e) => (propertyId === null || e.propertyId === null || e.propertyId === propertyId) && e.codes.some((c) => permImplies(c, code)));
}

export const permLabel = (code: string) => PERMISSIONS.find((p) => p.code === code)?.label ?? code;
