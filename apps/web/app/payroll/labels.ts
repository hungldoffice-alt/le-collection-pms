import type { PayrollStatus } from '@/lib/api';

export const STATUS_VI: Record<PayrollStatus, string> = { DRAFT: 'Nháp', APPROVED: 'Đã duyệt, chưa chi', PAID: 'Đã chi lương', CANCELLED: 'Đã huỷ' };
export const PIT_VI = { PROGRESSIVE: 'Lũy tiến', FLAT10: 'Khấu trừ 10%', NONE: 'Không khấu trừ' } as const;
export const DEPT_VI: Record<string, string> = { FO: 'Lễ tân', HK: 'Buồng phòng', FB: 'Nhà hàng, bar', KITCHEN: 'Bếp', SPA: 'Spa', ENG: 'Kỹ thuật', SEC: 'Bảo vệ', LAUNDRY: 'Xưởng giặt', PLANT: 'Xưởng nước', ADMIN: 'Văn phòng' };
export const pctBp = (bp: number) => `${(bp / 100).toLocaleString('vi-VN')}%`;
