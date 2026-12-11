import type { AllocationBasis, AssetKind, AssetStatus } from '@/lib/api';

export const KIND_VI: Record<AssetKind, string> = { FIXED_TANGIBLE: 'TSCĐ hữu hình', FIXED_INTANGIBLE: 'TSCĐ vô hình', TOOL: 'Công cụ dụng cụ', PREPAID: 'Chi phí trả trước' };
export const STATUS_VI: Record<AssetStatus, string> = { ACTIVE: 'Đang khấu hao', FULLY_DEPRECIATED: 'Hết khấu hao', DISPOSED: 'Đã thanh lý' };
export const SOURCE_VI: Record<string, string> = { OPENING: 'Đưa vào sổ đầu kỳ (không ghi sổ)', STOCK: 'Xuất từ kho (phiếu xuất đã ghi 242)', CASH: 'Mua trả tiền mặt (Có 1111)', BANK: 'Mua chuyển khoản (Có 1121)', PAYABLE: 'Mua ghi nợ nhà cung cấp (Có 331)' };
export const BASIS_VI: Record<AllocationBasis, string> = { FIXED: 'Tỷ lệ cố định', ROOMS: 'Theo số phòng', REVENUE: 'Theo doanh thu thuần trong kỳ' };
/** TK chi phí mặc định theo loại tài sản */
export const DEFAULT_EXPENSE: Record<AssetKind, string> = { FIXED_TANGIBLE: '6424', FIXED_INTANGIBLE: '6424', TOOL: '6423', PREPAID: '6427' };
export const DEPTS: [string, string][] = [['ROOMS', 'Buồng phòng'], ['FB', 'F&B'], ['SPA', 'Spa'], ['AG', 'Hành chính'], ['SM', 'Kinh doanh'], ['POM', 'Bảo trì'], ['EWW', 'Điện nước']];
