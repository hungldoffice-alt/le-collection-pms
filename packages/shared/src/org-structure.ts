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
