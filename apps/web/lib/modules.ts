import { Globe, EyeOff, Wine, Sparkles, Ship, HardHat, Inbox, ClipboardSignature, Repeat2, Grid3x3, FileSignature, WashingMachine, Hourglass, Droplets, Shuffle, ChartPie, FileLock2, Link2, BadgeAlert, BookLock, CalendarClock, Shirt, Award, HeartPulse, Network, ListOrdered, CookingPot, Coffee, ShoppingBasket, Fingerprint, Workflow, ClipboardCheck, PhoneCall, Shrink, Fuel, PiggyBank, ArrowLeftRight, Percent, Radar, SearchCheck, Split, Zap, BarChart3, Wrench, Sunrise, Target, AlarmClock, FileOutput, Hammer, NotebookPen, ShieldPlus, Factory, Images, FireExtinguisher, Leaf, PackageSearch, Stamp, Megaphone, TimerReset, CloudLightning, UsersRound, FileWarning, Webhook, ArrowBigUpDash, Scale, Waves, CreditCard, Landmark, TrendingUp, GitCompare, ListChecks, Armchair, BadgePercent, Banknote, BedDouble, BellRing, BookOpenCheck, BookUser, BriefcaseBusiness, BrushCleaning, Building2, Calculator, CalendarCheck, CarFront, FileBadge, Gauge, CalendarCog, CalendarHeart, CalendarPlus, ChartGantt, ChartLine, ChefHat, ClipboardPlus, ConciergeBell, Contact, Croissant, FileChartColumn, FilePlus2, Flower2, Footprints, Gift, HandCoins, HandPlatter, Handshake, House, IdCard, KeyRound, LampDesk, LayoutDashboard, LayoutGrid, Luggage, MessagesSquare, MoonStar, PackagePlus, PartyPopper, ReceiptText, ScrollText, Settings, ShieldAlert, ShieldCheck, Star, Tags, UserCog, UserRound, Users, UtensilsCrossed, Wallet, Warehouse, type LucideIcon } from 'lucide-react';
import { permImplies } from './perm';
import type { Me } from './api';

type Role = 'ADMIN' | 'MANAGER' | 'FRONT_OFFICE' | 'ACCOUNTANT' | 'HOUSEKEEPING' | 'SPA' | 'FNB' | 'SALES' | 'STOREKEEPER' | 'HR' | 'VIEWER' | 'EXTERNAL_AUDITOR';
export interface NavItem {
  href: string;
  label: string;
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
      { href: '/ws/fo', label: 'Trang chủ', icon: House, roles: [FO, MG, VW] },
      { href: '/front-desk', label: 'Quầy lễ tân', icon: LampDesk, roles: [FO, MG, AC] },
      { href: '/hk/minibar', label: 'Ghi minibar', icon: Wine, roles: [FO, MG] },
      { href: '/tape-chart', label: 'Lịch phòng', icon: ChartGantt, roles: [FO, MG, HK, AC, SA, VW] },
      { href: '/reservations', label: 'Đặt phòng', icon: CalendarCheck, roles: [FO, MG, SA, AC, VW] },
      { href: '/no-show-risk', label: 'Khách có thể không đến', icon: PhoneCall, roles: [FO, MG, SA], perm: 'FO.RES.RECONFIRM' },
      { href: '/force-majeure', label: 'Sự cố, bất khả kháng', icon: CloudLightning, roles: [FO, MG, AC] },
      { href: '/guests', label: 'Khách hàng', icon: BookUser, roles: [FO, MG, SA] },
      { href: '/hotel-status', label: 'Sơ đồ phòng', icon: LayoutGrid, roles: [FO, MG, HK, VW] },
      { href: '/ws/cashier', label: 'Thu ngân', icon: Banknote, roles: [FO, MG, AC] },
      { href: '/balances', label: 'Số dư gộp', icon: Wallet, roles: [FO, AC, MG] },
      { href: '/mice', label: 'Sự kiện, MICE', icon: PartyPopper, roles: [FO, MG, SA] },
      { href: '/accounting/deposit-ledger', label: 'Sổ tiền cọc, hoàn cọc', icon: PiggyBank, roles: [AC, MG] },
      { href: '/integrity', label: 'Đối soát phòng thực tế', icon: Fingerprint, roles: [MG], perm: 'SEC.INTEGRITY' },
      { href: '/night-audit', label: 'Kiểm toán đêm', icon: MoonStar, roles: [FO, AC, MG] },
      { href: '/requests', label: 'Yêu cầu khách', icon: BellRing, roles: [FO, MG, HK, FNB, SPA] },
      { href: '/announcements', label: 'Phát thông báo ra loa', icon: Megaphone, roles: [FO, MG, HK, FNB], perm: 'SYS.ANNOUNCE' },
      { href: '/guest-inbox', label: 'Hộp thư khách', icon: Inbox, roles: [FO, MG, SA], perm: 'FO.INBOX' },
      { href: '/messages', label: 'Tin nhắn khách', icon: MessagesSquare, roles: [FO, MG, SA] },
      { href: '/prearrival', label: 'Nhận phòng trước', icon: ClipboardSignature, roles: [FO, MG], perm: 'FO.PREARRIVAL' },
      { href: '/transfers', label: 'Đưa đón sân bay, bến tàu', icon: CarFront, roles: [FO, MG, AC] },
      { href: '/reviews', label: 'Đánh giá khách', icon: Star, roles: [FO, MG, SA, VW] },
      { href: '/guest-services', label: 'Dịch vụ khách, đồ thất lạc', icon: Luggage, roles: [FO, MG, HK] },
      { href: '/residence', label: 'Khai báo lưu trú', icon: IdCard, roles: [FO, MG] },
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
      { href: '/ws/hk', label: 'Trang chủ', icon: House, roles: [HK, FO, MG] },
      { href: '/hk', label: 'Buồng phòng', icon: BrushCleaning, roles: [HK, FO, MG] },
      { href: '/hk/minibar', label: 'Ghi minibar', icon: Wine, roles: [HK, FO, MG] },
      { href: '/hk/linen', label: 'Giao nhận đồ vải', icon: Luggage, roles: [HK, MG] },
      { href: '/laundry', label: 'Xưởng giặt', icon: WashingMachine, roles: [HK, MG, FO, ST, AC] },
      { href: '/hk/linen/par', label: 'Tồn, định mức đồ vải', icon: Shirt, roles: [HK, MG, AC, ST] },
      { href: '/shift-log', label: 'Sổ giao ca', icon: NotebookPen, roles: [FO, HK, MG, FNB, AC] },
      { href: '/inspections', label: 'Kiểm tra PCCC, thiết bị', icon: FireExtinguisher, roles: [HK, FO, MG] },
      { href: '/qa', label: 'Kiểm tra chất lượng, khắc phục', icon: ClipboardCheck, roles: [MG, FO, HK, SPA, FNB], perm: 'QA.CAPA' },
      { href: '/maintenance', label: 'Bảo trì thiết bị', icon: Wrench, roles: [HK, MG], perm: 'HK.MAINT' },
      { href: '/maintenance/spares', label: 'Phụ tùng thiết yếu, bảo hành', icon: Wrench, roles: [HK, MG, ST], perm: 'HK.SPARES' },
      { href: '/maintenance/environment', label: 'Nước thải, chất thải nguy hại', icon: Droplets, roles: [HK, MG], perm: 'HK.ENV' },
      { href: '/maintenance/locks', label: 'Khoá cửa thông minh', icon: KeyRound, roles: [HK, MG, FO] },
      { href: '/guest-services', label: 'Dịch vụ khách, đồ thất lạc', icon: Luggage, roles: [FO, MG, HK] },
      { href: '/liability', label: 'Hồ sơ sự cố khách', icon: FileLock2, roles: [FO, HK, SPA, FNB, MG], perm: 'SEC.LIABILITY.READ' },
    ],
  },
  {
    key: 'SM',
    label: 'Kinh doanh',
    short: 'Kinh doanh',
    icon: BriefcaseBusiness,
    tone: 'text-brand-secondary',
    description: 'Đại lý, hợp đồng, allotment, giá và gói, sự kiện MICE, báo cáo',
    items: [
      { href: '/ws/sm', label: 'Trang chủ', icon: House, roles: [SA, MG, VW] },
      { href: '/sales', label: 'Đại lý, hợp đồng', icon: Handshake, roles: [SA, MG, AC] },
      { href: '/sales/affiliates', label: 'Cộng tác viên giới thiệu', icon: Link2, roles: [SA, MG, AC] },
      { href: '/sales/econtracts', label: 'Hợp đồng điện tử ký số', icon: FileSignature, roles: [SA, MG, AC] },
      { href: '/rates', label: 'Giá, gói, dịch vụ', icon: Tags, roles: [SA, MG, FO, AC, HK] },
      { href: '/overbook', label: 'Bán vượt', icon: CalendarPlus, roles: [FO, MG, SA] },
      { href: '/upsell', label: 'Mời nâng hạng phòng', icon: ArrowBigUpDash, roles: [FO, MG, SA] },
      { href: '/winback', label: 'Mời khách cũ quay lại', icon: Repeat2, roles: [MG, SA], perm: 'SM.WINBACK' },
      { href: '/package-entitlements', label: 'Gói liên cơ sở', icon: PackagePlus, roles: [FO, MG, SPA, FNB, AC] },
      { href: '/revenue', label: 'Lịch giá, giới hạn bán', icon: CalendarCog, roles: [SA, MG, AC] },
      { href: '/revenue/yield', label: 'Giá theo công suất', icon: TrendingUp, roles: [SA, MG] },
      { href: '/revenue/compset', label: 'Giá đối thủ (compset)', icon: BarChart3, roles: [MG], perm: 'RM.COMPSET' },
      { href: '/revenue/parity', label: 'So giá web với OTA', icon: Radar, roles: [MG, SA], perm: 'RM.PARITY' },
      { href: '/revenue/channels', label: 'Đóng kênh theo công suất', icon: Shrink, roles: [MG, SA], perm: 'RM.CHANNEL' },
      { href: '/revenue/channel-mix', label: 'Tỉ trọng doanh thu theo kênh', icon: ChartPie, roles: [MG, SA], perm: 'RM.CHANNEL' },
      { href: '/revenue/segment-margin', label: 'Lợi nhuận góp theo phân khúc', icon: BadgePercent, roles: [MG, AC, SA], perm: 'RM.SEGMENT' },
      { href: '/marketing', label: 'Hiệu quả tiếp thị', icon: Megaphone, roles: [SA, MG, AC] },
      { href: '/marketing/meta-search', label: 'Google Hotel Ads, Tripadvisor', icon: SearchCheck, roles: [MG, SA], perm: 'SM.META' },
      { href: '/esg', label: 'Phát triển bền vững (ESG)', icon: Leaf, roles: [MG, SA, HK] },
      { href: '/media', label: 'Kho ảnh, tài liệu thương hiệu', icon: Images, roles: [MG, SA] },
      { href: '/website', label: 'Website (nội dung)', icon: Globe, roles: [MG, SA], perm: 'SM.WEBSITE' },
      { href: '/mice', label: 'Sự kiện, MICE', icon: PartyPopper, roles: [SA, MG, FO, AC, FNB, HK] },
      { href: '/mice/tasks', label: 'Việc sự kiện theo bộ phận', icon: ListChecks, roles: [SA, MG, FNB, HK] },
      { href: '/dashboard', label: 'Báo cáo tổng quan', icon: ChartLine, roles: [MG, SA, AC, VW] },
      { href: '/executive', label: 'Bảng điều hành chuỗi', icon: Gauge, roles: [MG, AC] },
      { href: '/executive/briefing', label: 'Bản tin sáng 07:30', icon: Sunrise, roles: [MG, AC], perm: 'BI.BRIEFING' },
      { href: '/executive/explorer', label: 'Bảng điều hành nhiều chiều', icon: Network, roles: [MG, AC], perm: 'BI.EXPLORE' },
      { href: '/governance/risk', label: 'Sổ rủi ro', icon: Grid3x3, roles: [MG, AC], perm: 'GOV.RISK' },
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
      { href: '/ws/pos', label: 'Trang chủ', icon: House, roles: [FNB, SPA, MG] },
      { href: '/spa', label: 'Spa', icon: Flower2, roles: [SPA, MG, FO] },
      { href: '/spa/therapists', label: 'Kỹ thuật viên spa', icon: BadgePercent, roles: [MG] },
      { href: '/spa/rotation', label: 'Xoay tua kỹ thuật viên', icon: ListOrdered, roles: [SPA, MG, FO] },
      { href: '/spa/statement', label: 'Bảng kê hoa hồng, tip spa', icon: ReceiptText, roles: [MG, AC], perm: 'SPA.COMMISSION' },
      { href: '/fnb', label: 'Nhà hàng, bar', icon: UtensilsCrossed, roles: [FNB, MG, FO, AC] },
      { href: '/breakfast', label: 'Soát ăn sáng', icon: Croissant, roles: [FNB, FO, MG] },
      { href: '/breakfast/forecast', label: 'Dự báo ăn sáng', icon: Coffee, roles: [FNB, FO, MG] },
      { href: '/fnb/recipes', label: 'Định mức món', icon: ScrollText, roles: [FNB, MG] },
      { href: '/fnb/food-cost', label: 'Giá vốn món ăn theo tuần', icon: CookingPot, roles: [MG, AC], perm: 'POS.FOODCOST' },
      { href: '/haccp', label: 'Sổ kiểm thực 3 bước', icon: ShieldPlus, roles: [FNB, MG] },
      { href: '/kitchen', label: 'Màn hình bếp, bar', icon: ChefHat, roles: [FNB, MG] },
      { href: '/gift-vouchers', label: 'Phiếu quà tặng', icon: Gift, roles: [FNB, SPA, FO, MG, AC] },
      { href: '/loyalty', label: 'Điểm thưởng cả chuỗi', icon: Award, roles: [FNB, SPA, FO, MG, AC] },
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
      { href: '/inventory', label: 'Kho và mua hàng', icon: Warehouse, roles: [ST, AC, MG, FNB, HK, SPA, FO, SA] },
      { href: '/inventory?tab=budget', label: 'Ngân sách mua hàng theo bộ phận', icon: PiggyBank, roles: [AC, MG] },
      { href: '/inventory/brand-specs', label: 'Danh mục quy chuẩn thương hiệu', icon: BookOpenCheck, roles: [ST, AC, MG, HK, FNB, SPA] },
      { href: '/inventory/price-guard', label: 'Chặn giá mua bất thường', icon: BadgeAlert, roles: [ST, AC, MG] },
      { href: '/inventory/reorder', label: 'Điểm đặt hàng động', icon: PackageSearch, roles: [ST, AC, MG] },
      { href: '/inventory/rebalance', label: 'Điều chuyển hàng giữa cơ sở cùng cụm', icon: Shuffle, roles: [ST, AC, MG] },
      { href: '/freight', label: 'Hàng ra đảo', icon: Ship, roles: [ST, AC, MG] },
      { href: '/production', label: 'Xưởng giặt, nước đóng chai', icon: Factory, roles: [ST, HK, MG, AC] },
      { href: '/production/trace', label: 'Truy xuất, thu hồi lô nước', icon: PackageSearch, roles: [ST, HK, MG, AC] },
      { href: '/transfers/fleet', label: 'Đội xe và nhiên liệu', icon: Fuel, roles: [FO, MG, AC] },
      { href: '/inventory/local-purchases', label: 'Mua hàng không hoá đơn', icon: ShoppingBasket, roles: [ST, AC, MG], perm: 'IV.LOCAL_PURCHASE' },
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
      { href: '/ws/bo', label: 'Trang chủ', icon: House, roles: [AC, MG] },
      { href: '/accounting', label: 'Sổ kế toán', icon: BookOpenCheck, roles: [AC, MG, VW] },
      { href: '/accounting/match', label: 'Đối chiếu 3 chiều', icon: GitCompare, roles: [AC, MG] },
      { href: '/accounting/cards', label: 'Đối soát cà thẻ', icon: CreditCard, roles: [AC, MG] },
      { href: '/accounting/fct', label: 'Thuế nhà thầu nước ngoài', icon: Landmark, roles: [AC, MG] },
      { href: '/accounting/tax-audit', label: 'Đối chiếu thuế năm', icon: Landmark, roles: [AC, MG] },
      { href: '/accounting/statutory-calendar', label: 'Lịch nộp thuế, BHXH, báo cáo', icon: CalendarClock, roles: [AC, MG], perm: 'TAX.CALENDAR' },
      { href: '/accounting/tax-provision', label: 'Dự phòng thuế GTGT, TNDN', icon: PiggyBank, roles: [AC, MG], perm: 'TAX.PROVISION' },
      { href: '/accounting/working-capital', label: 'Vốn lưu động', icon: Hourglass, roles: [AC, MG], perm: 'FIN.WORKING_CAPITAL' },
      { href: '/accounting/tax-rules', label: 'Quy tắc thuế theo bộ phận', icon: Percent, roles: [AC, MG], perm: 'TAX.RULES' },
      { href: '/accounting/intercompany', label: 'Hoá đơn nội bộ', icon: ArrowLeftRight, roles: [AC, MG], perm: 'GL.INTERCOMPANY' },
      { href: '/accounting/bank-recon', label: 'Đối soát ngân hàng', icon: Scale, roles: [AC, MG] },
      { href: '/accounting/cash-forecast', label: 'Dự báo dòng tiền 13 tuần', icon: Waves, roles: [AC, MG] },
      { href: '/accounting/brand-fees', label: 'Phí thương hiệu, quản lý', icon: Stamp, roles: [AC, MG] },
      { href: '/accounting/profit-share', label: 'Chia lợi nhuận BCC, liên doanh', icon: Handshake, roles: [AC, MG], perm: 'FIN.PROFIT_SHARE' },
      { href: '/strategy/feasibility', label: 'Mô phỏng mở cơ sở mới', icon: Calculator, roles: [MG, AC] },
      { href: '/ar', label: 'Công nợ phải thu', icon: HandCoins, roles: [AC, MG, SA] },
      { href: '/ar/dunning', label: 'Tuổi nợ, nhắc nợ', icon: AlarmClock, roles: [AC, MG, SA] },
      { href: '/accounting/journal-export', label: 'Chứng từ ghi sổ MISA / FAST', icon: FileOutput, roles: [AC, MG] },
      { href: '/accounting/year-end', label: 'Khoá sổ năm, số dư đầu năm', icon: BookLock, roles: [AC, MG] },
      { href: '/invoices', label: 'Hoá đơn điện tử', icon: ReceiptText, roles: [AC, MG, FO] },
      { href: '/production/energy', label: 'Điện theo khung giờ', icon: Zap, roles: [MG, AC] },
      { href: '/assets', label: 'Tài sản', icon: Armchair, roles: [AC, MG] },
      { href: '/capex', label: 'Dự án cải tạo, trước khai trương', icon: Hammer, roles: [AC, MG] },
      { href: '/opening', label: 'Khai trương cơ sở mới', icon: Sunrise, roles: [MG, AC, HR, SA] },
      { href: '/property-costs', label: 'Chi phí cơ sở', icon: Building2, roles: [AC, MG] },
      { href: '/owners', label: 'Chủ sở hữu, quyết toán', icon: KeyRound, roles: [AC, MG] },
      { href: '/reports', label: 'Trung tâm báo cáo', icon: FileChartColumn, roles: [AC, MG, VW, SA, FO] },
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
      { href: '/ws/hr', label: 'Trang chủ', icon: House, roles: [HR, MG] },
      { href: '/hr', label: 'Nhân sự', icon: Contact, roles: [HR, MG, AC, VW] },
      { href: '/hr/headcount', label: 'Định biên, cảnh báo nhân sự', icon: UsersRound, roles: [HR, MG] },
      { href: '/hr/kpi', label: 'KPI tháng theo bộ phận', icon: Target, roles: [HR, MG], perm: 'HR.KPI' },
      { href: '/hr/labor-forecast', label: 'Dự báo nhân sự 14 ngày', icon: UsersRound, roles: [HR, MG], perm: 'HR.LABOR.FORECAST' },
      { href: '/hr/checkpoint', label: 'Màn hình mã chấm công', icon: TimerReset, roles: [HR, MG], perm: 'HR.ATTENDANCE' },
      { href: '/hr/key-roles', label: 'Vị trí then chốt, quyền thay', icon: UserCog, roles: [HR, MG], perm: 'HR.KEYROLE' },
      { href: '/hse', label: 'An toàn lao động', icon: HardHat, roles: [HR, MG, FO, AC, HK, SPA, FNB, SA, ST] },
      { href: '/payroll', label: 'Bảng lương', icon: Wallet, roles: [HR, MG, AC] },
      { href: '/sc', label: 'Phí phục vụ và tip', icon: BadgePercent, roles: [MG, AC, HR] },
      { href: '/me', label: 'Của tôi', icon: UserRound, roles: 'ALL' },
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
      { href: '/admin', label: 'Quản trị hệ thống', icon: LayoutDashboard, roles: [MG, AC], perm: 'SYS.USER' },
      { href: '/admin/users', label: 'Tài khoản', icon: UserCog, perm: 'SYS.USER' },
      { href: '/admin/positions', label: 'Chức danh, phân quyền', icon: KeyRound, perm: 'SYS.USER' },
      { href: '/admin/pii-policy', label: 'Chính sách che dữ liệu cá nhân', icon: EyeOff, roles: [MG], perm: 'SYS.USER' },
      { href: '/admin/company', label: 'Công ty, cơ sở, thuế', icon: Building2, roles: [MG, AC] },
      { href: '/admin/config', label: 'Cấu hình phòng', icon: BedDouble, roles: [MG] },
      { href: '/admin/audit', label: 'Nhật ký hệ thống', icon: ScrollText, roles: [MG] },
      { href: '/privacy', label: 'Dữ liệu cá nhân của khách', icon: ShieldCheck, roles: [MG] },
      { href: '/security', label: 'Cảnh báo bất thường', icon: ShieldAlert, roles: [MG], perm: 'SYS.SECURITY' },
      { href: '/automation', label: 'Quy tắc tự động', icon: Workflow, roles: [MG], perm: 'SYS.AUTOMATION' },
      { href: '/licenses', label: 'Giấy phép, bảo hiểm, tài sản số', icon: FileBadge, roles: [MG, AC], perm: 'SYS.COMPLIANCE' },
      { href: '/audit-exceptions', label: 'Ngoại lệ kiểm soát', icon: FileWarning, roles: [MG, AC], perm: 'SYS.AUDIT.EXCEPTION' },
      { href: '/admin/integrations', label: 'Tích hợp đối tác', icon: Webhook },
      { href: '/admin/integrations/health', label: 'Sức khoẻ kết nối ngoài', icon: HeartPulse, roles: [MG], perm: 'SYS.INTEGRATION' },
      { href: '/admin/finops', label: 'Chi phí hạ tầng mỗi phòng', icon: PiggyBank, perm: 'SYS.FINOPS' },
      { href: '/admin/maintenance', label: 'Lịch bảo trì hệ thống', icon: Wrench, perm: 'SYS.MAINTENANCE' },
      { href: '/admin/shadow-runs', label: 'Chạy song song bộ tính mới', icon: Split },
      { href: '/admin/replication', label: 'Dự phòng khác vùng', icon: Split },
      { href: '/announcements/speakers', label: 'Máy loa thông báo', icon: Megaphone, roles: [MG], perm: 'SYS.SPEAKER' },
      { href: '/admin/ai', label: 'Trí tuệ nhân tạo (AI)', icon: Sparkles, roles: [MG], perm: 'AI.SETTINGS' },
      { href: '/ai-approvals', label: 'Duyệt thao tác trợ lý AI', icon: ShieldCheck, roles: [MG], perm: 'SYS.AI.APPROVE' },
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
export type MenuAccess = Pick<Me, 'roles' | 'perms'> & { pid?: string | null };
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
  if (item.roles === 'ALL') return true;
  if (item.roles?.some((role) => roles.some((r) => r.role === role))) return true;
  if (item.perm && me.perms?.some((p) => at(p.propertyId) && p.codes.some((c) => permImplies(c, item.perm!)))) return true;
  return false;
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
  return NAV_MODULES.map((m) => ({ ...m, items: m.items.filter((i) => (!allowed || allowed.has(m.key) || i.roles === 'ALL' || SHARED_HREFS.includes(i.href)) && canSee(me, i, pid)) })).filter((m) => m.items.length > 0);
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
 * Rà UX 21/12: menu quản lý 160 mục, phân hệ đông nhất 28 mục liền một danh sách. Chia nhóm con có tiêu đề để dò nhanh;
 * thứ tự trong nhóm giữ như NAV_MODULES. Mục không nằm trong nhóm nào xếp cuối, nhóm "Khác".
 */
const NAV_GROUPS: Record<string, [string, string[]][]> = {
  FO: [
    ['Hằng ngày', ['/ws/fo', '/front-desk', '/tape-chart', '/reservations', '/hotel-status', '/guests', '/ws/cashier', '/hk/minibar']],
    ['Khách và dịch vụ', ['/requests', '/guest-inbox', '/messages', '/prearrival', '/transfers', '/guest-services', '/reviews', '/announcements', '/residence']],
    ['Kiểm soát cuối ngày', ['/night-audit', '/balances', '/accounting/deposit-ledger', '/integrity', '/no-show-risk', '/force-majeure', '/mice']],
  ],
  HK: [
    ['Buồng phòng', ['/ws/hk', '/hk', '/hk/minibar', '/shift-log', '/guest-services', '/liability']],
    ['Đồ vải, giặt', ['/hk/linen', '/hk/linen/par', '/laundry']],
    ['Kỹ thuật, chất lượng', ['/maintenance', '/maintenance/spares', '/maintenance/locks', '/maintenance/environment', '/inspections', '/qa']],
  ],
  SM: [
    ['Bán hàng', ['/ws/sm', '/sales', '/sales/affiliates', '/sales/econtracts', '/mice', '/mice/tasks', '/overbook', '/upsell', '/winback', '/package-entitlements']],
    ['Giá và kênh', ['/rates', '/revenue', '/revenue/yield', '/revenue/compset', '/revenue/parity', '/revenue/channels', '/revenue/channel-mix', '/revenue/segment-margin']],
    ['Tiếp thị', ['/marketing', '/marketing/meta-search', '/website', '/media', '/esg']],
    ['Điều hành', ['/dashboard', '/executive', '/executive/briefing', '/executive/explorer', '/governance/risk']],
  ],
  POS: [
    ['Spa', ['/ws/pos', '/spa', '/spa/therapists', '/spa/rotation', '/spa/statement']],
    ['Nhà hàng, bar', ['/fnb', '/kitchen', '/breakfast', '/breakfast/forecast', '/fnb/recipes', '/fnb/food-cost', '/haccp']],
    ['Khách thân thiết', ['/gift-vouchers', '/loyalty']],
  ],
  PC: [
    ['Mua hàng, kho', ['/inventory', '/inventory?tab=budget', '/inventory/brand-specs', '/inventory/price-guard', '/inventory/reorder', '/inventory/rebalance', '/inventory/local-purchases']],
    ['Vận chuyển, sản xuất', ['/freight', '/transfers/fleet', '/production', '/production/trace']],
  ],
  BO: [
    ['Sổ sách', ['/ws/bo', '/accounting', '/accounting/match', '/accounting/cards', '/accounting/bank-recon', '/accounting/journal-export', '/accounting/year-end', '/invoices', '/reports']],
    ['Thuế', ['/accounting/statutory-calendar', '/accounting/tax-rules', '/accounting/tax-provision', '/accounting/tax-audit', '/accounting/fct']],
    ['Công nợ, dòng tiền', ['/ar', '/ar/dunning', '/accounting/working-capital', '/accounting/cash-forecast', '/accounting/intercompany']],
    ['Tài sản, chi phí, chủ sở hữu', ['/assets', '/capex', '/opening', '/strategy/feasibility', '/property-costs', '/production/energy', '/accounting/brand-fees', '/accounting/profit-share', '/owners']],
  ],
  HR: [
    ['Nhân sự', ['/ws/hr', '/hr', '/hr/headcount', '/hr/kpi', '/hr/labor-forecast', '/hr/key-roles', '/hr/checkpoint', '/hse']],
    ['Lương, thu nhập', ['/payroll', '/sc', '/me']],
  ],
  SYS: [
    ['Tài khoản, phân quyền', ['/admin', '/admin/users', '/admin/positions', '/admin/company', '/admin/config']],
    ['Dữ liệu, kiểm soát', ['/admin/audit', '/admin/pii-policy', '/privacy', '/security', '/audit-exceptions', '/licenses', '/automation']],
    ['Kết nối, vận hành', ['/admin/integrations', '/admin/integrations/health', '/admin/maintenance', '/admin/shadow-runs', '/admin/replication', '/admin/finops', '/announcements/speakers']],
    ['AI', ['/admin/ai', '/ai-approvals']],
  ],
};

/** Mục của một phân hệ chia theo nhóm con (bỏ nhóm rỗng sau khi lọc quyền). */
export function groupItems(m: NavModule): { label: string | null; items: NavItem[] }[] {
  const defs = NAV_GROUPS[m.key];
  if (!defs) return [{ label: null, items: m.items }];
  const used = new Set<string>();
  const out = defs.map(([label, hrefs]) => ({ label, items: hrefs.map((h) => m.items.find((i) => i.href === h)).filter((i): i is NavItem => !!i && !used.has(i.href) && (used.add(i.href), true)) }));
  const rest = m.items.filter((i) => !used.has(i.href));
  if (rest.length) out.push({ label: 'Khác', items: rest });
  const groups = out.filter((g) => g.items.length > 0);
  // Một nhóm duy nhất (tài khoản ít quyền) thì không cần tiêu đề nhóm
  return groups.length === 1 ? [{ label: null, items: groups[0].items }] : groups;
}
