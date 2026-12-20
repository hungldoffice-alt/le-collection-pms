import { effectiveDefaultVatBp, vatReductionUntil } from '@lc/shared';

/**
 * Thuế suất mặc định của cơ sở cho ngày kinh doanh: 8% đến hết ngày VAT_REDUCTION_UNTIL (mặc định 2026-12-31,
 * NQ 204/2025/QH15), sau đó 10%. Nhà nước gia hạn thì đổi VAT_REDUCTION_UNTIL trong deploy/.env rồi khởi động lại API.
 */
export const defaultVatBpOn = (defaultVatBp: number, businessDate: Date | string) =>
  effectiveDefaultVatBp(defaultVatBp, businessDate, vatReductionUntil(process.env.VAT_REDUCTION_UNTIL));
