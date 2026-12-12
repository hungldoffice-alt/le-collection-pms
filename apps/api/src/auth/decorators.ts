import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from './auth.types';

export const IS_PUBLIC = 'lc:public';
export const ALLOW = 'lc:allow';
export const SENSITIVE = 'lc:sensitive';
export const PERM = 'lc:perm';

/**
 * Cách xác định cơ sở của yêu cầu để kiểm quyền:
 * - "param:propertyId" / "body:propertyId": mã cơ sở nằm trực tiếp trong URL hoặc body
 * - "folio" / "reservation" / "folioLine" / "nightAudit" / "paymentRequest": tra cơ sở từ :id (hoặc :ref) trong URL
 * - "body:folioId": tra cơ sở của folio trong body
 * - "guest": cơ sở của lần đặt phòng gần nhất của khách
 * - "any": có vai trò này ở bất kỳ cơ sở nào
 */
export type Scope = 'param:propertyId' | 'body:propertyId' | 'folio' | 'reservation' | 'folioLine' | 'nightAudit' | 'einvoice' | 'paymentRequest' | 'room' | 'roomType' | 'outOfOrder' | 'linenManifest' | 'stayIncident' | 'spaAppointment' | 'spaService' | 'fnbOutlet' | 'fnbCheck' | 'fnbCheckItem' | 'fnbMenuItem' | 'employee' | 'scPeriod' | 'guest' | 'contract' | 'commission' | 'event' | 'eventSession' | 'eventItem' | 'eventTask' | 'upgradeOffer' | 'yieldRule' | 'rateLock' | 'payment' | 'functionSpace' | 'stayFeedback' | 'guestMessage' | 'staySurvey' | 'body:folioId' | 'any';

export const Public = () => SetMetadata(IS_PUBLIC, true);
export const Allow = (roles: Role[], scope: Scope) => SetMetadata(ALLOW, { roles, scope });
/**
 * Route đọc dữ liệu nhạy cảm (giấy tờ tuỳ thân, lương, xuất dữ liệu cá nhân): vai trò VIEWER không được dùng,
 * dù là GET. VIEWER mặc định đọc được mọi route GET có @Allow tại cơ sở của mình.
 */
export const Sensitive = () => SetMetadata(SENSITIVE, true);
/** Phase 64: thao tác thu chi chỉ làm trong mạng nội bộ của cơ sở (khi cơ sở khai allowed_ip_cidrs) với lễ tân / thu ngân */
export const ON_PREMISE = 'lc:on-premise';
export const OnPremise = () => SetMetadata(ON_PREMISE, true);
/**
 * Quyền chi tiết (xem PERMISSIONS trong @lc/shared) cho thao tác nhạy cảm: kiểm thêm sau @Allow, tại cùng cơ sở.
 * Tài khoản chỉ có vai trò thì có sẵn bộ quyền mặc định của vai trò; tài khoản theo chức danh chỉ có quyền chức danh được cấp.
 */
export const Perm = (code: string) => SetMetadata(PERM, code);

/** Người dùng đã đăng nhập; dùng username làm actor trong audit_logs. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | undefined => ctx.switchToHttp().getRequest().user);

/** Các nhóm vai trò dùng chung */
export const R = {
  FRONT: [Role.FRONT_OFFICE, Role.MANAGER],
  CASHIER: [Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER, Role.SPA, Role.FNB], // SPA, FNB: thu tiền folio vãng lai tại cơ sở của mình
  SALES: [Role.SALES, Role.MANAGER],
  FINANCE: [Role.ACCOUNTANT, Role.MANAGER],
  AUDIT: [Role.FRONT_OFFICE, Role.ACCOUNTANT, Role.MANAGER],
  VIEW_ROOMS: [Role.FRONT_OFFICE, Role.MANAGER, Role.HOUSEKEEPING, Role.ACCOUNTANT, Role.SALES],
  ADMIN: [] as Role[],
};
