import type { Me } from './api';

/** SYS.CONFIG là quyền gộp mọi nhóm SYS.CONFIG.* (giống packages/shared permImplies; web không phụ thuộc gói shared) */
export const permImplies = (held: string, wanted: string) => held === wanted || (held === 'SYS.CONFIG' && wanted.startsWith('SYS.CONFIG.'));

/** Có quyền chi tiết tại cơ sở (pid bỏ trống = ở bất kỳ cơ sở nào). Quản trị luôn có. Chỉ để ẩn hiện giao diện, máy chủ vẫn kiểm lại. */
export function hasPermAt(me: Pick<Me, 'roles' | 'perms'>, code: string, pid?: string | null): boolean {
  if (me.roles.some((r) => r.role === 'ADMIN' && (r.propertyId === null || !pid || r.propertyId === pid))) return true;
  return !!me.perms?.some((p) => (!pid || p.propertyId === null || p.propertyId === pid) && p.codes.some((c) => permImplies(c, code)));
}
