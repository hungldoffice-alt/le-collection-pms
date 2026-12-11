import type { UsaliDept } from './constants';

/**
 * Bộ phận phát sinh trên folio → bộ phận USALI 12 và tài khoản doanh thu theo Thông tư 99/2025/TT-BTC.
 * vatBp để trống = dùng VAT mặc định của cơ sở. Đồ uống có cồn và một số mặt hàng không được giảm thuế
 * thì đặt 1000 (10%). Phí phục vụ áp cho mọi bộ phận trừ khi serviceCharge=false.
 */
export interface DepartmentDef {
  name: string;
  usali: UsaliDept;
  revenueAccount: string;
  vatBp?: number;
  serviceCharge?: boolean;
}

export const DEPARTMENTS = {
  ROOM: { name: 'Tiền phòng', usali: 'ROOMS', revenueAccount: '5113' },
  EXTRA_BED: { name: 'Giường phụ', usali: 'ROOMS', revenueAccount: '5113' },
  EARLY_CHECKIN: { name: 'Nhận phòng sớm', usali: 'ROOMS', revenueAccount: '5113' },
  LATE_CHECKOUT: { name: 'Trả phòng muộn', usali: 'ROOMS', revenueAccount: '5113' },
  FB_FOOD: { name: 'Đồ ăn', usali: 'FB', revenueAccount: '5113' },
  FB_BEVERAGE: { name: 'Đồ uống', usali: 'FB', revenueAccount: '5113' },
  FB_ALCOHOL: { name: 'Đồ uống có cồn', usali: 'FB', revenueAccount: '5113', vatBp: 1000 },
  BANQUET: { name: 'Tiệc, MICE: đồ ăn, đồ uống', usali: 'FB', revenueAccount: '5113' },
  BANQUET_ALCOHOL: { name: 'Tiệc, MICE: bia, rượu', usali: 'FB', revenueAccount: '5113', vatBp: 1000 },
  FUNCTION_ROOM: { name: 'Thuê không gian sự kiện', usali: 'FB', revenueAccount: '5113' },
  BANQUET_AV: { name: 'Thiết bị âm thanh, hình ảnh', usali: 'FB', revenueAccount: '5113' },
  BANQUET_OTHER: { name: 'Trang trí, dịch vụ sự kiện khác', usali: 'FB', revenueAccount: '5113' },
  MINIBAR: { name: 'Minibar', usali: 'MINIBAR', revenueAccount: '5111' },
  SPA: { name: 'Spa, trị liệu', usali: 'SPA', revenueAccount: '5113' },
  LAUNDRY: { name: 'Giặt là', usali: 'OOD', revenueAccount: '5113' },
  TRANSFER: { name: 'Đưa đón', usali: 'OOD', revenueAccount: '5113' },
  TOUR: { name: 'Tour', usali: 'OOD', revenueAccount: '5113' },
  SHOP: { name: 'Cửa hàng', usali: 'OOD', revenueAccount: '5111' },
  DAMAGE: { name: 'Bồi thường hư hỏng', usali: 'MISC', revenueAccount: '711', vatBp: 0, serviceCharge: false },
  MISC: { name: 'Thu khác', usali: 'MISC', revenueAccount: '5113' },
  /** Bán phiếu quà tặng: chưa phải doanh thu (Có 3387), không VAT, không phí phục vụ; ghi doanh thu khi khách dùng phiếu */
  GIFT_VOUCHER: { name: 'Bán phiếu quà tặng', usali: 'NONOP', revenueAccount: '3387', vatBp: 0, serviceCharge: false },
  /** Phí huỷ, không đến: khoản bồi thường vi phạm hợp đồng, không chịu VAT (TT 219 điều 5), hạch toán thu nhập khác */
  CANCEL_FEE: { name: 'Phí huỷ, không đến', usali: 'ROOMS', revenueAccount: '711', vatBp: 0, serviceCharge: false },
} as const satisfies Record<string, DepartmentDef>;

export type DepartmentCode = keyof typeof DEPARTMENTS;
export const isDepartment = (c: string): c is DepartmentCode => Object.prototype.hasOwnProperty.call(DEPARTMENTS, c);

/** Bộ phận không phải doanh thu bán hàng (không vào báo cáo doanh thu, tờ khai VAT, hoá đơn điện tử) */
export const NON_REVENUE_DEPARTMENTS: readonly string[] = ['GIFT_VOUCHER'];
