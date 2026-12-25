import { hasRooms } from '@lc/shared';

/**
 * Trang làm việc theo một cơ sở: cơ sở chọn ở thanh trên (cookie lc_property) được gắn vào URL khi mở trang chưa có tham số.
 * Mỗi trang vẫn tự kiểm tham số với danh sách cơ sở được phép, nên giá trị lạ sẽ rơi về cơ sở đầu tiên.
 */
export const PROPERTY_COOKIE = 'lc_property';
export const SIDEBAR_COOKIE = 'lc_sidebar';

const PAGES = [
  '/accounting', '/accounting/cards', '/ar', '/assets', '/balances', '/breakfast', '/dashboard', '/fnb', '/fnb/recipes', '/front-desk', '/force-majeure', '/business-interruption', '/no-show-risk', '/qa', '/hr/headcount', '/hr/kpi', '/audit-exceptions', '/gift-vouchers', '/guest-services', '/hk', '/hk/assign', '/hk/minibar', '/hk/linen', '/hk/linen/par', '/laundry', '/sales/econtracts', '/production', '/production/trace', '/capex', '/haccp', '/shift-log', '/announcements', '/announcements/speakers', '/inventory/reorder', '/inventory/rebalance', '/maintenance/environment', '/maintenance/locks', '/inventory/local-purchases', '/inventory/price-guard', '/liability', '/sales/affiliates', '/integrity', '/automation', '/esg', '/media', '/inspections', '/hr/checkpoint', '/property-costs', '/owners', '/reviews', '/reviews/hub', '/package-entitlements', '/transfers', '/spa/therapists', '/spa/rotation', '/spa/statement', '/breakfast/forecast', '/fnb/food-cost', '/hotel-status', '/hr', '/inventory', '/invoices',
  '/kitchen',
  '/messages', '/mice', '/mice/tasks', '/night-audit', '/overbook', '/upsell', '/payroll', '/rates', '/reports', '/requests', '/reservations', '/reservations/new', '/residence', '/revenue', '/revenue/yield', '/revenue/parity', '/revenue/channels', '/revenue/channel-mix', '/revenue/segment-margin', '/sales', '/sc', '/spa',
  '/tape-chart', '/guest-inbox', '/prearrival', '/winback', '/hse', '/freight',
  '/accounting/deposit-ledger', '/admin/config', '/transfers/fleet',
  // Trước đây các trang này tự chọn cơ sở bằng ?p=; nay cùng tham số property và theo thanh trên (rà giao diện 26/12, C1)
  '/accounting/journal-export', '/hr/labor-forecast', '/maintenance', '/maintenance/spares', '/marketing', '/production/energy', '/revenue/compset',
];
const SET = new Set(PAGES);

/** Tên tham số cơ sở của trang, hoặc null nếu trang không theo cơ sở */
export function propertyParam(pathname: string): string | null {
  const p = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  if (!SET.has(p) && !/^\/ws\/[a-z]+$/.test(p)) return null;
  return p === '/reports' ? 'propertyId' : 'property';
}

/** Trang chỉ có nghĩa với cơ sở có phòng lưu trú: chọn cơ sở không có phòng (spa, nhà hàng) thì hỏi lại, không lặng lẽ mở cơ sở khác. */
const ROOM_PAGES = new Set([
  '/tape-chart', '/front-desk', '/hotel-status', '/reservations', '/reservations/new', '/residence', '/dashboard', '/balances', '/prearrival', '/guest-inbox', '/messages', '/guest-services', '/no-show-risk', '/overbook', '/upsell', '/winback',
  '/hk', '/hk/assign', '/hk/minibar', '/hk/linen', '/hk/linen/par', '/breakfast', '/breakfast/forecast', '/mice', '/mice/tasks', '/sales', '/rates', '/revenue', '/revenue/yield', '/revenue/channels', '/revenue/segment-margin',
  '/ws/fo', '/ws/cashier', '/ws/hk', '/ws/sm',
]);
const SPA_PAGES = new Set(['/spa', '/spa/rotation', '/spa/statement']);

/** Cơ sở có mở được trang này không. Chưa biết loại cơ sở thì coi như được (trang tự kiểm). */
export function propertyFits(pathname: string, p: { kind?: string }): boolean {
  if (!p.kind) return true;
  if (ROOM_PAGES.has(pathname)) return hasRooms(p.kind);
  return SPA_PAGES.has(pathname) ? p.kind === 'SPA' : true;
}

/** Cơ sở thật sự hiện trên trang: cơ sở đang chọn không hợp mà chỉ có đúng một cơ sở hợp (lịch spa) thì trang hiện cơ sở đó. */
export function shownProperty<T extends { id: string; kind?: string }>(pathname: string, items: T[], current: T | null): T | null {
  if (!current || propertyFits(pathname, current)) return current;
  const fit = items.filter((p) => propertyFits(pathname, p));
  return fit.length === 1 ? fit[0] : current;
}
