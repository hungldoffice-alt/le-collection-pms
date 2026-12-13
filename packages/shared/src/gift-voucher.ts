import type { IsoDate } from './business-date';

/**
 * Phase 150: phiếu quà tặng có số sê-ri. Tiền bán giữ ở doanh thu chưa thực hiện (3387) đến khi khách dùng ở bất kỳ cơ sở
 * nào cùng pháp nhân trong danh sách cơ sở áp dụng. Hết hạn còn dư: Night Audit cơ sở bán ghi nhận vào thu nhập
 * (Nợ 3387 / Có VOUCHER_BREAKAGE_ACCOUNT, mặc định 711 theo TT 99/2025: khoản phải trả đã xác định không còn nghĩa vụ).
 */
export const VOUCHER_KINDS = ['STORED_VALUE', 'SERVICE_PACKAGE'] as const;
export type VoucherKindCode = (typeof VOUCHER_KINDS)[number];
export const VOUCHER_KIND_LABEL: Record<VoucherKindCode, string> = {
  STORED_VALUE: 'Phiếu giá trị (trừ dần)',
  SERVICE_PACKAGE: 'Phiếu gói dịch vụ (dùng một lần)',
};
export const VOUCHER_STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'Còn giá trị',
  USED: 'Đã dùng hết',
  EXPIRED: 'Hết hạn, đã ghi nhận thu nhập',
  VOID: 'Đã huỷ',
};
export const VOUCHER_BREAKAGE_ACCOUNT_DEFAULT = '711';

/** Phiếu có hạn đến hết ngày expiresOn: Night Audit ngày kinh doanh bd ghi nhận các phiếu hết hạn trong hoặc trước bd */
export const voucherBreakageDue = (expiresOn: IsoDate, businessDate: IsoDate) => expiresOn <= businessDate;

export interface VoucherRedeemCheck {
  kind: string;
  status: string;
  balance: bigint;
  faceValue: bigint;
  expiresOn: IsoDate;
  sellingEntity: string;
  participatingPropertyIds: readonly string[];
}

/** Kiểm dùng phiếu ở một cơ sở (thuần). Trả về { code, message } hoặc null. */
export function voucherRedeemError(v: VoucherRedeemCheck, a: { amount: bigint; propertyId: string; propertyEntity: string; businessDate: IsoDate }): { code: string; message: string } | null {
  if (v.status === 'VOID') return { code: 'VOUCHER_STATE', message: 'Phiếu đã huỷ' };
  if (v.status === 'EXPIRED') return { code: 'VOUCHER_EXPIRED', message: 'Phiếu đã hết hạn và đã ghi nhận vào thu nhập' };
  if (v.status === 'USED' || v.balance === 0n) return { code: 'VOUCHER_STATE', message: 'Phiếu đã dùng hết' };
  if (v.expiresOn < a.businessDate) return { code: 'VOUCHER_EXPIRED', message: `Phiếu hết hạn ngày ${v.expiresOn.slice(8, 10)}/${v.expiresOn.slice(5, 7)}/${v.expiresOn.slice(0, 4)}` };
  if (v.sellingEntity !== a.propertyEntity) return { code: 'VOUCHER_CROSS_ENTITY', message: 'Phiếu bán ở pháp nhân khác, không dùng được ở cơ sở này' };
  if (v.participatingPropertyIds.length && !v.participatingPropertyIds.includes(a.propertyId)) return { code: 'VOUCHER_NOT_PARTICIPATING', message: 'Cơ sở này không nằm trong danh sách cơ sở áp dụng của phiếu' };
  if (a.amount > v.balance) return { code: 'VOUCHER_BALANCE', message: `Phiếu chỉ còn ${v.balance.toLocaleString('vi-VN')} VND` };
  if (v.kind === 'SERVICE_PACKAGE' && a.amount !== v.faceValue) return { code: 'VOUCHER_SINGLE_USE', message: `Phiếu gói dịch vụ dùng một lần đúng mệnh giá ${v.faceValue.toLocaleString('vi-VN')} VND` };
  return null;
}
