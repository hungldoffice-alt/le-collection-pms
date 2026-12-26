/**
 * Phase 93-96: nhóm thuế dòng hoá đơn điện tử, hạn gửi trong ngày, tài sản số, thanh toán không dùng tiền mặt,
 * đối chiếu doanh thu - hoá đơn - tiền trả trước cuối năm.
 */

// ------------------------------------------------------------ Phase 93: nhóm thuế dòng hoá đơn

export const EINVOICE_TAX_CATEGORIES = ['ROOM_SERVICES', 'SPA_WELLNESS', 'FNB_STANDARD', 'ALCOHOL_EXCISE', 'PASS_THROUGH_DISBURSEMENT', 'SERVICE_CHARGE', 'OTHER_SERVICES'] as const;
export type EInvoiceTaxCategory = (typeof EINVOICE_TAX_CATEGORIES)[number];

export const TAX_CATEGORY_LABEL: Record<EInvoiceTaxCategory, string> = {
  ROOM_SERVICES: 'Lưu trú',
  SPA_WELLNESS: 'Spa, chăm sóc sức khoẻ',
  FNB_STANDARD: 'Ăn uống',
  ALCOHOL_EXCISE: 'Đồ uống có cồn (chịu TTĐB ở khâu sản xuất, nhập khẩu)',
  PASS_THROUGH_DISBURSEMENT: 'Chi hộ',
  SERVICE_CHARGE: 'Phí phục vụ',
  OTHER_SERVICES: 'Dịch vụ khác',
};

const CATEGORY_OF: Record<string, EInvoiceTaxCategory> = {
  ROOM: 'ROOM_SERVICES', EXTRA_BED: 'ROOM_SERVICES', EARLY_CHECKIN: 'ROOM_SERVICES', LATE_CHECKOUT: 'ROOM_SERVICES', ROOM_UPGRADE: 'ROOM_SERVICES', ROOM_UNUSED: 'ROOM_SERVICES',
  SPA: 'SPA_WELLNESS',
  FB_FOOD: 'FNB_STANDARD', FB_BEVERAGE: 'FNB_STANDARD', BANQUET: 'FNB_STANDARD', FUNCTION_ROOM: 'FNB_STANDARD', BANQUET_AV: 'FNB_STANDARD', BANQUET_OTHER: 'FNB_STANDARD', MINIBAR: 'FNB_STANDARD',
  FB_ALCOHOL: 'ALCOHOL_EXCISE', BANQUET_ALCOHOL: 'ALCOHOL_EXCISE',
};

/** Nhóm thuế của một bộ phận folio. Bộ phận chưa xếp nhóm thì là "Dịch vụ khác" (giặt là, đưa đón, tour, cửa hàng, thu khác). */
export const taxCategoryOf = (department: string): EInvoiceTaxCategory => CATEGORY_OF[department] ?? 'OTHER_SERVICES';

/**
 * Thuế của một dòng hoá đơn phải khớp thuế suất của chính dòng đó (không có thuế suất bình quân trộn nhiều mức).
 * Cho lệch tối đa `parts` đồng vì mỗi dòng folio gộp vào đã làm tròn riêng.
 */
export function lineVatConsistent(net: bigint, vatBp: number, vat: bigint, parts = 1): boolean {
  if (vatBp <= 0) return vat === 0n;
  const exact = (net * BigInt(vatBp) + (net >= 0n ? 5000n : -5000n)) / 10000n;
  const diff = vat - exact;
  const tol = BigInt(Math.max(1, parts));
  return diff <= tol && diff >= -tol;
}

/** Ngày theo giờ Việt Nam (YYYY-MM-DD) */
export const vnDate = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

export type EInvoiceSla = 'OK' | 'LATE' | 'FAILED' | 'MISSED_DAY';

/**
 * Hoá đơn máy tính tiền phải được gửi cơ quan thuế trong ngày lập. Chưa có mã quá `afterMin` phút là LATE,
 * lỗi là FAILED, sang ngày hôm sau (giờ VN) vẫn chưa có mã là MISSED_DAY.
 */
export function einvoiceSla(x: { status: string; createdAt: Date; issuedAt?: Date | null }, now: Date, afterMin = 60): EInvoiceSla {
  if (x.status === 'FAILED') return vnDate(now) > vnDate(x.createdAt) ? 'MISSED_DAY' : 'FAILED';
  if (x.status !== 'PENDING') return x.issuedAt && vnDate(x.issuedAt) > vnDate(x.createdAt) ? 'MISSED_DAY' : 'OK';
  if (vnDate(now) > vnDate(x.createdAt)) return 'MISSED_DAY';
  return now.getTime() - x.createdAt.getTime() >= afterMin * 60_000 ? 'LATE' : 'OK';
}

// ------------------------------------------------------------ Phase 95: tài sản số

export const DIGITAL_ASSET_KINDS = ['DOMAIN_NAME', 'DIGITAL_SIGNATURE_CA', 'SSL_CERT', 'OTA_SUBSCRIPTION', 'WORKSPACE_TENANT'] as const;
export const DIGITAL_ASSET_LABEL: Record<(typeof DIGITAL_ASSET_KINDS)[number], string> = {
  DOMAIN_NAME: 'Tên miền',
  DIGITAL_SIGNATURE_CA: 'Chữ ký số (CA)',
  SSL_CERT: 'Chứng chỉ SSL',
  OTA_SUBSCRIPTION: 'Thuê bao kênh OTA, channel manager',
  WORKSPACE_TENANT: 'Email, phần mềm thuê bao',
};
export const isDigitalAsset = (kind: string) => (DIGITAL_ASSET_KINDS as readonly string[]).includes(kind);
/** Mốc cảnh báo của tài sản số (ngày trước hạn, 0 = đã hết hạn) */
export const DIGITAL_ASSET_STAGES = [45, 15, 0];

// ------------------------------------------------------------ Phase 96: thanh toán không dùng tiền mặt

/** Ngưỡng hoá đơn mua vào phải thanh toán không dùng tiền mặt (VND, gồm thuế) */
export const NONCASH_THRESHOLD_VND = 5_000_000n;

export type TaxDeductibilityState = 'NOT_REQUIRED' | 'PENDING_PAYMENT' | 'DEDUCTIBLE' | 'NON_DEDUCTIBLE_TAX_ADJUSTMENT';

export const DEDUCTIBILITY_LABEL: Record<TaxDeductibilityState, string> = {
  NOT_REQUIRED: 'Dưới ngưỡng',
  PENDING_PAYMENT: 'Chờ thanh toán',
  DEDUCTIBLE: 'Đã trả không dùng tiền mặt',
  NON_DEDUCTIBLE_TAX_ADJUSTMENT: 'Trả tiền mặt: loại khỏi khấu trừ',
};

export const needsNonCash = (total: bigint, threshold = NONCASH_THRESHOLD_VND) => total >= threshold;

/** Trạng thái khi ghi hoá đơn */
export const deductibilityOnCreate = (total: bigint, threshold = NONCASH_THRESHOLD_VND): TaxDeductibilityState => (needsNonCash(total, threshold) ? 'PENDING_PAYMENT' : 'NOT_REQUIRED');

/**
 * Trạng thái sau khi trả: hoá đơn từ ngưỡng trả qua ngân hàng phải có số chứng từ (≥ 4 ký tự) mới thành "được khấu trừ";
 * trả tiền mặt thì gắn cờ loại khỏi khấu trừ. Trả ngân hàng thiếu chứng từ trả về null (bị từ chối).
 */
export function deductibilityOnPay(total: bigint, method: 'CASH' | 'BANK', ref: string | null | undefined, threshold = NONCASH_THRESHOLD_VND): TaxDeductibilityState | null {
  if (!needsNonCash(total, threshold)) return 'NOT_REQUIRED';
  if (method === 'CASH') return 'NON_DEDUCTIBLE_TAX_ADJUSTMENT';
  return (ref ?? '').trim().length >= 4 ? 'DEDUCTIBLE' : null;
}

// ------------------------------------------------------------ Phase 96: đối chiếu thuế năm

export interface TaxPackBuckets {
  /** Doanh thu ghi nhận trong năm (đã qua Night Audit, thuộc phạm vi hoá đơn) */
  earned: bigint;
  /** Hoá đơn có mã trong năm (gốc còn hiệu lực + thay thế + điều chỉnh) */
  invoiced: bigint;
  /** Doanh thu trong năm chưa có hoá đơn đến 31/12 */
  notYetInvoiced: bigint;
  /** Hoá đơn trong năm cho doanh thu của năm trước */
  priorYearRevenueInvoiced: bigint;
  /** Hoá đơn trong năm cho doanh thu sau 31/12 */
  nextYearRevenueInvoiced: bigint;
  /** Doanh thu trong năm của folio đã xuất hoá đơn ở năm trước (phát sinh thêm sau khi xuất) */
  earnedOnPriorInvoices: bigint;
  /** Chênh lệch giữa hoá đơn và folio của các folio xuất hoá đơn trong năm (cần điều chỉnh) */
  invoiceFolioDifference: bigint;
  /** Hoá đơn trong năm không gắn folio */
  unlinkedInvoices: bigint;
}

/** Số chênh lệch không giải thích được: phải bằng 0 */
export function taxPackUnexplained(b: TaxPackBuckets): bigint {
  const explained = b.invoiced - b.invoiceFolioDifference - b.unlinkedInvoices - b.priorYearRevenueInvoiced - b.nextYearRevenueInvoiced + b.earnedOnPriorInvoices + b.notYetInvoiced;
  return b.earned - explained;
}
