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
];
const SET = new Set(PAGES);

/** Tên tham số cơ sở của trang, hoặc null nếu trang không theo cơ sở */
export function propertyParam(pathname: string): string | null {
  const p = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  if (!SET.has(p) && !/^\/ws\/[a-z]+$/.test(p)) return null;
  return p === '/reports' ? 'propertyId' : 'property';
}
