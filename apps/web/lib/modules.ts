import { Armchair, Coffee, LayoutDashboard, Coins, History, Building, CalendarPlus, ClipboardPlus, FilePlus2, Footprints, PackagePlus, Plane, BarChart3, BedDouble, BookOpen, Briefcase, CalendarRange, ClipboardList, ConciergeBell, DoorOpen, FileSpreadsheet, Flower2, Gift, HandCoins, IdCard, KeyRound, Landmark, MessageSquareText, MoonStar, Package, Palette, PartyPopper, ReceiptText, Send, Settings, ShieldCheck, Sparkles, Tag, UserRound, Users, UsersRound, UtensilsCrossed, Wallet, type LucideIcon, ChefHat } from 'lucide-react';
import type { Me } from './api';

type Role = 'ADMIN' | 'MANAGER' | 'FRONT_OFFICE' | 'ACCOUNTANT' | 'HOUSEKEEPING' | 'SPA' | 'FNB' | 'SALES' | 'STOREKEEPER' | 'HR' | 'VIEWER';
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
  description: string;
  items: NavItem[];
}

const FO: Role = 'FRONT_OFFICE', MG: Role = 'MANAGER', AC: Role = 'ACCOUNTANT', HK: Role = 'HOUSEKEEPING', SPA: Role = 'SPA', FNB: Role = 'FNB', SA: Role = 'SALES', ST: Role = 'STOREKEEPER', HR: Role = 'HR', VW: Role = 'VIEWER';

/**
 * Phân hệ theo cách Opera / Smile / ezCloud chia: Lễ tân (FO), Buồng phòng (HK), Kinh doanh (S&M), POS, Back Office, Nhân sự, Hệ thống.
 * Một trang có thể nằm ở hai phân hệ (vd Tình trạng phòng ở Lễ tân và Buồng phòng).
 */
export const NAV_MODULES: NavModule[] = [
  {
    key: 'FO',
    label: 'Lễ tân',
    short: 'Lễ tân',
    icon: ConciergeBell,
    description: 'Đặt phòng, nhận trả phòng, thu ngân, khách hàng, kiểm toán đêm',
    items: [
      { href: '/ws/fo', label: 'Trang chủ', icon: LayoutDashboard, roles: [FO, MG, VW] },
      { href: '/front-desk', label: 'Quầy lễ tân', icon: ConciergeBell, roles: [FO, MG, AC] },
      { href: '/tape-chart', label: 'Lịch phòng', icon: CalendarRange, roles: [FO, MG, HK, AC, SA, VW] },
      { href: '/reservations', label: 'Đặt phòng', icon: ClipboardList, roles: [FO, MG, SA, AC, VW] },
      { href: '/guests', label: 'Khách hàng', icon: Users, roles: [FO, MG, SA] },
      { href: '/hotel-status', label: 'Sơ đồ phòng', icon: DoorOpen, roles: [FO, MG, HK, VW] },
      { href: '/ws/cashier', label: 'Thu ngân', icon: Coins, roles: [FO, MG, AC] },
      { href: '/night-audit', label: 'Kiểm toán đêm', icon: MoonStar, roles: [FO, AC, MG] },
      { href: '/requests', label: 'Yêu cầu khách', icon: MessageSquareText, roles: [FO, MG, HK, FNB, SPA] },
      { href: '/messages', label: 'Tin nhắn khách', icon: Send, roles: [FO, MG, SA] },
      { href: '/guest-services', label: 'Dịch vụ, thất lạc', icon: Gift, roles: [FO, MG, HK] },
      { href: '/residence', label: 'Khai báo lưu trú', icon: BedDouble, roles: [FO, MG] },
    ],
  },
  {
    key: 'HK',
    label: 'Buồng phòng',
    short: 'Buồng',
    icon: Sparkles,
    description: 'Trạng thái phòng, phân công dọn, phòng hỏng, đồ thất lạc',
    items: [
      { href: '/ws/hk', label: 'Trang chủ', icon: LayoutDashboard, roles: [HK, FO, MG] },
      { href: '/hk', label: 'Buồng phòng', icon: Sparkles, roles: [HK, FO, MG] },
      { href: '/hotel-status', label: 'Sơ đồ phòng', icon: DoorOpen, roles: [FO, MG, HK, VW] },
      { href: '/guest-services', label: 'Đồ thất lạc', icon: Gift, roles: [FO, MG, HK] },
    ],
  },
  {
    key: 'SM',
    label: 'Kinh doanh',
    short: 'Kinh doanh',
    icon: Briefcase,
    description: 'Đại lý, hợp đồng, allotment, giá và gói, sự kiện MICE, báo cáo',
    items: [
      { href: '/ws/sm', label: 'Trang chủ', icon: LayoutDashboard, roles: [SA, MG, VW] },
      { href: '/sales', label: 'Đại lý, hợp đồng', icon: Briefcase, roles: [SA, MG, AC, FO] },
      { href: '/rates', label: 'Giá, gói, dịch vụ', icon: Tag, roles: [SA, MG, FO, AC, HK] },
      { href: '/revenue', label: 'Lịch giá, giới hạn bán', icon: CalendarRange, roles: [SA, MG, FO, AC] },
      { href: '/mice', label: 'Sự kiện MICE', icon: PartyPopper, roles: [SA, MG, FO, AC, FNB, HK] },
      { href: '/dashboard', label: 'Báo cáo kinh doanh', icon: BarChart3, roles: [MG, SA, AC, FO, VW] },
    ],
  },
  {
    key: 'POS',
    label: 'Nhà hàng, spa',
    short: 'POS',
    icon: UtensilsCrossed,
    description: 'Gọi món, thanh toán, ca thu ngân, lịch spa',
    items: [
      { href: '/ws/pos', label: 'Trang chủ', icon: LayoutDashboard, roles: [FNB, SPA, MG] },
      { href: '/fnb', label: 'Nhà hàng, bar', icon: UtensilsCrossed, roles: [FNB, MG, FO, AC] },
      { href: '/breakfast', label: 'Soát ăn sáng', icon: Coffee, roles: [FNB, FO, MG] },
      { href: '/kitchen', label: 'Màn hình bếp, bar', icon: ChefHat, roles: [FNB, MG] },
      { href: '/spa', label: 'Spa', icon: Flower2, roles: [SPA, MG, FO] },
      { href: '/gift-vouchers', label: 'Phiếu quà tặng', icon: Gift, roles: [FNB, SPA, FO, MG, AC] },
    ],
  },
  {
    key: 'BO',
    label: 'Kế toán, kho',
    short: 'Kế toán',
    icon: BookOpen,
    description: 'Sổ cái, công nợ, hoá đơn, kho, mua hàng, tài sản, báo cáo tài chính',
    items: [
      { href: '/ws/bo', label: 'Trang chủ', icon: LayoutDashboard, roles: [AC, MG, ST] },
      { href: '/accounting', label: 'Kế toán', icon: BookOpen, roles: [AC, MG, VW] },
      { href: '/ar', label: 'Công nợ phải thu', icon: Landmark, roles: [AC, MG, SA] },
      { href: '/invoices', label: 'Hoá đơn điện tử', icon: ReceiptText, roles: [AC, MG, FO] },
      { href: '/inventory', label: 'Kho, mua hàng', icon: Package, roles: [ST, AC, MG, FNB, HK, SPA, FO, SA] },
      { href: '/assets', label: 'Tài sản', icon: Armchair, roles: [AC, MG] },
      { href: '/reports', label: 'Trung tâm báo cáo', icon: FileSpreadsheet, roles: [AC, MG, VW, SA, FO] },
    ],
  },
  {
    key: 'HR',
    label: 'Nhân sự, lương',
    short: 'Nhân sự',
    icon: IdCard,
    description: 'Hồ sơ, ca, chấm công, nghỉ phép, quỹ SC, bảng lương',
    items: [
      { href: '/ws/hr', label: 'Trang chủ', icon: LayoutDashboard, roles: [HR, MG] },
      { href: '/hr', label: 'Nhân sự', icon: IdCard, roles: [HR, MG, AC, VW] },
      { href: '/payroll', label: 'Bảng lương', icon: Wallet, roles: [HR, MG, AC] },
      { href: '/sc', label: 'Quỹ phí phục vụ', icon: HandCoins, roles: [MG, AC, HR] },
      { href: '/me', label: 'Của tôi', icon: UserRound, roles: 'ALL' },
    ],
  },
  {
    key: 'SYS',
    label: 'Hệ thống',
    short: 'Hệ thống',
    icon: Settings,
    description: 'Tài khoản, phân quyền, cấu hình phòng, nhật ký hệ thống, dữ liệu cá nhân',
    items: [
      { href: '/admin/users', label: 'Tài khoản', icon: UsersRound, perm: 'SYS.USER' },
      { href: '/admin/positions', label: 'Chức danh, phân quyền', icon: KeyRound, perm: 'SYS.USER' },
      { href: '/admin/config', label: 'Cấu hình phòng', icon: Building, roles: [MG] },
      { href: '/admin/audit', label: 'Nhật ký hệ thống', icon: History, roles: [MG] },
      { href: '/privacy', label: 'Dữ liệu khách', icon: ShieldCheck, roles: [MG] },
      { href: '/styleguide', label: 'Giao diện', icon: Palette, roles: [] },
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
  { slug: 'bo', nav: 'BO', title: 'Kế toán, kho', description: 'Công nợ, mua hàng, kỳ kế toán và hoá đơn cần xử lý.' },
  { slug: 'hr', nav: 'HR', title: 'Nhân sự', description: 'Chấm công, nghỉ phép, hợp đồng và bảng công.' },
];

/** Nút "+ Mới" trên thanh trên: tạo nhanh chứng từ hay dùng, lọc theo vai trò như menu */
export const QUICK_CREATE: NavItem[] = [
  { href: '/reservations/new', label: 'Đặt phòng mới', icon: CalendarPlus, roles: [FO, MG, SA] },
  { href: '/reservations/new?walkIn=1', label: 'Khách vãng lai', icon: Footprints, roles: [FO, MG] },
  { href: '/fnb', label: 'Mở bàn, gọi món', icon: UtensilsCrossed, roles: [FNB, MG, FO] },
  { href: '/spa', label: 'Lịch hẹn spa', icon: Flower2, roles: [SPA, MG, FO] },
  { href: '/inventory?tab=requests', label: 'Yêu cầu mua hàng', icon: ClipboardPlus, roles: [ST, MG, FNB, HK, SPA, FO, AC] },
  { href: '/inventory?tab=docs', label: 'Phiếu nhập, xuất kho', icon: PackagePlus, roles: [ST, AC] },
  { href: '/accounting?tab=journal', label: 'Chứng từ kế toán', icon: FilePlus2, roles: [AC] },
  { href: '/me', label: 'Đơn nghỉ phép', icon: Plane, roles: 'ALL' },
];

/** Tài khoản xem được mục menu không (chỉ để gọn menu; máy chủ vẫn kiểm quyền) */
export function canSee(me: Pick<Me, 'roles' | 'perms'> | null, item: NavItem): boolean {
  if (!me) return false;
  if (me.roles.some((r) => r.role === 'ADMIN')) return true;
  if (item.roles === 'ALL') return true;
  if (item.roles?.some((role) => me.roles.some((r) => r.role === role))) return true;
  if (item.perm && me.perms?.some((p) => p.codes.includes(item.perm!))) return true;
  return false;
}

export function visibleModules(me: Pick<Me, 'roles' | 'perms'> | null): NavModule[] {
  return NAV_MODULES.map((m) => ({ ...m, items: m.items.filter((i) => canSee(me, i)) })).filter((m) => m.items.length > 0);
}

export const isActive = (path: string, href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));

/** Phân hệ của trang đang mở: ưu tiên phân hệ đã chọn gần nhất nếu trang nằm ở nhiều phân hệ */
export function activeModule(mods: NavModule[], path: string, preferred?: string | null) {
  const hits = mods.filter((m) => m.items.some((i) => isActive(path, i.href)));
  return hits.find((m) => m.key === preferred) ?? hits[0] ?? null;
}
