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
  /** Phase 55: phụ thu nâng hạng phòng khách nhận qua lời mời; chỉ hệ thống ghi khi khách / lễ tân nhận */
  ROOM_UPGRADE: { name: 'Nâng hạng phòng', usali: 'ROOMS', revenueAccount: '5113' },
  /**
   * Phòng giữ cho đại lý không dùng (mua đứt) hoặc thiếu cam kết: quyết toán theo hợp đồng cuối kỳ, có VAT và hoá đơn (anh HungLD chốt 26/12).
   * Không tách phí phục vụ vì không có khách ở. Tách khỏi ROOM để không lẫn vào giá phòng bình quân. Chỉ hệ thống ghi khi chốt kỳ.
   */
  ROOM_UNUSED: { name: 'Phòng giữ theo hợp đồng không sử dụng', usali: 'ROOMS', revenueAccount: '5113', serviceCharge: false },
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
  /**
   * Chênh lệch tỷ giá (Phase 34): khép số dư lẻ giữa tỷ giá OTA / ngày đặt và tỷ giá ngân hàng thanh toán.
   * Số dương (khách trả thừa) = lãi tỷ giá Có 515; số âm (khách trả thiếu) ghi vào 635 (Nợ 635 / Có 131).
   * Không VAT, không phí phục vụ, không lập hoá đơn. Chỉ hệ thống ghi (POST folios/:id/fx-adjust), không ghi tay.
   */
  FX_GAIN_LOSS: { name: 'Chênh lệch tỷ giá', usali: 'NONOP', revenueAccount: '515', vatBp: 0, serviceCharge: false },
} as const satisfies Record<string, DepartmentDef>;

export type DepartmentCode = keyof typeof DEPARTMENTS;
export const isDepartment = (c: string): c is DepartmentCode => Object.prototype.hasOwnProperty.call(DEPARTMENTS, c);

/** Bộ phận không phải doanh thu bán hàng (không vào báo cáo doanh thu, tờ khai VAT, hoá đơn điện tử) */
export const NON_REVENUE_DEPARTMENTS: readonly string[] = ['GIFT_VOUCHER', 'FX_GAIN_LOSS'];

/** Bộ phận chỉ hệ thống ghi (không chọn khi ghi phát sinh tay, gói, dịch vụ) */
export const SYSTEM_DEPARTMENTS: readonly string[] = ['FX_GAIN_LOSS', 'ROOM_UPGRADE', 'ROOM_UNUSED'];
export const POSTABLE_DEPARTMENTS: string[] = Object.keys(DEPARTMENTS).filter((c) => !SYSTEM_DEPARTMENTS.includes(c));

/** Tài khoản của dòng chênh lệch tỷ giá theo dấu: lãi 515, lỗ 635 */
export const FX_GAIN_ACCOUNT = '515';
export const FX_LOSS_ACCOUNT = '635';

/** Bộ phận chọn được trong quy tắc định tuyến folio (không gồm khoản không phải bán hàng) */
export const ROUTABLE_DEPARTMENTS: string[] = Object.keys(DEPARTMENTS).filter((c) => !NON_REVENUE_DEPARTMENTS.includes(c));
/** Nhóm "tiền phòng" trong quy tắc định tuyến (giống nhóm chuyển tiền phòng của đoàn) */
export const ROUTE_ROOM_GROUP: string[] = ['ROOM', 'EXTRA_BED', 'EARLY_CHECKIN', 'LATE_CHECKOUT'];
