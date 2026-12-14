import { Role } from '@lc/db';
import { PERMISSIONS, permImplies } from '@lc/shared';

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  roles: { role: Role; propertyId: string | null }[];
  /** Quyền chi tiết theo cơ sở: từ vai trò gán trực tiếp (bộ mặc định) và từ chức danh. Thiếu = suy từ vai trò. */
  perms?: { propertyId: string | null; codes: string[] }[];
  /** Phase 159: quyền thay đang hiệu lực (chức danh tạm thời, hết hạn tự mất) */
  acting?: { id: string; positionCode: string; positionName: string; propertyId: string | null; endsAt: string }[];
  /** Phase 64: đã bật 2 lớp / phiên này đã nhập mã */
  mfa?: { enabled: boolean; verified: boolean };
  /** Phase 64: được miễn giới hạn mạng nội bộ */
  ipExempt?: boolean;
  /** Phase 68: gọi bằng khoá API đối tác (máy gọi máy), không phải phiên người dùng */
  apiKeyId?: string;
  /** Phase 70: phiên đăng nhập (thiết bị) của token này */
  sessionId?: string;
}

/** Vai trò có hiệu lực tại một cơ sở: vai trò gán riêng cho cơ sở đó cộng vai trò toàn chuỗi. */
export function rolesAt(u: AuthUser, propertyId: string | null): Set<Role> {
  return new Set(u.roles.filter((r) => r.propertyId === null || (propertyId !== null && r.propertyId === propertyId)).map((r) => r.role));
}

export function can(u: AuthUser, roles: Role[], propertyId: string | null): boolean {
  const have = propertyId === null ? new Set(u.roles.map((r) => r.role)) : rolesAt(u, propertyId);
  if (have.has(Role.ADMIN)) return true;
  // Kiểm toán độc lập đọc được những gì kế toán đọc được. AuthGuard đã chặn mọi thao tác ghi và mọi route ngoài danh sách
  // AUDITOR_READ_ROUTES, nên ở đây chỉ còn là quyền đọc.
  if (have.has(Role.EXTERNAL_AUDITOR) && roles.includes(Role.ACCOUNTANT)) return true;
  return roles.some((r) => have.has(r));
}

export const isAuditor = (u: AuthUser) => u.roles.some((r) => r.role === Role.EXTERNAL_AUDITOR);

/**
 * Phase 39: route kiểm toán độc lập được đọc (GET, sau tiền tố /api): sổ sách, báo cáo, folio, hoá đơn, Night Audit,
 * công nợ, nhật ký (chỉ dòng tài chính) và chuỗi băm. Không có hồ sơ khách, giấy tờ tuỳ thân, lương, khai báo lưu trú.
 */
export const AUDITOR_READ_ROUTES: RegExp[] = [
  /^\/api\/auth\/me(\/access|\/release)?$/,
  /^\/api\/properties$/,
  /^\/api\/print-header$/,
  /^\/api\/reports(\/|$)/,
  /^\/api\/accounting\//,
  /^\/api\/ar\/(accounts|invoices|receipts|statement|aging)/,
  /^\/api\/folios\/[0-9a-f-]{36}(\/einvoice-preview)?$/,
  /^\/api\/einvoices\/[0-9a-f-]{36}$/,
  /^\/api\/einvoice-series$/,
  /^\/api\/company$/,
  /^\/api\/properties\/[^/]+\/(einvoices(\.csv)?|night-audits|audit-exceptions)$/,
  /^\/api\/night-audits\/[0-9a-f-]{36}(\/misa\.csv)?$/,
  /^\/api\/audit-logs$/,
  /^\/api\/security\/audit-chain$/,
];

/** Có quyền chi tiết tại cơ sở (propertyId null = ở bất kỳ cơ sở nào). Quản trị luôn có. */
export function hasPerm(u: AuthUser, code: string, propertyId: string | null): boolean {
  const roles = propertyId === null ? new Set(u.roles.map((r) => r.role)) : rolesAt(u, propertyId);
  if (roles.has(Role.ADMIN)) return true;
  const entries = u.perms ?? u.roles.map((r) => ({ propertyId: r.propertyId, codes: PERMISSIONS.filter((p) => p.roles.includes(r.role as never)).map((p) => p.code) }));
  return entries.some((e) => (propertyId === null || e.propertyId === null || e.propertyId === propertyId) && e.codes.some((c) => permImplies(c, code)));
}

/** Có quyền chi tiết ở cấp toàn chuỗi (gán với cơ sở trống), không tính quyền riêng từng cơ sở. Quản trị toàn chuỗi luôn có. */
export function hasChainPerm(u: AuthUser, code: string): boolean {
  if (u.roles.some((r) => r.role === Role.ADMIN && r.propertyId === null)) return true;
  const entries = u.perms ?? u.roles.map((r) => ({ propertyId: r.propertyId, codes: PERMISSIONS.filter((p) => p.roles.includes(r.role as never)).map((p) => p.code) }));
  return entries.some((e) => e.propertyId === null && e.codes.some((c) => permImplies(c, code)));
}

export const permLabel = (code: string) => PERMISSIONS.find((p) => p.code === code)?.label ?? code;

/** Nhật ký kiểm toán độc lập được xem: nghiệp vụ tiền, giá, sổ sách, hoá đơn, kho, công nợ (không khách, nhân sự, lương) */
export const AUDITOR_LOG_ENTITIES = [
  'folio', 'folio_line', 'payment', 'payment_request', 'bank_transaction', 'night_audit', 'gl_entry', 'accounting_period', 'ledger_account', 'journal_template', 'allocation_rule',
  'einvoice', 'einvoice_series', 'vat_return', 'reservation', 'rate_plan', 'rate_promotion', 'sell_restriction', 'exchange_rate', 'gift_voucher', 'commission', 'sales_contract',
  'ar_receipt', 'ar_allocation', 'purchase_invoice', 'purchase_order', 'supplier', 'stock_doc', 'fnb_check', 'fnb_check_item', 'shift', 'cashier_shift', 'asset', 'property_lease',
  'utility_reading', 'sc_period', 'report',
];
