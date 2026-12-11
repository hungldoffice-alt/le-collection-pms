export const STATUS_VI: Record<string, string> = { ACTIVE: 'Còn giá trị', USED: 'Đã dùng hết', VOID: 'Đã huỷ' };
export const SALE_METHODS = [['CASH', 'Tiền mặt'], ['CARD', 'Thẻ'], ['BANK_TRANSFER', 'Chuyển khoản'], ['VIETQR', 'VietQR'], ['EWALLET', 'Ví điện tử']] as const;
export const dmy = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
