import { describe, expect, it } from 'vitest';
import { expandPerms, LEAN_POSITION_TEMPLATES, PERM_CODES, POSITION_TEMPLATES } from './permissions';
import { isPrivilegedPerm, privilegeGroups, PRIVILEGED_PERMS, rolePrivilegeGroups, unclassifiedBackOfficePerms } from './privileged';

describe('nhóm đặc quyền (QĐ-01)', () => {
  it('mọi mã đều có trong danh mục, không mã nào nằm ở hai nhóm', () => {
    const all = Object.values(PRIVILEGED_PERMS).flat();
    expect(all.filter((c) => !PERM_CODES.has(c))).toEqual([]);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(114); // 113 mã đã duyệt + AR.ALLOTMENT
  });

  it('quyền mới của phân hệ Kế toán kho, Nhân sự, Hệ thống phải được xếp loại', () => {
    expect(unclassifiedBackOfficePerms()).toEqual([]);
  });

  it('đúng các chức danh mẫu là nhân viên thông thường; số còn lại là đặc quyền', () => {
    const ordinary = [...POSITION_TEMPLATES, ...LEAN_POSITION_TEMPLATES].filter((t) => !privilegeGroups(t.roles, expandPerms(t.perms)).length).map((t) => t.code);
    expect(ordinary.sort()).toEqual(
      ['BOD-VIEW', 'SALES-EXEC', 'SALES-ONLINE', 'RSVN', 'FO-SUP', 'GSA', 'NIGHT-AUDIT', 'CONCIERGE', 'HK-SUP', 'RA', 'ENG', 'FB-SUP', 'FB-CASHIER', 'WAITER', 'CHEF', 'SPA-RECEP', 'THERAPIST', 'STORE', 'KD-DP', 'LT-DN', 'BP-KT', 'NH-DN', 'SPA-DN'].sort(),
    );
  });

  it('nhìn theo quyền, không chỉ theo vai trò', () => {
    expect(privilegeGroups(['FRONT_OFFICE'], ['FO.RES.NEW'])).toEqual([]);
    expect(privilegeGroups(['FRONT_OFFICE'], ['PAY.APPROVE'])).toEqual(['HR']);
    expect(privilegeGroups(['VIEWER'], ['SYS.USER', 'GL.JV'])).toEqual(['SYSTEM', 'FINANCE']);
    expect(rolePrivilegeGroups('FRONT_OFFICE')).toEqual([]);
    expect(rolePrivilegeGroups('ACCOUNTANT')).toContain('FINANCE');
    expect(isPrivilegedPerm('FO.RES.NOSHOW')).toBe(false);
  });
});
