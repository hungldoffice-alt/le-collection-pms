import { nightsBetween, type IsoDate } from './business-date';

/**
 * Phase 149: sổ đồ thất lạc có chuỗi giao nhận. Đồ giá trị cao (tiền, trang sức, điện tử, giấy tờ tuỳ thân hoặc ước giá từ
 * LOST_HIGH_VALUE_VND) phải có ảnh lúc tìm thấy, niêm phong cất két, và khi trả / gửi phải có ảnh biên bản và đối chiếu giấy tờ
 * (chỉ lưu loại giấy tờ + 4 ký tự cuối, không lưu số đầy đủ).
 */
export const LOST_CATEGORIES = ['CASH', 'JEWELRY', 'ELECTRONICS', 'ID_DOCUMENT', 'BAG_WALLET', 'CLOTHING', 'PERSONAL_CARE', 'OTHER'] as const;
export type LostCategoryCode = (typeof LOST_CATEGORIES)[number];
export const LOST_CATEGORY_LABEL: Record<LostCategoryCode, string> = {
  CASH: 'Tiền mặt, ngoại tệ',
  JEWELRY: 'Trang sức, đồng hồ',
  ELECTRONICS: 'Điện thoại, máy tính, thiết bị điện tử',
  ID_DOCUMENT: 'Giấy tờ tuỳ thân, thẻ ngân hàng',
  BAG_WALLET: 'Túi, ví, vali',
  CLOTHING: 'Quần áo, giày dép',
  PERSONAL_CARE: 'Đồ dùng cá nhân',
  OTHER: 'Khác',
};
/** Nhóm luôn là đồ giá trị cao, không phụ thuộc ước giá */
export const LOST_ALWAYS_HIGH_VALUE: readonly LostCategoryCode[] = ['CASH', 'JEWELRY', 'ELECTRONICS', 'ID_DOCUMENT'];
export const LOST_HIGH_VALUE_DEFAULT_VND = 2_000_000n;
export const LOST_HOLD_DAYS_DEFAULT = 90;

export function isLostHighValue(category: string, estimatedValue: bigint | null | undefined, threshold = LOST_HIGH_VALUE_DEFAULT_VND): boolean {
  if ((LOST_ALWAYS_HIGH_VALUE as readonly string[]).includes(category)) return true;
  return estimatedValue !== null && estimatedValue !== undefined && estimatedValue >= threshold;
}

export const LOST_STATUS_LABEL: Record<string, string> = {
  HELD: 'Đang giữ',
  SEALED_IN_SAFE: 'Niêm phong trong két',
  RETURNED: 'Đã trả khách',
  SHIPPED: 'Đã gửi chuyển phát',
  DISPOSED: 'Đã thanh lý / giao nộp',
};
export const LOST_OPEN_STATUSES = ['HELD', 'SEALED_IN_SAFE'] as const;

export const LOST_EVENT_LABEL: Record<string, string> = {
  FOUND: 'Tìm thấy, ghi sổ',
  PHOTO: 'Thêm ảnh',
  MOVED: 'Chuyển nơi cất',
  SEALED: 'Niêm phong cất két',
  UNSEALED: 'Mở niêm phong',
  CLAIM: 'Khách hỏi / nhận là của mình',
  RELEASED: 'Trả khách',
  SHIPPED: 'Gửi chuyển phát',
  DISPOSED: 'Thanh lý / giao nộp',
  NOTE: 'Ghi chú',
};

export const LOST_PHOTO_STAGES = ['FOUND', 'SEALED', 'RELEASE', 'SHIPPING', 'DISPOSAL'] as const;
export type LostPhotoStage = (typeof LOST_PHOTO_STAGES)[number];
export const LOST_PHOTO_STAGE_LABEL: Record<LostPhotoStage, string> = {
  FOUND: 'Ảnh lúc tìm thấy',
  SEALED: 'Ảnh túi niêm phong',
  RELEASE: 'Ảnh biên bản trả / khách nhận',
  SHIPPING: 'Ảnh biên nhận chuyển phát',
  DISPOSAL: 'Ảnh biên bản thanh lý / giao nộp',
};

export const LOST_ID_TYPES = ['CCCD', 'PASSPORT', 'DRIVING_LICENSE', 'OTHER'] as const;
export const LOST_ID_TYPE_LABEL: Record<(typeof LOST_ID_TYPES)[number], string> = { CCCD: 'CCCD', PASSPORT: 'Hộ chiếu', DRIVING_LICENSE: 'Giấy phép lái xe', OTHER: 'Giấy tờ khác' };
/** Chỉ 4 ký tự cuối của số giấy tờ */
export const LOST_ID_LAST4_RE = /^[A-Z0-9]{4}$/;

export const LOST_DISPOSAL_METHODS = ['DONATED', 'DESTROYED', 'HANDED_TO_AUTHORITY'] as const;
export type LostDisposalMethod = (typeof LOST_DISPOSAL_METHODS)[number];
export const LOST_DISPOSAL_LABEL: Record<LostDisposalMethod, string> = {
  DONATED: 'Từ thiện',
  DESTROYED: 'Huỷ (đồ hư, vệ sinh)',
  HANDED_TO_AUTHORITY: 'Giao nộp công an / UBND cấp xã',
};

export interface LostReleaseInput {
  outcome: 'RETURNED' | 'SHIPPED';
  recipientName?: string | null;
  idType?: string | null;
  idLast4?: string | null;
  carrier?: string | null;
  trackingNo?: string | null;
  note?: string | null;
}

/** Kiểm điều kiện trả / gửi đồ (thuần, dùng chung API và giao diện). Trả về thông báo lỗi hoặc null. */
export function lostReleaseError(item: { highValue: boolean; photoStages: readonly string[] }, x: LostReleaseInput): string | null {
  if (x.outcome === 'RETURNED') {
    if ((x.recipientName ?? '').trim().length < 2) return 'Ghi tên người nhận';
    if (item.highValue) {
      if (!x.idType || !(LOST_ID_TYPES as readonly string[]).includes(x.idType)) return 'Đồ giá trị cao: chọn loại giấy tờ đã đối chiếu';
      if (!LOST_ID_LAST4_RE.test((x.idLast4 ?? '').toUpperCase())) return 'Đồ giá trị cao: ghi 4 ký tự cuối số giấy tờ đã đối chiếu (không ghi cả số)';
      if (!item.photoStages.includes('RELEASE')) return 'Đồ giá trị cao: chụp ảnh biên bản trả (có chữ ký người nhận) trước khi đóng';
    }
  } else {
    if ((x.carrier ?? '').trim().length < 2) return 'Ghi đơn vị chuyển phát';
    if (!/^[A-Za-z0-9-]{6,40}$/.test((x.trackingNo ?? '').trim())) return 'Ghi mã vận đơn (6–40 ký tự chữ, số, gạch ngang)';
    if (item.highValue && !item.photoStages.includes('SHIPPING')) return 'Đồ giá trị cao: chụp ảnh biên nhận chuyển phát trước khi đóng';
  }
  if (item.highValue && !item.photoStages.includes('FOUND')) return 'Đồ giá trị cao chưa có ảnh lúc tìm thấy';
  return null;
}

/** Thanh lý: đồ giá trị cao chỉ giao nộp cơ quan có thẩm quyền; đồ khác giữ đủ số ngày mới thanh lý */
export function lostDisposalError(item: { highValue: boolean; foundOn: IsoDate }, method: string, today: IsoDate, holdDays = LOST_HOLD_DAYS_DEFAULT, docRef?: string | null): string | null {
  if (!(LOST_DISPOSAL_METHODS as readonly string[]).includes(method)) return 'Chọn cách thanh lý';
  if (item.highValue && method !== 'HANDED_TO_AUTHORITY') return 'Đồ giá trị cao chưa có người nhận chỉ được giao nộp công an / UBND cấp xã';
  if (method === 'HANDED_TO_AUTHORITY') {
    if ((docRef ?? '').trim().length < 3) return 'Ghi số biên bản giao nộp';
    return null;
  }
  const held = item.foundOn < today ? nightsBetween(item.foundOn, today).length : 0;
  if (held < holdDays) return `Mới giữ ${held} ngày, cần đủ ${holdDays} ngày mới thanh lý`;
  return null;
}
