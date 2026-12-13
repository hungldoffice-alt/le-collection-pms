import { fmtDate } from '@lc/shared';
export const STATUS_VI: Record<string, string> = { ACTIVE: 'Còn giá trị', USED: 'Đã dùng hết', VOID: 'Đã huỷ', EXPIRED: 'Hết hạn (đã ghi thu nhập)' };
export const SALE_METHODS = [['CASH', 'Tiền mặt'], ['CARD', 'Thẻ'], ['BANK_TRANSFER', 'Chuyển khoản'], ['VIETQR', 'VietQR'], ['EWALLET', 'Ví điện tử']] as const;
export const dmy = (s: string | null | undefined) => fmtDate(s);
