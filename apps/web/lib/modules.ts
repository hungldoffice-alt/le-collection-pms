import { Globe, EyeOff, Wine, Sparkles, Ship, HardHat, Inbox, ClipboardSignature, Repeat2, Grid3x3, FileSignature, WashingMachine, Hourglass, Droplets, Shuffle, ChartPie, FileLock2, Link2, BadgeAlert, BookLock, CalendarClock, Shirt, Award, HeartPulse, Network, ListOrdered, CookingPot, Coffee, ShoppingBasket, Fingerprint, Workflow, ClipboardCheck, PhoneCall, Shrink, Fuel, PiggyBank, ArrowLeftRight, Percent, Radar, SearchCheck, Split, Zap, BarChart3, Wrench, Sunrise, Target, AlarmClock, FileOutput, Hammer, NotebookPen, ShieldPlus, Factory, Images, FireExtinguisher, Leaf, PackageSearch, Stamp, Megaphone, TimerReset, CloudLightning, UsersRound, FileWarning, Webhook, ArrowBigUpDash, Scale, Waves, CreditCard, Landmark, TrendingUp, GitCompare, ListChecks, Armchair, BadgePercent, Banknote, BedDouble, BellRing, BookOpenCheck, BookUser, BriefcaseBusiness, BrushCleaning, Building2, Calculator, CalendarCheck, CarFront, FileBadge, Gauge, CalendarCog, CalendarHeart, CalendarPlus, ChartGantt, ChartLine, ChefHat, ClipboardPlus, ConciergeBell, Contact, Croissant, FileChartColumn, FilePlus2, Flower2, Footprints, Gift, HandCoins, HandPlatter, Handshake, House, IdCard, KeyRound, LampDesk, LayoutDashboard, LayoutGrid, Luggage, MessagesSquare, MoonStar, PackagePlus, PartyPopper, ReceiptText, ScrollText, Settings, ShieldAlert, ShieldCheck, Star, Tags, UserCog, UserRound, Users, UtensilsCrossed, Wallet, Warehouse, type LucideIcon } from 'lucide-react';
import { permImplies } from './perm';
import { propertyFits } from './property-pages';
import type { Me } from './api';

type Role = 'ADMIN' | 'MANAGER' | 'FRONT_OFFICE' | 'ACCOUNTANT' | 'HOUSEKEEPING' | 'SPA' | 'FNB' | 'SALES' | 'STOREKEEPER' | 'HR' | 'VIEWER' | 'EXTERNAL_AUDITOR';
/** Nhóm con trong menu (sơ đồ duyệt 21/12): Hằng ngày, Báo cáo, Thiết lập; trang ít dùng vào "Công cụ mở rộng" thu gọn */
export type NavGroup = 'daily' | 'report' | 'setup' | 'more';
export const NAV_GROUP_LABEL: Record<NavGroup, string> = { daily: 'Hằng ngày', report: 'Báo cáo', setup: 'Thiết lập', more: 'Công cụ mở rộng' };
export const NAV_GROUP_ORDER: NavGroup[] = ['daily', 'report', 'setup', 'more'];
/** Tên trong menu tối đa 24 ký tự (script CI kiểm) */
export const NAV_LABEL_MAX = 24;
export interface NavItem {
  href: string;
  /** Tên duy nhất của trang: menu, tiêu đề trang (H1), tên thẻ trình duyệt cùng dùng tên này */
  label: string;
  /** Nhóm con trong phân hệ (chỉ mục menu bên trái; nút "+ Mới" không cần) */
  group?: NavGroup;
  icon: LucideIcon;
  /** Vai trò mở được trang (ở bất kỳ cơ sở nào); 'ALL' = mọi tài khoản. Chỉ để ẩn menu, API vẫn kiểm lại. */
  roles?: Role[] | 'ALL';
  /** Hoặc có quyền chi tiết này */
  perm?: string;
}
export interface NavModule {
  key: string;
  label: string;
  /** Tên ngắn trên thanh menu máy tính */
  short: string;
  icon: LucideIcon;
  /** Màu icon phân hệ theo design token (lưu trú, nhà hàng, spa) */
  tone: string;
  description: string;
  items: NavItem[];
}

const FO: Role = 'FRONT_OFFICE', MG: Role = 'MANAGER', AC: Role = 'ACCOUNTANT', HK: Role = 'HOUSEKEEPING', SPA: Role = 'SPA', FNB: Role = 'FNB', SA: Role = 'SALES', ST: Role = 'STOREKEEPER', HR: Role = 'HR', VW: Role = 'VIEWER';

/**
 * 8 nhóm nghiệp vụ theo "Sơ đồ cấu trúc Le Collection PMS (Bản chuẩn hoá)": Lễ tân, Buồng phòng, Nhà hàng spa, Kinh doanh,
 * Mua hàng kho (tách khỏi Kế toán: bất kiêm nhiệm), Kế toán tài chính, Nhân sự lương, Hệ thống.
 * Một trang có thể nằm ở hai phân hệ (vd Tình trạng phòng ở Lễ tân và Buồng phòng).
 */
export const NAV_MODULES: NavModule[] = [
  {
    key: 'FO',
    label: 'Lễ tân',
    short: 'Lễ tân',
    icon: ConciergeBell,
    tone: 'text-module-hotel',
    description: 'Đặt phòng, nhận trả phòng, thu ngân, khách hàng, kiểm toán đêm',
    items: [
      { href: '/ws/fo', label: 'Trang chủ', group: 'daily', icon: House, roles: [FO, MG, VW] },
      { href: '/front-desk', label: 'Quầy lễ tân', group: 'daily', icon: LampDesk, roles: [FO, MG, AC] },
      { href: '/tape-chart', label: 'Lịch phòng', group: 'daily', icon: ChartGantt, roles: [FO, MG, HK, AC, SA, VW] },
      { href: '/reservations', label: 'Đặt phòng', group: 'daily', icon: CalendarCheck, roles: [FO, MG, SA, AC, VW] },
      { href: '/hotel-status', label: 'Sơ đồ phòng', group: 'daily', icon: LayoutGrid, roles: [FO, MG, HK, VW] },
      { href: '/guests', label: 'Khách hàng', group: 'daily', icon: BookUser, roles: [FO, MG, SA] },
      { href: '/ws/cashier', label: 'Thu ngân', group: 'daily', icon: Banknote, roles: [FO, MG, AC] },
      { href: '/requests', label: 'Yêu cầu khách', group: 'daily', icon: BellRing, roles: [FO, MG, HK, FNB, SPA] },
      { href: '/guest-inbox', label: 'Hộp thư khách', group: 'daily', icon: Inbox, roles: [FO, MG, SA], perm: 'FO.INBOX' },
      { href: '/residence', label: 'Khai báo lưu trú', group: 'daily', icon: IdCard, roles: [FO, MG] },
      { href: '/night-audit', label: 'Kiểm toán đêm', group: 'daily', icon: MoonStar, roles: [FO, AC, MG] },
      { href: '/balances', label: 'Số dư gộp', group: 'report', icon: Wallet, roles: [FO, AC, MG] },
      { href: '/accounting/deposit-ledger', label: 'Sổ cọc, hoàn cọc', group: 'report', icon: PiggyBank, roles: [AC, MG] },
      { href: '/no-show-risk', label: 'Khách có thể không đến', group: 'report', icon: PhoneCall, roles: [FO, MG, SA], perm: 'FO.RES.RECONFIRM' },
      { href: '/integrity', label: 'Đối soát phòng thực tế', group: 'report', icon: Fingerprint, roles: [MG], perm: 'SEC.INTEGRITY' },
      { href: '/messages', label: 'Tin nhắn khách', group: 'more', icon: MessagesSquare, roles: [FO, MG, SA] },
      { href: '/prearrival', label: 'Nhận phòng trước', group: 'more', icon: ClipboardSignature, roles: [FO, MG], perm: 'FO.PREARRIVAL' },
      { href: '/transfers', label: 'Đưa đón', group: 'more', icon: CarFront, roles: [FO, MG, AC] },
      { href: '/guest-services', label: 'Dịch vụ, đồ thất lạc', group: 'more', icon: Luggage, roles: [FO, MG, HK] },
      { href: '/announcements', label: 'Phát thông báo ra loa', group: 'more', icon: Megaphone, roles: [FO, MG, HK, FNB], perm: 'SYS.ANNOUNCE' },
      { href: '/force-majeure', label: 'Sự cố, bất khả kháng', group: 'more', icon: CloudLightning, roles: [FO, MG, AC] },
    ],
  },
  {
    key: 'HK',
    label: 'Buồng phòng',
    short: 'Buồng',
    icon: BrushCleaning,
    tone: 'text-module-hotel',
    description: 'Trạng thái phòng, phân công dọn, phòng hỏng, đồ thất lạc',
    items: [
      { href: '/ws/hk', label: 'Trang chủ', group: 'daily', icon: House, roles: [HK, FO, MG] },
      { href: '/hk', label: 'Buồng phòng', group: 'daily', icon: BrushCleaning, roles: [HK, FO, MG] },
      { href: '/hk/minibar', label: 'Ghi minibar', group: 'daily', icon: Wine, roles: [HK, FO, MG] },
      { href: '/shift-log', label: 'Sổ giao ca', group: 'daily', icon: NotebookPen, roles: [FO, HK, MG, FNB, AC] },
      { href: '/hk/linen', label: 'Giao nhận đồ vải', group: 'daily', icon: Luggage, roles: [HK, MG] },
      { href: '/laundry', label: 'Phiếu giặt là', group: 'daily', icon: WashingMachine, roles: [HK, MG, FO, ST, AC] },
      { href: '/maintenance', label: 'Bảo trì thiết bị', group: 'daily', icon: Wrench, roles: [HK, MG], perm: 'HK.MAINT' },
      { href: '/hk/linen/par', label: 'Tồn, định mức đồ vải', group: 'report', icon: Shirt, roles: [HK, MG, AC, ST] },
      { href: '/qa', label: 'Chất lượng, khắc phục', group: 'report', icon: ClipboardCheck, roles: [MG, FO, HK, SPA, FNB], perm: 'QA.CAPA' },
      { href: '/liability', label: 'Hồ sơ sự cố khách', group: 'report', icon: FileLock2, roles: [FO, HK, SPA, FNB, MG], perm: 'SEC.LIABILITY.READ' },
      { href: '/maintenance/locks', label: 'Khoá cửa thông minh', group: 'setup', icon: KeyRound, roles: [HK, MG, FO] },
      { href: '/maintenance/spares', label: 'Phụ tùng, bảo hành', group: 'setup', icon: Wrench, roles: [HK, MG, ST], perm: 'HK.SPARES' },
      { href: '/inspections', label: 'Kiểm tra PCCC, thiết bị', group: 'more', icon: FireExtinguisher, roles: [HK, FO, MG] },
      { href: '/maintenance/environment', label: 'Nước thải, chất thải', group: 'more', icon: Droplets, roles: [HK, MG], perm: 'HK.ENV' },
    ],
  },
  {
    key: 'SM',
    label: 'Kinh doanh',
    short: 'Kinh doanh',
    icon: BriefcaseBusiness,
    tone: 'text-module-hk',
    description: 'Đại lý, hợp đồng, allotment, giá và gói, sự kiện MICE, báo cáo',
    items: [
      { href: '/ws/sm', label: 'Trang chủ', group: 'daily', icon: House, roles: [SA, MG, VW] },
      { href: '/sales', label: 'Đại lý, hợp đồng', group: 'daily', icon: Handshake, roles: [SA, MG, AC] },
      { href: '/mice', label: 'Sự kiện, MICE', group: 'daily', icon: PartyPopper, roles: [SA, MG, FO, AC, FNB, HK] },
      { href: '/mice/tasks', label: 'Việc sự kiện', group: 'daily', icon: ListChecks, roles: [SA, MG, FNB, HK] },
      { href: '/rates', label: 'Giá, gói, dịch vụ', group: 'daily', icon: Tags, roles: [SA, MG, FO, AC, HK] },
      { href: '/revenue', label: 'Lịch giá, giới hạn bán', group: 'daily', icon: CalendarCog, roles: [SA, MG, AC] },
      { href: '/reviews', label: 'Đánh giá khách', group: 'daily', icon: Star, roles: [FO, MG, SA, VW] },
      { href: '/dashboard', label: 'Báo cáo tổng quan', group: 'report', icon: ChartLine, roles: [MG, SA, AC, VW] },
      { href: '/executive', label: 'Bảng điều hành chuỗi', group: 'report', icon: Gauge, roles: [MG, AC] },
      { href: '/executive/briefing', label: 'Bản tin sáng', group: 'report', icon: Sunrise, roles: [MG, AC], perm: 'BI.BRIEFING' },
      { href: '/executive/explorer', label: 'Phân tích nhiều chiều', group: 'report', icon: Network, roles: [MG, AC], perm: 'BI.EXPLORE' },
      { href: '/revenue/channel-mix', label: 'Doanh thu theo kênh', group: 'report', icon: ChartPie, roles: [MG, SA], perm: 'RM.CHANNEL' },
      { href: '/revenue/segment-margin', label: 'Lãi góp theo phân khúc', group: 'report', icon: BadgePercent, roles: [MG, AC, SA], perm: 'RM.SEGMENT' },
      { href: '/marketing', label: 'Hiệu quả tiếp thị', group: 'report', icon: Megaphone, roles: [SA, MG, AC] },
      { href: '/revenue/yield', label: 'Giá theo công suất', group: 'setup', icon: TrendingUp, roles: [SA, MG] },
      { href: '/revenue/channels', label: 'Đóng kênh tự động', group: 'setup', icon: Shrink, roles: [MG, SA], perm: 'RM.CHANNEL' },
      { href: '/overbook', label: 'Bán vượt', group: 'setup', icon: CalendarPlus, roles: [FO, MG, SA] },
      { href: '/website', label: 'Website (nội dung)', group: 'setup', icon: Globe, roles: [MG, SA], perm: 'SM.WEBSITE' },
      { href: '/revenue/compset', label: 'Giá đối thủ', group: 'more', icon: BarChart3, roles: [MG], perm: 'RM.COMPSET' },
      { href: '/revenue/parity', label: 'So giá web với OTA', group: 'more', icon: Radar, roles: [MG, SA], perm: 'RM.PARITY' },
      { href: '/upsell', label: 'Mời nâng hạng phòng', group: 'more', icon: ArrowBigUpDash, roles: [FO, MG, SA] },
      { href: '/winback', label: 'Mời khách cũ quay lại', group: 'more', icon: Repeat2, roles: [MG, SA], perm: 'SM.WINBACK' },
      { href: '/package-entitlements', label: 'Gói liên cơ sở', group: 'more', icon: PackagePlus, roles: [FO, MG, SPA, FNB, AC] },
      { href: '/sales/affiliates', label: 'Cộng tác viên', group: 'more', icon: Link2, roles: [SA, MG, AC] },
      { href: '/sales/econtracts', label: 'Hợp đồng điện tử', group: 'more', icon: FileSignature, roles: [SA, MG, AC] },
      { href: '/marketing/meta-search', label: 'Quảng cáo meta-search', group: 'more', icon: SearchCheck, roles: [MG, SA], perm: 'SM.META' },
      { href: '/media', label: 'Kho ảnh thương hiệu', group: 'more', icon: Images, roles: [MG, SA] },
      { href: '/esg', label: 'Phát triển bền vững', group: 'more', icon: Leaf, roles: [MG, SA, HK] },
      { href: '/governance/risk', label: 'Sổ rủi ro', group: 'more', icon: Grid3x3, roles: [MG, AC], perm: 'GOV.RISK' },
    ],
  },
  {
    key: 'POS',
    label: 'Nhà hàng, spa',
    short: 'POS',
    icon: HandPlatter,
    tone: 'text-module-fnb',
    description: 'Gọi món, thanh toán, ca thu ngân, lịch spa',
    items: [
      { href: '/ws/pos', label: 'Trang chủ', group: 'daily', icon: House, roles: [FNB, SPA, MG] },
      { href: '/fnb', label: 'Nhà hàng, bar', group: 'daily', icon: UtensilsCrossed, roles: [FNB, MG, FO, AC] },
      { href: '/kitchen', label: 'Màn hình bếp, bar', group: 'daily', icon: ChefHat, roles: [FNB, MG] },
      { href: '/breakfast', label: 'Soát ăn sáng', group: 'daily', icon: Croissant, roles: [FNB, FO, MG] },
      { href: '/spa', label: 'Lịch spa', group: 'daily', icon: Flower2, roles: [SPA, MG, FO] },
      { href: '/spa/rotation', label: 'Xoay tua kỹ thuật viên', group: 'daily', icon: ListOrdered, roles: [SPA, MG, FO] },
      { href: '/breakfast/forecast', label: 'Dự báo ăn sáng', group: 'report', icon: Coffee, roles: [FNB, FO, MG] },
      { href: '/fnb/food-cost', label: 'Giá vốn món ăn', group: 'report', icon: CookingPot, roles: [MG, AC], perm: 'POS.FOODCOST' },
      { href: '/spa/statement', label: 'Bảng kê hoa hồng spa', group: 'report', icon: ReceiptText, roles: [MG, AC], perm: 'SPA.COMMISSION' },
      { href: '/haccp', label: 'Sổ kiểm thực 3 bước', group: 'report', icon: ShieldPlus, roles: [FNB, MG] },
      { href: '/fnb/recipes', label: 'Định mức món', group: 'setup', icon: ScrollText, roles: [FNB, MG] },
      { href: '/spa/therapists', label: 'Kỹ thuật viên spa', group: 'setup', icon: BadgePercent, roles: [MG] },
      { href: '/gift-vouchers', label: 'Phiếu quà tặng', group: 'more', icon: Gift, roles: [FNB, SPA, FO, MG, AC] },
      { href: '/loyalty', label: 'Điểm thưởng cả chuỗi', group: 'more', icon: Award, roles: [FNB, SPA, FO, MG, AC] },
    ],
  },
  {
    key: 'PC',
    label: 'Mua hàng, kho',
    short: 'Mua hàng',
    icon: Warehouse,
    tone: 'text-primary',
    description: 'Mua sắm, định mức tồn kho, hậu cần vận chuyển ra đảo (tách khỏi Kế toán theo nguyên tắc bất kiêm nhiệm)',
    items: [
      { href: '/inventory', label: 'Kho và mua hàng', group: 'daily', icon: Warehouse, roles: [ST, AC, MG, FNB, HK, SPA, FO, SA] },
      { href: '/inventory/local-purchases', label: 'Mua không hoá đơn', group: 'daily', icon: ShoppingBasket, roles: [ST, AC, MG], perm: 'IV.LOCAL_PURCHASE' },
      { href: '/freight', label: 'Hàng ra đảo', group: 'daily', icon: Ship, roles: [ST, AC, MG] },
      { href: '/production', label: 'Sản xuất: mẻ, vỏ bình', group: 'daily', icon: Factory, roles: [ST, HK, MG, AC] },
      { href: '/inventory?tab=budget', label: 'Ngân sách mua hàng', group: 'report', icon: PiggyBank, roles: [AC, MG] },
      { href: '/production/trace', label: 'Truy xuất lô nước', group: 'report', icon: PackageSearch, roles: [ST, HK, MG, AC] },
      { href: '/inventory/brand-specs', label: 'Quy chuẩn thương hiệu', group: 'setup', icon: BookOpenCheck, roles: [ST, AC, MG, HK, FNB, SPA] },
      { href: '/inventory/price-guard', label: 'Chặn giá mua bất thường', group: 'setup', icon: BadgeAlert, roles: [ST, AC, MG] },
      { href: '/inventory/reorder', label: 'Điểm đặt hàng động', group: 'setup', icon: PackageSearch, roles: [ST, AC, MG] },
      { href: '/inventory/rebalance', label: 'Điều chuyển trong cụm', group: 'more', icon: Shuffle, roles: [ST, AC, MG] },
      { href: '/transfers/fleet', label: 'Đội xe, nhiên liệu', group: 'more', icon: Fuel, roles: [FO, MG, AC] },
    ],
  },
  {
    key: 'BO',
    label: 'Kế toán, tài chính',
    short: 'Kế toán',
    icon: Calculator,
    tone: 'text-primary',
    description: 'Sổ sách USALI, bù trừ liên cơ sở, thuế, công nợ, dòng tiền, tài sản',
    items: [
      { href: '/ws/bo', label: 'Trang chủ', group: 'daily', icon: House, roles: [AC, MG] },
      { href: '/accounting', label: 'Sổ kế toán', group: 'daily', icon: BookOpenCheck, roles: [AC, MG, VW] },
      { href: '/invoices', label: 'Hoá đơn điện tử', group: 'daily', icon: ReceiptText, roles: [AC, MG, FO] },
      { href: '/ar', label: 'Công nợ phải thu', group: 'daily', icon: HandCoins, roles: [AC, MG, SA] },
      { href: '/accounting/bank-recon', label: 'Đối soát ngân hàng', group: 'daily', icon: Scale, roles: [AC, MG] },
      { href: '/accounting/cards', label: 'Đối soát thẻ, ví điện tử', group: 'daily', icon: CreditCard, roles: [AC, MG] },
      { href: '/accounting/match', label: 'Đối chiếu 3 chiều', group: 'daily', icon: GitCompare, roles: [AC, MG] },
      { href: '/reports', label: 'Trung tâm báo cáo', group: 'report', icon: FileChartColumn, roles: [AC, MG, VW, SA, FO] },
      { href: '/ar/dunning', label: 'Tuổi nợ, nhắc nợ', group: 'report', icon: AlarmClock, roles: [AC, MG, SA] },
      { href: '/accounting/cash-forecast', label: 'Dòng tiền 13 tuần', group: 'report', icon: Waves, roles: [AC, MG] },
      { href: '/accounting/working-capital', label: 'Vốn lưu động', group: 'report', icon: Hourglass, roles: [AC, MG], perm: 'FIN.WORKING_CAPITAL' },
      { href: '/accounting/statutory-calendar', label: 'Lịch nộp thuế, BHXH', group: 'report', icon: CalendarClock, roles: [AC, MG], perm: 'TAX.CALENDAR' },
      { href: '/accounting/tax-audit', label: 'Đối chiếu thuế năm', group: 'report', icon: Landmark, roles: [AC, MG] },
      { href: '/accounting/tax-rules', label: 'Quy tắc thuế bộ phận', group: 'setup', icon: Percent, roles: [AC, MG], perm: 'TAX.RULES' },
      { href: '/accounting/year-end', label: 'Khoá sổ năm', group: 'setup', icon: BookLock, roles: [AC, MG] },
      { href: '/accounting/journal-export', label: 'Xuất chứng từ MISA', group: 'setup', icon: FileOutput, roles: [AC, MG] },
      { href: '/accounting/tax-provision', label: 'Dự phòng thuế', group: 'more', icon: PiggyBank, roles: [AC, MG], perm: 'TAX.PROVISION' },
      { href: '/accounting/fct', label: 'Thuế nhà thầu', group: 'more', icon: Landmark, roles: [AC, MG] },
      { href: '/accounting/intercompany', label: 'Hoá đơn nội bộ', group: 'more', icon: ArrowLeftRight, roles: [AC, MG], perm: 'GL.INTERCOMPANY' },
      { href: '/assets', label: 'Tài sản', group: 'more', icon: Armchair, roles: [AC, MG] },
      { href: '/property-costs', label: 'Chi phí cơ sở', group: 'more', icon: Building2, roles: [AC, MG] },
      { href: '/production/energy', label: 'Điện theo khung giờ', group: 'more', icon: Zap, roles: [MG, AC] },
      { href: '/capex', label: 'Dự án cải tạo', group: 'more', icon: Hammer, roles: [AC, MG] },
      { href: '/opening', label: 'Khai trương cơ sở', group: 'more', icon: Sunrise, roles: [MG, AC, HR, SA] },
      { href: '/strategy/feasibility', label: 'Mô phỏng mở cơ sở', group: 'more', icon: Calculator, roles: [MG, AC] },
      { href: '/accounting/brand-fees', label: 'Phí thương hiệu, quản lý', group: 'more', icon: Stamp, roles: [AC, MG] },
      { href: '/accounting/profit-share', label: 'Chia lợi nhuận BCC', group: 'more', icon: Handshake, roles: [AC, MG], perm: 'FIN.PROFIT_SHARE' },
      { href: '/owners', label: 'Chủ sở hữu, quyết toán', group: 'more', icon: KeyRound, roles: [AC, MG] },
    ],
  },
  {
    key: 'HR',
    label: 'Nhân sự, lương',
    short: 'Nhân sự',
    icon: Users,
    tone: 'text-primary',
    description: 'Hồ sơ, ca, chấm công, nghỉ phép, quỹ SC, bảng lương',
    items: [
      { href: '/ws/hr', label: 'Trang chủ', group: 'daily', icon: House, roles: [HR, MG] },
      { href: '/hr', label: 'Nhân sự', group: 'daily', icon: Contact, roles: [HR, MG, AC, VW] },
      { href: '/payroll', label: 'Bảng lương', group: 'daily', icon: Wallet, roles: [HR, MG, AC] },
      { href: '/hr/checkpoint', label: 'Màn hình chấm công', group: 'daily', icon: TimerReset, roles: [HR, MG], perm: 'HR.ATTENDANCE' },
      { href: '/me', label: 'Trang của tôi', group: 'daily', icon: UserRound, roles: 'ALL' },
      { href: '/hr/headcount', label: 'Định biên nhân sự', group: 'report', icon: UsersRound, roles: [HR, MG] },
      { href: '/hr/kpi', label: 'KPI tháng', group: 'report', icon: Target, roles: [HR, MG], perm: 'HR.KPI' },
      { href: '/hr/labor-forecast', label: 'Dự báo nhân sự 14 ngày', group: 'report', icon: UsersRound, roles: [HR, MG], perm: 'HR.LABOR.FORECAST' },
      { href: '/sc', label: 'Phí phục vụ và tip', group: 'report', icon: BadgePercent, roles: [MG, AC, HR] },
      { href: '/hr/key-roles', label: 'Vị trí then chốt', group: 'setup', icon: UserCog, roles: [HR, MG], perm: 'HR.KEYROLE' },
      { href: '/hse', label: 'An toàn lao động', group: 'more', icon: HardHat, roles: [HR, MG, FO, AC, HK, SPA, FNB, SA, ST] },
    ],
  },
  {
    key: 'SYS',
    label: 'Hệ thống',
    short: 'Hệ thống',
    icon: Settings,
    tone: 'text-muted-foreground',
    description: 'Người dùng và bảo mật, doanh nghiệp, cấu hình lưu trú, giám sát và tuân thủ',
    items: [
      { href: '/admin', label: 'Quản trị hệ thống', group: 'daily', icon: LayoutDashboard, roles: [MG, AC], perm: 'SYS.USER' },
      { href: '/security', label: 'Cảnh báo bất thường', group: 'daily', icon: ShieldAlert, roles: [MG], perm: 'SYS.SECURITY' },
      { href: '/audit-exceptions', label: 'Ngoại lệ kiểm soát', group: 'daily', icon: FileWarning, roles: [MG, AC], perm: 'SYS.AUDIT.EXCEPTION' },
      { href: '/ai-approvals', label: 'Duyệt thao tác AI', group: 'daily', icon: ShieldCheck, roles: [MG], perm: 'SYS.AI.APPROVE' },
      { href: '/admin/audit', label: 'Nhật ký hệ thống', group: 'report', icon: ScrollText, roles: [MG] },
      { href: '/admin/integrations/health', label: 'Sức khoẻ kết nối', group: 'report', icon: HeartPulse, roles: [MG], perm: 'SYS.INTEGRATION' },
      { href: '/admin/finops', label: 'Chi phí hạ tầng', group: 'report', icon: PiggyBank, perm: 'SYS.FINOPS' },
      { href: '/admin/users', label: 'Tài khoản', group: 'setup', icon: UserCog, perm: 'SYS.USER' },
      { href: '/admin/positions', label: 'Chức danh, phân quyền', group: 'setup', icon: KeyRound, perm: 'SYS.USER' },
      { href: '/admin/company', label: 'Công ty, cơ sở, thuế', group: 'setup', icon: Building2, roles: [MG, AC] },
      { href: '/admin/config', label: 'Cấu hình phòng', group: 'setup', icon: BedDouble, roles: [MG] },
      { href: '/admin/integrations', label: 'Tích hợp đối tác', group: 'setup', icon: Webhook },
      { href: '/automation', label: 'Quy tắc tự động', group: 'setup', icon: Workflow, roles: [MG], perm: 'SYS.AUTOMATION' },
      { href: '/admin/ai', label: 'Trí tuệ nhân tạo (AI)', group: 'setup', icon: Sparkles, roles: [MG], perm: 'AI.SETTINGS' },
      { href: '/privacy', label: 'Dữ liệu cá nhân khách', group: 'more', icon: ShieldCheck, roles: [MG] },
      { href: '/admin/pii-policy', label: 'Che dữ liệu cá nhân', group: 'more', icon: EyeOff, roles: [MG], perm: 'SYS.USER' },
      { href: '/licenses', label: 'Giấy phép, bảo hiểm', group: 'more', icon: FileBadge, roles: [MG, AC], perm: 'SYS.COMPLIANCE' },
      { href: '/admin/maintenance', label: 'Lịch bảo trì hệ thống', group: 'more', icon: Wrench, perm: 'SYS.MAINTENANCE' },
      { href: '/admin/shadow-runs', label: 'Chạy song song', group: 'more', icon: Split },
      { href: '/admin/replication', label: 'Dự phòng khác vùng', group: 'more', icon: Split },
      { href: '/announcements/speakers', label: 'Máy loa thông báo', group: 'more', icon: Megaphone, roles: [MG], perm: 'SYS.SPEAKER' },
    ],
  },
];

/** Trang chủ phân hệ: slug trên URL /ws/<slug>, phân hệ menu chứa nó */
export const WORKSPACES: { slug: string; nav: string; title: string; description: string; spa?: boolean }[] = [
  { slug: 'fo', nav: 'FO', title: 'Lễ tân', description: 'Khách đến, khách đi, đang ở và việc cần xử lý trong ngày.' },
  { slug: 'cashier', nav: 'FO', title: 'Thu ngân', description: 'Tiền thu trong ngày, ca thu ngân, folio và hoá đơn điện tử cần xử lý.' },
  { slug: 'hk', nav: 'HK', title: 'Buồng phòng', description: 'Phòng cần dọn, cần kiểm và phòng khách sắp đến.' },
  { slug: 'sm', nav: 'SM', title: 'Kinh doanh', description: 'Công suất sắp tới, đặt mới, sự kiện và hợp đồng đại lý.' },
  { slug: 'pos', nav: 'POS', title: 'Nhà hàng, spa', description: 'Bàn đang mở, ca thu ngân và lịch spa hôm nay.', spa: true },
  { slug: 'bo', nav: 'BO', title: 'Kế toán, tài chính', description: 'Công nợ, kỳ kế toán, hoá đơn và đối soát cần xử lý.' },
  { slug: 'hr', nav: 'HR', title: 'Nhân sự', description: 'Chấm công, nghỉ phép, hợp đồng và bảng công.' },
];

/** Nút "+ Mới" trên thanh trên: tạo nhanh chứng từ hay dùng, lọc theo vai trò như menu */
export const QUICK_CREATE: NavItem[] = [
  { href: '/reservations/new', label: 'Đặt phòng mới', icon: CalendarPlus, roles: [FO, MG, SA] },
  { href: '/reservations/new?walkIn=1', label: 'Khách vãng lai', icon: Footprints, roles: [FO, MG] },
  { href: '/fnb', label: 'Mở bàn, gọi món', icon: UtensilsCrossed, roles: [FNB, MG, FO] },
  { href: '/spa', label: 'Lịch hẹn spa', icon: CalendarHeart, roles: [SPA, MG, FO] },
  { href: '/inventory?tab=requests', label: 'Yêu cầu mua hàng', icon: ClipboardPlus, roles: [ST, MG, FNB, HK, SPA, FO, AC] },
  { href: '/inventory?tab=docs', label: 'Phiếu nhập, xuất kho', icon: PackagePlus, roles: [ST, AC] },
  { href: '/accounting?tab=journal', label: 'Chứng từ kế toán', icon: FilePlus2, roles: [AC] },
  { href: '/me', label: 'Đơn nghỉ phép', icon: UserRound, roles: 'ALL' },
];

/**
 * Tài khoản xem được mục menu không (chỉ để gọn menu; máy chủ vẫn kiểm quyền).
 * pid = cơ sở đang chọn: chỉ tính vai trò, quyền có hiệu lực tại cơ sở đó (cộng phần toàn chuỗi). Bỏ trống = ở bất kỳ cơ sở nào.
 */
/** Trang đưa đón chỉ làm việc ở cơ sở lưu trú (trang tự loại spa, nhà hàng) */
const LODGING_MENU = new Set(['/transfers', '/transfers/fleet']);
/** sites = các cơ sở tài khoản làm việc (kèm loại cơ sở). Có thì menu ẩn trang chỉ dành cho loại cơ sở mà tài khoản không làm ở đó (trang phòng với người chỉ làm ở spa, bảng kê spa với người không làm ở spa). */
export type MenuAccess = Pick<Me, 'roles' | 'perms'> & { pid?: string | null; sites?: { id: string; kind?: string }[] };
/** Trang tài khoản kiểm toán độc lập (EXTERNAL_AUDITOR) thấy trên menu */
const AUDITOR_PAGES = ['/accounting', '/accounting/journal-export', '/ar', '/ar/dunning', '/invoices', '/reports', '/night-audit', '/admin/audit', '/security', '/audit-exceptions'];

export function canSee(me: MenuAccess | null, item: NavItem, pidArg?: string | null): boolean {
  if (!me) return false;
  const pid = pidArg !== undefined ? pidArg : me.pid;
  const at = (x: string | null) => !pid || x === null || x === pid;
  const roles = me.roles.filter((r) => at(r.propertyId));
  if (roles.some((r) => r.role === 'ADMIN')) return true;
  // Kiểm toán độc lập: chỉ các trang sổ sách (API vẫn tự chặn mọi thao tác ghi)
  if (roles.some((r) => r.role === 'EXTERNAL_AUDITOR') && AUDITOR_PAGES.includes(item.href)) return true;
  // Trang tự chặn khi thiếu quyền chi tiết thì menu cũng không mời vào (chính sách menu duyệt 26/12/2026)
  if (!pageOpens(me, item.href)) return false;
  if (me.sites?.length && !me.sites.some((p) => propertyFits(item.href, p))) return false;
  if (me.sites?.length && LODGING_MENU.has(item.href) && !me.sites.some((p) => p.kind !== 'SPA' && p.kind !== 'RESTAURANT')) return false;
  if (item.roles === 'ALL') return true;
  if (item.roles?.some((role) => roles.some((r) => r.role === role))) return true;
  if (item.perm && me.perms?.some((p) => at(p.propertyId) && p.codes.some((c) => permImplies(c, item.perm!)))) return true;
  return false;
}

/**
 * Quyền chi tiết mà TRANG tự đòi trước khi hiện nội dung: có ít nhất một mã trong danh sách, ở bất kỳ cơ sở nào.
 * Kiểm toán UX 26/12/2026: menu hiện theo vai trò HOẶC quyền, còn trang và máy chủ đòi thêm quyền chi tiết, nên 44 trên 52
 * chức danh mẫu bấm vào mục menu rồi gặp câu "chỉ ... dùng được trang này" (709 mục). Bảng này chép đúng điều kiện đang có
 * trong từng trang (hoặc mã quyền máy chủ trả 403), để menu ẩn những mục chắc chắn không mở được.
 * Nguyên tắc: chỉ ẩn, không cấp thêm quyền, không đổi máy chủ; trang nào web cho vào mà không cần quyền thì KHÔNG đưa vào đây.
 * Khi sửa điều kiện vào trang, sửa dòng tương ứng ở đây (e2e/tests/menu-opens.spec.ts mở từng mục menu của các chức danh mẫu).
 */
/** Mảng = cần một trong các quyền. Dạng đầy đủ: mở được khi có một trong các quyền, HOẶC giữ một vai trò trong anyRole ở bất kỳ cơ sở nào, HOẶC giữ vai trò trong chainRole ở cấp toàn chuỗi. */
export type PageNeed = string[] | { perms?: string[]; anyRole?: Role[]; chainRole?: Role[] };
export const PAGE_NEEDS: Record<string, PageNeed> = {
  // Kế toán, tài chính
  '/accounting/cash-forecast': ['FIN.CASHFLOW'],
  '/accounting/working-capital': ['FIN.WORKING_CAPITAL'],
  '/accounting/statutory-calendar': ['TAX.CALENDAR'],
  '/accounting/tax-rules': ['TAX.RULES'],
  '/accounting/tax-provision': ['TAX.PROVISION'],
  '/accounting/intercompany': ['GL.INTERCOMPANY'],
  '/accounting/profit-share': ['FIN.PROFIT_SHARE'],
  '/accounting/brand-fees': ['GL.BRANDFEE'],
  '/accounting/year-end': ['GL.YEAR.CLOSE', 'GL.PERIOD'],
  // Trang tự chặn theo vai trò hẹp hơn menu: người chỉ xem không có sổ, không có báo cáo nào; đối chiếu chỉ dành cho cấp chuỗi
  '/accounting': { anyRole: [AC, MG] },
  '/reports': { anyRole: [AC, MG, SA, FO] },
  '/accounting/match': { chainRole: [AC, MG] },
  '/accounting/tax-audit': ['TAX.AUDIT'],
  // Trang khai trương: tab sẵn sàng cần quyền riêng, hai tab còn lại theo vai trò
  '/opening': { anyRole: [MG, SA, FO, HR], perms: ['PROP.READINESS'] },
  '/production/energy': { perms: ['IV.PRODUCTION'], anyRole: [AC] },
  '/spa/therapists': { anyRole: [MG] },
  '/transfers': { anyRole: [FO, MG, AC] },
  '/transfers/fleet': { anyRole: [FO, MG, AC] },
  '/capex': ['FA.CAPEX', 'FA.CAPEX.CERTIFY', 'FA.CAPEX.RETENTION'],
  '/strategy/feasibility': ['FIN.FEASIBILITY'],
  '/executive/briefing': ['BI.BRIEFING'],
  '/executive/explorer': ['BI.EXPLORE'],
  '/governance/risk': ['GOV.RISK'],
  // Kho, xưởng, mua hàng
  '/inventory/local-purchases': ['IV.LOCAL_PURCHASE', 'TAX.LOCAL_PURCHASE'],
  '/inventory/reorder': ['IV.ITEM', 'IV.DOC', 'IV.REORDER'],
  '/inventory/rebalance': ['IV.REBALANCE', 'IV.REORDER', 'PC.REQUEST'],
  '/production': ['IV.PRODUCTION', 'IV.CONTAINER', 'IV.DOC'],
  // Kinh doanh, doanh thu
  '/website': ['SM.WEBSITE'],
  '/media': ['SM.MEDIA'],
  '/marketing': ['SM.CAMPAIGN', 'SM.COMMISSION', 'GL.JV'],
  '/marketing/meta-search': ['SM.META'],
  '/sales/affiliates': ['SM.AFFILIATE', 'SM.COMMISSION'],
  '/winback': ['SM.WINBACK'],
  '/esg': ['SM.ESG', 'HK.ECO'],
  '/revenue/channel-mix': ['RM.CHANNEL'],
  '/revenue/channels': ['RM.CHANNEL'],
  '/revenue/parity': ['RM.PARITY'],
  '/revenue/compset': ['RM.COMPSET'],
  '/revenue/segment-margin': ['RM.SEGMENT'],
  // Lễ tân
  '/prearrival': ['FO.PREARRIVAL'],
  '/guest-inbox': ['FO.INBOX'],
  '/force-majeure': ['FO.FM.ACTION', 'FO.FM.DECLARE', 'GL.JV'],
  // Buồng phòng, kỹ thuật, F&B, spa
  '/inspections': ['HK.INSPECT', 'HK.INSPECT.CONFIG'],
  '/maintenance': ['HK.MAINT'],
  '/maintenance/spares': ['HK.MAINT', 'HK.SPARES'],
  '/maintenance/environment': ['HK.ENV'],
  '/haccp': ['POS.HACCP'],
  '/fnb/food-cost': ['POS.FOODCOST'],
  '/spa/statement': ['SPA.COMMISSION'],
  '/qa': ['QA.AUDIT', 'QA.CAPA'],
  // Nhân sự
  '/hr/headcount': ['HR.HEADCOUNT', 'HR.EMPLOYEE'],
  '/hr/kpi': ['HR.KPI'],
  '/hr/labor-forecast': ['HR.LABOR.FORECAST'],
  '/hr/checkpoint': ['HR.ATTENDANCE'],
  '/hr/key-roles': ['HR.KEYROLE', 'HR.ACTING'],
  // Hệ thống
  '/announcements': ['SYS.ANNOUNCE', 'SYS.SPEAKER'],
  '/announcements/speakers': ['SYS.SPEAKER'],
  '/automation': ['SYS.AUTOMATION'],
  '/integrity': ['SEC.INTEGRITY'],
  '/licenses': ['SYS.COMPLIANCE'],
  '/audit-exceptions': ['SYS.AUDIT.EXCEPTION'],
  '/ai-approvals': ['SYS.AI.APPROVE'],
  '/admin/ai': ['AI.SETTINGS'],
  '/admin/integrations/health': ['SYS.INTEGRATION'],
};

/** Trang có mở được với vai trò và quyền chi tiết đang giữ không. Trang không có trong PAGE_NEEDS thì luôn "có" (để trang tự quyết). */
export function pageOpens(me: Pick<Me, 'roles' | 'perms'>, href: string): boolean {
  const need = PAGE_NEEDS[href];
  if (!need) return true;
  if (me.roles.some((r) => r.role === 'ADMIN')) return true;
  const n = Array.isArray(need) ? { perms: need } : need;
  if (n.anyRole && me.roles.some((r) => n.anyRole!.includes(r.role as Role))) return true;
  if (n.chainRole && me.roles.some((r) => r.propertyId === null && n.chainRole!.includes(r.role as Role))) return true;
  return !!n.perms && !!me.perms?.some((p) => p.codes.some((c) => n.perms!.some((x) => permImplies(c, x))));
}

/**
 * Phân hệ của từng bộ phận (sơ đồ 8 nhóm chuẩn hoá). Nhân viên chỉ thấy phân hệ của bộ phận mình trên menu,
 * kiêm nhiều chức danh thì thấy gộp. Quản trị, quản lý, người xem báo cáo, kiểm toán độc lập không bị giới hạn
 * (không có trong bảng). Mục roles 'ALL' (Của tôi) luôn hiện. Chỉ để gọn menu: máy chủ vẫn kiểm quyền từng thao tác.
 */
export const MODULES_BY_ROLE: Partial<Record<Role, string[]>> = {
  FRONT_OFFICE: ['FO'],
  HOUSEKEEPING: ['HK'],
  SALES: ['SM'],
  FNB: ['POS'],
  SPA: ['POS'],
  STOREKEEPER: ['PC'],
  ACCOUNTANT: ['BO', 'PC'],
  HR: ['HR'],
};

/** Việc chung của mọi bộ phận, vẫn hiện dù nằm ở phân hệ khác: yêu cầu khách (buồng phòng, nhà hàng, spa phục vụ), sổ giao ca, báo sự cố an toàn lao động */
export const SHARED_HREFS = ['/requests', '/shift-log', '/hse'];

/**
 * Sơ đồ menu 21/12 bỏ trang trùng (mỗi trang một phân hệ). Bộ phận vẫn cần trang đó thì thấy ở "Việc chung" (màn hình nhân viên)
 * và trên trang chủ phân hệ của mình: lễ tân ghi minibar, xem sự kiện đoàn, đánh giá khách; buồng phòng ghi đồ thất lạc.
 */
export const CROSS_MODULE: Record<string, { roles: Role[]; ws: string }> = {
  '/hk/minibar': { roles: ['FRONT_OFFICE'], ws: 'fo' },
  '/mice': { roles: ['FRONT_OFFICE'], ws: 'fo' },
  '/reviews': { roles: ['FRONT_OFFICE'], ws: 'fo' },
  '/guest-services': { roles: ['HOUSEKEEPING'], ws: 'hk' },
};
/** Mục ở phân hệ khác hiện thêm trên trang chủ phân hệ slug */
export const workspaceExtras = (slug: string): NavItem[] =>
  Object.entries(CROSS_MODULE).filter(([, v]) => v.ws === slug).map(([href]) => NAV_MODULES.flatMap((m) => m.items).find((i) => i.href === href)).filter((i): i is NavItem => !!i);

/** Các phân hệ tài khoản được thấy tại cơ sở đang chọn; null = không giới hạn */
export function allowedModules(me: MenuAccess | null, pidArg?: string | null): Set<string> | null {
  if (!me) return new Set();
  const pid = pidArg !== undefined ? pidArg : me.pid;
  const roles = me.roles.filter((r) => !pid || r.propertyId === null || r.propertyId === pid).map((r) => r.role as Role);
  const keys = new Set<string>();
  for (const r of roles) {
    const m = MODULES_BY_ROLE[r];
    if (!m) return null;
    m.forEach((k) => keys.add(k));
  }
  return keys;
}

export function visibleModules(me: MenuAccess | null, pid?: string | null): NavModule[] {
  const allowed = allowedModules(me, pid);
  const pidNow = pid !== undefined ? pid : me?.pid;
  const myRoles = new Set((me?.roles ?? []).filter((r) => !pidNow || r.propertyId === null || r.propertyId === pidNow).map((r) => r.role));
  const cross = (href: string) => CROSS_MODULE[href]?.roles.some((r) => myRoles.has(r)) ?? false;
  return NAV_MODULES.map((m) => ({ ...m, items: m.items.filter((i) => (!allowed || allowed.has(m.key) || i.roles === 'ALL' || SHARED_HREFS.includes(i.href) || cross(i.href)) && canSee(me, i, pid)) })).filter((m) => m.items.length > 0);
}

/** Vai trò làm việc chính -> trang chủ phân hệ. Thứ tự = ưu tiên khi tài khoản kiêm nhiều việc. */
const HOME_BY_ROLE: [string, string][] = [
  ['FRONT_OFFICE', '/ws/fo'],
  ['ACCOUNTANT', '/ws/bo'],
  ['SALES', '/ws/sm'],
  ['HOUSEKEEPING', '/ws/hk'],
  ['FNB', '/ws/pos'],
  ['SPA', '/ws/pos'],
  ['HR', '/ws/hr'],
  ['STOREKEEPER', '/inventory'],
];

/**
 * Trang chủ theo chức danh: quản trị, quản lý, người xem báo cáo vào tổng quan (toàn chuỗi hoặc cơ sở mình);
 * còn lại vào thẳng trang chủ phân hệ của việc mình làm. null = dùng tổng quan.
 */
export function homeFor(me: Pick<Me, 'roles'> | null): string | null {
  if (!me) return null;
  const has = (role: string) => me.roles.some((r) => r.role === role);
  if (has('ADMIN') || has('MANAGER') || has('VIEWER')) return null;
  if (has('EXTERNAL_AUDITOR')) return '/reports';
  for (const [role, href] of HOME_BY_ROLE) if (has(role)) return href;
  return '/me';
}

/**
 * Giao diện nhân viên (14/12): tài khoản không phải quản trị, quản lý, người xem báo cáo, kiểm toán độc lập
 * không có thanh bên, thanh phân hệ ngang, thanh đáy; mọi màn hình mở từ màn hình chính dạng ô lớn ("/").
 */
export function isStaffView(me: Pick<Me, 'roles'> | null): boolean {
  if (!me || me.roles.length === 0) return false;
  return !me.roles.some((r) => ['ADMIN', 'MANAGER', 'VIEWER', 'EXTERNAL_AUDITOR'].includes(r.role));
}

/** Trang đã gộp vào một mục menu (rà giao diện 13/12): đường dẫn cũ vẫn mở được, menu sáng mục gộp */
const MERGED: Record<string, string> = { '/reviews/hub': '/reviews', '/business-interruption': '/force-majeure' };
const merged = (path: string) => Object.entries(MERGED).find(([from]) => path === from || path.startsWith(`${from}/`))?.[1] ?? path;
export const isActive = (path: string, href: string) => {
  if (href === '/') return path === '/';
  if (MERGED[href]) return path === href || path.startsWith(`${href}/`);
  const p = merged(path);
  return p === href || p.startsWith(`${href}/`) || path === href || path.startsWith(`${href}/`);
};

/** Trong một danh sách mục menu chỉ một mục sáng: mục khớp đường dẫn dài nhất (đang ở /hr/kpi thì sáng "KPI", không sáng cả "Nhân sự"). */
export function activeHref(path: string, items: { href: string }[]): string | null {
  let best: string | null = null;
  for (const i of items) if (isActive(path, i.href) && (!best || i.href.length > best.length)) best = i.href;
  return best;
}

/** Trang chủ lễ tân: 8 việc chính hằng ngày; các màn hình khác gom vào "Công cụ mở rộng" */
export const WORKSPACE_CORE: Record<string, string[]> = {
  fo: ['/front-desk', '/tape-chart', '/hotel-status', '/reservations', '/ws/cashier', '/residence', '/requests', '/night-audit'],
};

/** Phân hệ của trang đang mở: ưu tiên phân hệ đã chọn gần nhất nếu trang nằm ở nhiều phân hệ */
export function activeModule(mods: NavModule[], path: string, preferred?: string | null) {
  const hits = mods.filter((m) => m.items.some((i) => isActive(path, i.href)));
  return hits.find((m) => m.key === preferred) ?? hits[0] ?? null;
}

/** Tên mục menu khớp đường dẫn dài nhất (trang chi tiết /x/[id] lấy tên mục /x): dùng làm tên tab trình duyệt khi trang chưa có H1. */
export function pageLabel(path: string): string | null {
  let best: NavItem | null = null;
  for (const m of NAV_MODULES) for (const it of m.items) {
    const href = it.href.split('?')[0];
    if ((path === href || path.startsWith(`${href}/`)) && (!best || href.length > best.href.split('?')[0].length)) best = it;
  }
  return best?.label ?? null;
}

/**
 * Mục của một phân hệ chia theo 4 nhóm cố định (Hằng ngày, Báo cáo, Thiết lập, Công cụ mở rộng), thứ tự trong nhóm giữ như
 * NAV_MODULES. Nhóm rỗng sau khi lọc quyền bị bỏ; còn một nhóm duy nhất (không phải "Công cụ mở rộng") thì không cần tiêu đề.
 */
export function groupItems(m: NavModule): { key: NavGroup | null; label: string | null; items: NavItem[] }[] {
  const groups = NAV_GROUP_ORDER.map((key) => ({ key, label: NAV_GROUP_LABEL[key], items: m.items.filter((i) => (i.group ?? 'daily') === key) })).filter((g) => g.items.length > 0);
  if (groups.length === 1 && groups[0].key !== 'more') return [{ key: null, label: null, items: groups[0].items }];
  return groups;
}
