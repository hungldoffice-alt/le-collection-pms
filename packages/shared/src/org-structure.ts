/**
 * Cơ cấu tổ chức Nhân sự (14/12/2026, yêu cầu anh HungLD):
 * - Khối văn phòng điều hành tại tổng công ty: các phòng ban HQ_*, cấp Ban điều hành / Trưởng phòng / Nhân viên.
 * - Tại mỗi khách sạn, cơ sở: chỉ ba cấp vị trí là Quản lý cơ sở, Phụ trách bộ phận và Nhân viên.
 *
 * Đây là cơ cấu hồ sơ nhân sự (ai thuộc đâu, cấp nào). Không thay đổi chức danh phân quyền (positions):
 * quyền phần mềm vẫn gán riêng ở Quản trị > Chức danh như trước.
 * Mã bộ phận cơ sở giữ nguyên (FO, HK, FB…) vì định biên, chia SC theo giờ, dự báo nhân lực, HSE đang dùng.
 */

export type OrgUnit = 'HQ' | 'PROPERTY';
export type OrgLevel = 'EXECUTIVE' | 'MANAGER' | 'HEAD' | 'STAFF';

export interface OrgDept { code: string; name: string }

/** Phòng ban khối văn phòng điều hành (tổng công ty) */
export const HQ_DEPARTMENTS: readonly OrgDept[] = [
  { code: 'HQ_BOD', name: 'Ban Tổng giám đốc' },
  { code: 'HQ_FIN', name: 'Phòng Tài chính – Kế toán' },
  { code: 'HQ_HR', name: 'Phòng Nhân sự – Hành chính' },
  { code: 'HQ_SM', name: 'Phòng Kinh doanh – Marketing' },
  { code: 'HQ_OPS', name: 'Phòng Vận hành – Chất lượng' },
  { code: 'HQ_PUR', name: 'Phòng Mua hàng' },
  { code: 'HQ_IT', name: 'Phòng Công nghệ thông tin' },
];

/** Bộ phận tại khách sạn, cơ sở. MGMT = ban quản lý cơ sở (nơi đặt Quản lý cơ sở). */
export const PROPERTY_DEPARTMENTS: readonly OrgDept[] = [
  { code: 'MGMT', name: 'Ban quản lý cơ sở' },
  { code: 'FO', name: 'Lễ tân' },
  { code: 'HK', name: 'Buồng phòng' },
  { code: 'FB', name: 'Nhà hàng, bar' },
  { code: 'KITCHEN', name: 'Bếp' },
  { code: 'SPA', name: 'Spa' },
  { code: 'ENG', name: 'Kỹ thuật' },
  { code: 'SEC', name: 'Bảo vệ' },
  { code: 'LAUNDRY', name: 'Xưởng giặt' },
  { code: 'PLANT', name: 'Xưởng nước' },
  { code: 'ADMIN', name: 'Hành chính, kế toán cơ sở' },
];

export const ORG_LEVEL_LABEL: Record<OrgLevel, string> = {
  EXECUTIVE: 'Ban điều hành',
  MANAGER: 'Quản lý cơ sở',
  HEAD: 'Phụ trách bộ phận',
  STAFF: 'Nhân viên',
};

/** Cấp được dùng theo khối. Văn phòng điều hành: Ban điều hành / Trưởng phòng / Nhân viên. Cơ sở: Quản lý / Phụ trách bộ phận / Nhân viên. */
export const LEVELS_BY_UNIT: Record<OrgUnit, readonly OrgLevel[]> = {
  HQ: ['EXECUTIVE', 'HEAD', 'STAFF'],
  PROPERTY: ['MANAGER', 'HEAD', 'STAFF'],
};

/** Tên cấp theo khối (ở văn phòng điều hành, HEAD gọi là Trưởng phòng) */
export const levelLabel = (unit: OrgUnit, level: OrgLevel) => (unit === 'HQ' && level === 'HEAD' ? 'Trưởng phòng' : ORG_LEVEL_LABEL[level]);

export const isHqDept = (code: string) => HQ_DEPARTMENTS.some((d) => d.code === code);
export const deptsOf = (unit: OrgUnit) => (unit === 'HQ' ? HQ_DEPARTMENTS : PROPERTY_DEPARTMENTS);

/** Tên bộ phận / phòng ban; mã cũ không có trong danh sách thì trả lại nguyên mã */
export function deptName(code: string): string {
  return [...HQ_DEPARTMENTS, ...PROPERTY_DEPARTMENTS].find((d) => d.code === code)?.name ?? code;
}

/** Kiểm tra tổ hợp khối, cấp, bộ phận. Trả về lỗi tiếng Việt hoặc null. */
export function validateOrg(unit: OrgUnit, level: OrgLevel, department: string): string | null {
  if (!LEVELS_BY_UNIT[unit].includes(level)) return `${unit === 'HQ' ? 'Văn phòng điều hành' : 'Cơ sở'} không có cấp ${ORG_LEVEL_LABEL[level]}`;
  if (!deptsOf(unit).some((d) => d.code === department)) return unit === 'HQ' ? 'Chọn phòng ban của văn phòng điều hành' : 'Chọn bộ phận của cơ sở';
  if (unit === 'PROPERTY' && level === 'MANAGER' && department !== 'MGMT') return 'Quản lý cơ sở thuộc Ban quản lý cơ sở';
  if (unit === 'PROPERTY' && level !== 'MANAGER' && department === 'MGMT') return 'Ban quản lý cơ sở chỉ có vị trí Quản lý cơ sở';
  if (unit === 'HQ' && level === 'EXECUTIVE' && department !== 'HQ_BOD') return 'Ban điều hành thuộc Ban Tổng giám đốc';
  return null;
}

/** Chức danh chuẩn theo cấp và bộ phận, dùng khi người nhập không ghi chức danh riêng */
export function standardTitle(unit: OrgUnit, level: OrgLevel, department: string): string {
  const name = deptName(department);
  if (unit === 'PROPERTY') {
    if (level === 'MANAGER') return 'Quản lý cơ sở';
    return `${level === 'HEAD' ? 'Phụ trách' : 'Nhân viên'} ${name.toLowerCase()}`;
  }
  if (level === 'EXECUTIVE') return 'Ban điều hành';
  const short = name.replace(/^Phòng /, '').replace(/^Ban /, '');
  return level === 'HEAD' ? `Trưởng phòng ${short}` : `Nhân viên ${short}`;
}

/**
 * Đoán cấp từ chức danh cũ (dữ liệu nhập tự do trước 14/12). Migration dùng cùng quy tắc bằng SQL.
 * Quản lý, giám đốc, GM → MANAGER; trưởng, phó, phụ trách, giám sát, bếp trưởng, tổ trưởng → HEAD; còn lại STAFF.
 */
export function inferLevel(position: string): Exclude<OrgLevel, 'EXECUTIVE'> {
  const p = position.toLowerCase();
  if (/(quản lý|giám đốc|\bgm\b|general manager|manager)/.test(p) && !/(phó|trợ lý|assistant)/.test(p)) return 'MANAGER';
  if (/(trưởng|phó|phụ trách|giám sát|supervisor|\bhead\b|chief|leader)/.test(p)) return 'HEAD';
  return 'STAFF';
}

/**
 * 15/12: đoán khối, cấp, bộ phận từ chức vụ và đơn vị ghi trong bảng lương / bảng công của công ty.
 * Đơn vị "CÔNG TY" (văn phòng) → khối văn phòng điều hành. Trả null khi không đoán được bộ phận (giữ nguyên hồ sơ).
 */
export function guessOrg(position: string, unit: string): { unit: OrgUnit; level: OrgLevel; department: string } | null {
  const p = position.toLowerCase().normalize('NFC').trim();
  const u = unit.toLowerCase().normalize('NFC').trim();
  if (!p) return null;
  if (/^(công ty|cong ty|văn phòng|tổng công ty)/.test(u)) {
    if (/(tổng giám đốc|giám đốc|\bceo\b|chủ tịch|ban điều hành)/.test(p) && !/(trợ lý|phó phòng)/.test(p)) return { unit: 'HQ', level: 'EXECUTIVE', department: 'HQ_BOD' };
    const dept = /(kinh doanh|marketing|sales|bán hàng)/.test(p) ? 'HQ_SM'
      : /(kế toán|tài chính|thủ quỹ)/.test(p) ? 'HQ_FIN'
      : /(nhân sự|hành chính)/.test(p) ? 'HQ_HR'
      : /(mua hàng|thu mua)/.test(p) ? 'HQ_PUR'
      : /(công nghệ|\bit\b)/.test(p) ? 'HQ_IT'
      : /(vận hành|chất lượng)/.test(p) ? 'HQ_OPS'
      : null;
    if (!dept) return null;
    return { unit: 'HQ', level: /(trưởng phòng|giám đốc)/.test(p) ? 'HEAD' : 'STAFF', department: dept };
  }
  // "Quản lý Le Garden Resort", "Quản lý Le Harmony Spa": quản lý cơ sở
  if (/^quản lý\s+le\b/.test(p)) return { unit: 'PROPERTY', level: 'MANAGER', department: 'MGMT' };
  const dept = /(lễ tân|host|front)/.test(p) ? 'FO'
    : /(bếp|bep|kitchen)/.test(p) ? 'KITCHEN'
    : /(hồ bơi|cây xanh|kỹ thuật|ky thuat|bảo trì)/.test(p) ? 'ENG'
    : /(buồng|\bhk\b|tạp vụ|quản gia|housekeep)/.test(p) ? 'HK'
    : /(spa|massage|ktv)/.test(p) ? 'SPA'
    : /(bảo vệ)/.test(p) ? 'SEC'
    : /(nhà hàng|phục vụ|bar|pha chế)/.test(p) ? 'FB'
    : /(kế toán|thu ngân|hành chính)/.test(p) ? 'ADMIN'
    : null;
  if (!dept) return null;
  return { unit: 'PROPERTY', level: /^(quản lý|trưởng|phụ trách|giám sát|tổ trưởng)/.test(p) ? 'HEAD' : 'STAFF', department: dept };
}
