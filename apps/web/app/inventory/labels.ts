import { BUDGET_DEPTS, BUDGET_DEPT_LABEL } from '@lc/shared';
import type { StockDocType } from '@/lib/api';

export const GROUP_VI: Record<string, string> = { BEVERAGE: 'Đồ uống', FOOD: 'Thực phẩm', AMENITY: 'Đồ dùng phòng', MINIBAR: 'Minibar', SPA: 'Spa', CLEANING: 'Hoá chất, giặt là', ENGINEERING: 'Kỹ thuật', OFFICE: 'Văn phòng', OTHER: 'Khác' };
export const DOC_VI: Record<StockDocType, string> = { RECEIPT: 'Nhập kho', ISSUE: 'Xuất dùng', TRANSFER: 'Chuyển kho', COUNT: 'Kiểm kê' };
/** Phase 113: bộ phận chịu ngân sách mua hàng (danh sách chung với máy chủ) */
export const DEPTS: [string, string][] = BUDGET_DEPTS.map((d) => [d, BUDGET_DEPT_LABEL[d]]);
