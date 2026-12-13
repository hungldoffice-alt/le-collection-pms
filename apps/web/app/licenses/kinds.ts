import { DIGITAL_ASSET_LABEL } from '@lc/shared';

/** Loại giấy tờ theo dõi hạn (Phase 47) và tài sản số của công ty (Phase 95) */
export const KIND: Record<string, string> = {
  FIRE_SAFETY: 'PCCC', SECURITY_ORDER: 'An ninh trật tự', FOOD_HYGIENE: 'An toàn thực phẩm', WATER_QUALITY: 'Chất lượng nước',
  BUSINESS_LICENSE: 'Giấy phép kinh doanh, lưu trú', INSURANCE: 'Bảo hiểm', MAINTENANCE_CONTRACT: 'Hợp đồng bảo trì', OTHER: 'Khác',
  BOTTLED_WATER_CONFORMITY: 'Công bố hợp quy nước đóng chai',
  ...DIGITAL_ASSET_LABEL,
};

/** Vai trò phụ trách gia hạn tài sản số */
export const OWNER_ROLE: Record<string, string> = { ADMIN: 'Quản trị hệ thống', MANAGER: 'Quản lý', ACCOUNTANT: 'Kế toán', SALES: 'Kinh doanh' };
