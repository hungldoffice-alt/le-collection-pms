import { Role } from '@lc/db';

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  roles: { role: Role; propertyId: string | null }[];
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
