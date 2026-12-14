/**
 * Chính sách che dữ liệu cá nhân (số CCCD, hộ chiếu, liên hệ của khách; giấy tờ, tài khoản ngân hàng của nhân viên).
 *
 * Đây là bản mô tả cho trang /admin/pii-policy: ai thấy đầy đủ, ai thấy bị che, ở màn hình nào.
 * Bản mô tả phải khớp với API (quy tắc thật nằm ở guard @Allow / @Perm / @Sensitive và các hàm che trong service):
 * - Hồ sơ khách GET guests/:id: vai trò Lễ tân, Quản lý, Kinh doanh; số giấy tờ luôn che, chỉ giữ 4 ký tự cuối;
 *   bấm xem đầy đủ cần FO.GUEST.PII + lý do, ghi nhật ký nhạy cảm guest.pii_access.
 * - Khai báo lưu trú (trang /residence, danh sách người ở trên đặt phòng): vai trò Lễ tân, Quản lý mở được; chỉ ai có
 *   FO.RESIDENCE mới thấy số đầy đủ (để khai báo công an, xuất file ghi nhật ký residence.export), người khác 4 ký tự cuối.
 * - Dữ liệu cá nhân /privacy: Quản lý, số giấy tờ che; xuất toàn bộ dữ liệu một khách cần FO.GUEST.EXPORT (privacy.export).
 * - Bằng chứng tranh chấp thẻ: Kế toán, Quản lý có CH.CHARGEBACK; số giấy tờ, điện thoại, email đều che.
 * - Hồ sơ nhân viên: danh sách không trả CCCD, ngân hàng, MST, BHXH; trang hồ sơ chi tiết (Quản lý, Kế toán, Nhân sự) chỉ
 *   hiện đầy đủ với HR.EMPLOYEE.PII (mỗi lần mở ghi nhật ký hr.employee.pii_view), người khác 4 ký tự cuối, địa chỉ ẩn.
 * - Tài khoản Chỉ xem, Kiểm toán độc lập: route @Sensitive bị chặn, không mở được các màn hình có giấy tờ.
 * Trong cơ sở dữ liệu số giấy tờ khách luôn mã hoá AES-256-GCM (PR [57]), tìm theo chỉ mục mù.
 */
import { roleDefaultPerms, type RoleCode } from './permissions';

export type PiiView = 'FULL' | 'REVEAL' | 'MASKED' | 'NONE';

export const PII_VIEW_LABEL: Record<PiiView, string> = {
  FULL: 'Thấy đầy đủ',
  REVEAL: 'Che, bấm xem đủ (ghi lý do)',
  MASKED: 'Chỉ 4 số cuối',
  NONE: 'Không mở được',
};

export interface PiiSurface {
  key: string;
  /** Màn hình */
  screen: string;
  href: string;
  /** Dữ liệu cá nhân hiện ở màn hình này */
  data: string;
  /** Vai trò mở được màn hình (ADMIN luôn mở được) */
  roles: RoleCode[];
  /** Quyền chi tiết cần thêm để mở màn hình (không có = chỉ cần vai trò) */
  openPerm?: string;
  /** Cách hiện khi mở được */
  base: Exclude<PiiView, 'NONE' | 'REVEAL'>;
  /** Có quyền này thì thấy đầy đủ luôn (MASKED -> FULL) */
  fullPerm?: string;
  /** Có quyền này thì được bấm xem đầy đủ (MASKED -> REVEAL) */
  revealPerm?: string;
  /** Quyền xuất file có dữ liệu đầy đủ, và tên nhật ký ghi lại */
  exportPerm?: string;
  audit?: string;
  why: string;
}

export const PII_SURFACES: PiiSurface[] = [
  {
    key: 'guest-profile',
    screen: 'Hồ sơ khách',
    href: '/guests',
    data: 'Số CCCD, hộ chiếu; điện thoại, email khi bấm xem',
    roles: ['FRONT_OFFICE', 'MANAGER', 'SALES'],
    base: 'MASKED',
    revealPerm: 'FO.GUEST.PII',
    audit: 'guest.pii_access',
    why: 'Hồ sơ khách mở hằng ngày nên luôn che. Người có quyền bấm "Xem đầy đủ", nhập lý do, mỗi lần xem ghi nhật ký nhạy cảm.',
  },
  {
    key: 'guest-list',
    screen: 'Danh sách khách, tìm hồ sơ trùng',
    href: '/guests',
    data: 'Điện thoại, email (không hiện số giấy tờ)',
    roles: ['FRONT_OFFICE', 'MANAGER', 'SALES'],
    base: 'MASKED',
    why: 'Danh sách chỉ để tìm khách: điện thoại giữ 3 số cuối, email giữ chữ đầu và tên miền.',
  },
  {
    key: 'residence',
    screen: 'Khai báo lưu trú, người ở trên đặt phòng',
    href: '/residence',
    data: 'Họ tên, ngày sinh, số CCCD, hộ chiếu, thị thực của từng người ở',
    roles: ['FRONT_OFFICE', 'MANAGER'],
    base: 'MASKED',
    fullPerm: 'FO.RESIDENCE',
    exportPerm: 'FO.RESIDENCE',
    audit: 'residence.export',
    why: 'Chỉ người được giao khai báo công an thấy số đầy đủ để đối chiếu, xuất file (mỗi lần xuất ghi nhật ký). Người khác mở được danh sách nhưng chỉ thấy 4 số cuối; lưu lại danh sách không làm mất số thật.',
  },
  {
    key: 'privacy',
    screen: 'Dữ liệu cá nhân (yêu cầu của khách)',
    href: '/privacy',
    data: 'Số giấy tờ, điện thoại, email',
    roles: ['MANAGER'],
    base: 'MASKED',
    exportPerm: 'FO.GUEST.EXPORT',
    audit: 'privacy.export',
    why: 'Trang xử lý yêu cầu xem, xoá dữ liệu: tìm khách thì che, xuất toàn bộ dữ liệu một khách cần quyền riêng và ghi nhật ký.',
  },
  {
    key: 'chargeback',
    screen: 'Bằng chứng tranh chấp thẻ',
    href: '/reservations',
    data: 'Số giấy tờ, điện thoại, email của khách',
    roles: ['ACCOUNTANT', 'MANAGER'],
    openPerm: 'CH.CHARGEBACK',
    base: 'MASKED',
    why: 'Hồ sơ gửi ngân hàng chỉ cần chứng minh đã kiểm tra giấy tờ, không cần số đầy đủ.',
  },
  {
    key: 'employee',
    screen: 'Hồ sơ nhân viên',
    href: '/hr',
    data: 'CCCD, ngày cấp, địa chỉ, mã số thuế, số BHXH, tài khoản ngân hàng, người phụ thuộc',
    roles: ['MANAGER', 'ACCOUNTANT', 'HR'],
    base: 'MASKED',
    fullPerm: 'HR.EMPLOYEE.PII',
    audit: 'hr.employee.pii_view',
    why: 'Danh sách nhân viên không trả các trường này. Hồ sơ chi tiết chỉ hiện đầy đủ cho nhân sự được cấp quyền (làm hợp đồng, thuế, BHXH), mỗi lần mở ghi nhật ký; người khác thấy 4 số cuối, địa chỉ ẩn.',
  },
];

/** Nơi số giấy tờ được nhập hoặc lưu, không phải nơi xem lại */
export const PII_STORAGE_RULES: { title: string; text: string }[] = [
  { title: 'Lưu trong máy chủ', text: 'Số CCCD, hộ chiếu của khách và người ở cùng được mã hoá AES-256-GCM trước khi ghi vào cơ sở dữ liệu. Khoá mã hoá nằm riêng trong cấu hình máy chủ, không nằm trong bản sao lưu dữ liệu.' },
  { title: 'Tìm khách theo số giấy tờ', text: 'Tìm bằng dấu vân tay một chiều của số giấy tờ (chỉ mục mù), không cần giải mã cả bảng.' },
  { title: 'Che mặc định', text: 'Màn hình nào không bắt buộc cần số đầy đủ thì chỉ hiện 4 ký tự cuối, ví dụ ••••••••1234.' },
  { title: 'Quét giấy tờ', text: 'Đọc QR, MRZ ngay trên máy lễ tân; chỉ gửi ảnh cho AI khi máy không đọc được và cơ sở đã bật AI. Kết quả quét điền thẳng vào ô nhập, không lưu ảnh.' },
  { title: 'Khách tự nhận phòng trước', text: 'Khách tự nhập số giấy tờ trên trang của mình. Sau khi gửi, trang không hiện lại số đầy đủ.' },
  { title: 'Ẩn danh', text: 'Hết thời hạn lưu trữ, hồ sơ khách được ẩn danh: xoá số giấy tờ, liên hệ, ngày sinh, địa chỉ.' },
  { title: 'Tài khoản Chỉ xem, Kiểm toán độc lập', text: 'Không mở được màn hình có giấy tờ khách hay hồ sơ nhân viên, kể cả khi xem báo cáo.' },
];

export interface PiiAccessCell {
  surface: string;
  view: PiiView;
  /** Được xuất file đầy đủ */
  canExport: boolean;
}

/**
 * Cách một chức danh (hoặc tài khoản gán vai trò trực tiếp) thấy dữ liệu cá nhân ở từng màn hình.
 * roles = vai trò hệ thống của chức danh; perms = quyền chi tiết đã mở rộng. ADMIN thấy hết.
 */
export function piiAccess(roles: readonly string[], perms: readonly string[]): PiiAccessCell[] {
  const admin = roles.includes('ADMIN');
  const has = (c?: string) => !!c && (admin || perms.includes(c));
  return PII_SURFACES.map((s) => {
    const opens = admin || (s.roles.some((r) => roles.includes(r)) && (!s.openPerm || has(s.openPerm)));
    if (!opens) return { surface: s.key, view: 'NONE', canExport: false };
    const view: PiiView = s.base === 'MASKED' && has(s.fullPerm) ? 'FULL' : s.base === 'MASKED' && has(s.revealPerm) ? 'REVEAL' : s.base;
    return { surface: s.key, view, canExport: has(s.exportPerm) };
  });
}

/** Tài khoản gán vai trò trực tiếp (không qua chức danh): quyền = quyền mặc định của vai trò */
export const piiAccessForRole = (role: RoleCode) => piiAccess([role], roleDefaultPerms(role));

/** Mức thấy giấy tờ khách cao nhất (để xếp nhóm): FULL > REVEAL > MASKED > NONE */
export function guestIdLevel(cells: PiiAccessCell[]): PiiView {
  const ids = cells.filter((c) => c.surface === 'guest-profile' || c.surface === 'residence' || c.surface === 'privacy' || c.surface === 'chargeback');
  for (const v of ['FULL', 'REVEAL', 'MASKED'] as const) if (ids.some((c) => c.view === v)) return v;
  return 'NONE';
}

/** Che số giấy tờ, số tài khoản: chỉ giữ 4 ký tự cuối (••••••••1234) */
export const maskIdNumber = (v: string | null | undefined): string | null => (v ? '•'.repeat(Math.max(0, v.length - 4)) + v.slice(-4) : null);
/** Giá trị gửi lên còn dấu che (người dùng không sửa ô đang bị che): không được ghi đè số thật bằng chuỗi này */
export const isMaskedIdNumber = (v: string | null | undefined): v is string => !!v && v.includes('•');
