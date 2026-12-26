import { MODULES, PERMISSIONS, roleDefaultPerms, type RoleCode } from './permissions';

/**
 * Quyền đặc quyền (quyết định chủ dự án 26/12/2026, QĐ-01 phương án B; bảng 113 mã duyệt cùng ngày). Người quản lý tài khoản
 * tại một cơ sở (giữ SYS.USER nhưng không phải quản trị toàn hệ thống) không được cấp các quyền này và không được đặt lại
 * mật khẩu, khoá, đổi quyền của tài khoản đang giữ chúng.
 *
 * Kiểm theo mã quyền và vai trò mà chức danh THẬT SỰ mang, không theo tên chức danh. AR.ALLOTMENT ra đời sau bảng đã duyệt,
 * xếp vào Kế toán, tài chính vì chỉ kế toán và quản lý có quyền này.
 */
export type PrivilegeGroup = 'SYSTEM' | 'CHAIN' | 'FINANCE' | 'HR' | 'AUDIT' | 'SITE_MANAGER';

export const PRIVILEGE_GROUP_LABELS: Record<PrivilegeGroup, string> = {
  SYSTEM: 'Quản trị hệ thống',
  CHAIN: 'Quản lý toàn chuỗi',
  FINANCE: 'Kế toán, tài chính',
  HR: 'Nhân sự, tiền lương',
  AUDIT: 'Kiểm toán, kiểm soát nội bộ',
  SITE_MANAGER: 'Quản lý cơ sở',
};

export const PRIVILEGED_PERMS: Record<'SYSTEM' | 'FINANCE' | 'HR' | 'AUDIT', readonly string[]> = {
  SYSTEM: [
    'SYS.AUTOMATION', 'SYS.SHADOW', 'AR.CREDIT.OVERRIDE', 'PC.SOLE_SOURCE.APPROVE', 'SYS.USER', 'SYS.CONFIG', 'SYS.CONFIG.COMPANY', 'SYS.CONFIG.ROOM',
    'SYS.CONFIG.SALES', 'SYS.CONFIG.FX', 'SYS.CONFIG.MSG', 'SYS.LOCKDOWN', 'SYS.SESSION', 'SYS.PRIVACY.REQUEST', 'SYS.COMPLIANCE', 'SYS.AI.APPROVE',
    'SYS.PRIVACY', 'SYS.INTEGRATION', 'SYS.FINOPS', 'SYS.MAINTENANCE', 'PROP.READINESS', 'AI.SETTINGS',
  ],
  FINANCE: [
    'BI.LOSS.REPORT', 'TAX.LOCAL_PURCHASE', 'FA.CAPEX', 'FA.CAPEX.CERTIFY', 'GL.JV', 'GL.REVERSE', 'GL.OWNER', 'GL.BANK.RECON', 'FIN.FEASIBILITY',
    'GL.BRANDFEE', 'FIN.CASHFLOW', 'GL.LEASE', 'GL.INTERCOMPANY', 'GL.COA', 'GL.PERIOD', 'GL.PERIOD.REOPEN', 'AR.PAYMENT', 'AR.DUNNING', 'GL.EXPORT',
    'AP.VENDOR', 'AP.INVOICE', 'AP.PAYMENT', 'AP.MATCH.APPROVE', 'TAX.VAT', 'TAX.AUDIT', 'TAX.RULES', 'TAX.FCT', 'IV.PRODUCTION.PEAK', 'IV.LAUNDRY.CLAIM',
    'IV.RECALL', 'PC.FREIGHT', 'PC.FREIGHT.CLAIM', 'IV.PACKAGING.SETTLE', 'PC.APPROVE', 'PC.ORDER', 'PC.QUOTE', 'PC.SOLE_SOURCE', 'FIN.BUDGET',
    'FIN.BUDGET.OVERRIDE', 'FA.ASSET', 'FA.DEPRECIATION', 'FA.TRANSFER', 'BI.BRIEFING', 'BI.EXPLORE', 'TAX.CALENDAR', 'FIN.LOYALTY', 'LOY.VELOCITY',
    'PC.PRICE.CEILING', 'PC.PRICE.OVERRIDE', 'GL.YEAR.CLOSE', 'AR.FX', 'PC.SPEC', 'PC.SPEC.WAIVE', 'FIN.VOUCHER', 'FIN.WORKING_CAPITAL', 'GOV.RISK',
    'GOV.RISK.EDIT', 'FIN.PROFIT_SHARE', 'FIN.PROFIT_SHARE.EDIT', 'TAX.PROVISION', 'FA.CAPEX.RETENTION', 'AI.COPILOT', 'AR.ALLOTMENT',
  ],
  HR: [
    'HR.EMPLOYEE', 'HR.EMPLOYEE.PII', 'HR.CONTRACT', 'HR.ROSTER', 'HR.ATTENDANCE', 'HR.LEAVE.APPROVE', 'HR.TIMESHEET', 'HR.TIMESHEET.UNLOCK',
    'HR.SOP.CERTIFY', 'HR.KEYROLE', 'HR.ACTING', 'HR.LABOR.FORECAST', 'HR.HEADCOUNT', 'HR.KPI', 'HR.SC', 'HR.SC.APPROVE', 'PAY.COMPUTE', 'PAY.APPROVE',
    'PAY.SETTINGS', 'HR.TIP', 'HR.PREOPENING', 'HSE.CERT', 'HSE.SAFETY', 'HSE.INCIDENT',
  ],
  AUDIT: [
    'SEC.INTEGRITY', 'SEC.LOCK.IMPORT', 'SYS.AUDIT.EXCEPTION', 'SYS.SECURITY', 'SEC.LIABILITY.READ',
  ],
};

/** Quyền của phân hệ Kế toán kho, Nhân sự, Hệ thống đã xem và xếp là việc thường ngày. Mã mới của ba phân hệ này phải vào một trong hai danh sách. */
export const ORDINARY_BACK_OFFICE_PERMS: readonly string[] = [
  'IV.LOCAL_PURCHASE', 'IV.WATER.QC', 'AR.ACCOUNT', 'AR.TRANSFER', 'IV.ITEM', 'IV.DOC', 'IV.PRODUCTION', 'IV.LAUNDRY', 'IV.REORDER', 'IV.CONTAINER',
  'IV.WATER.TRACE', 'IV.PACKAGING', 'PC.REQUEST', 'PC.RECEIVE', 'SYS.ANNOUNCE', 'SYS.SPEAKER', 'IV.REBALANCE',
];

const ROLE_GROUP: Partial<Record<RoleCode, PrivilegeGroup>> = { ADMIN: 'SYSTEM', MANAGER: 'SITE_MANAGER', ACCOUNTANT: 'FINANCE', HR: 'HR', EXTERNAL_AUDITOR: 'AUDIT' };
const PERM_GROUP = new Map(Object.entries(PRIVILEGED_PERMS).flatMap(([g, codes]) => codes.map((c) => [c, g as PrivilegeGroup] as const)));
const ORDER: PrivilegeGroup[] = ['SYSTEM', 'CHAIN', 'SITE_MANAGER', 'FINANCE', 'HR', 'AUDIT'];

export const isPrivilegedPerm = (code: string) => PERM_GROUP.has(code);

/** Các nhóm đặc quyền mà một bộ vai trò + quyền chi tiết rơi vào; rỗng = nhân viên thông thường */
export function privilegeGroups(roles: readonly string[], perms: readonly string[]): PrivilegeGroup[] {
  const s = new Set<PrivilegeGroup>();
  for (const r of roles) { const g = ROLE_GROUP[r as RoleCode]; if (g) s.add(g); }
  for (const c of perms) { const g = PERM_GROUP.get(c); if (g) s.add(g); }
  return ORDER.filter((g) => s.has(g));
}

/** Vai trò gán trực tiếp mang theo bộ quyền mặc định của nó */
export const rolePrivilegeGroups = (role: string) => privilegeGroups([role], roleDefaultPerms(role as RoleCode));

/** Quyền thuộc ba phân hệ nhạy cảm chưa được xếp loại (dùng cho kiểm thử: phải luôn rỗng) */
export function unclassifiedBackOfficePerms(): string[] {
  const mods = MODULES.filter((m) => m.key === 'BO' || m.key === 'HR' || m.key === 'SYS').map((m) => m.key);
  return PERMISSIONS.filter((p) => mods.includes(p.module) && !PERM_GROUP.has(p.code) && !ORDINARY_BACK_OFFICE_PERMS.includes(p.code)).map((p) => p.code);
}
