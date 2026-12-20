import { describe, expect, it } from 'vitest';
import { effectiveDefaultVatBp, vatReductionUntil, VAT_REDUCTION } from './vat-reduction';

describe('VAT 8% hết hạn 31/12/2026', () => {
  it('giữ 8% đến hết 31/12/2026, về 10% từ 01/01/2027', () => {
    expect(effectiveDefaultVatBp(800, '2026-12-31')).toBe(800);
    expect(effectiveDefaultVatBp(800, '2027-01-01')).toBe(1000);
    expect(effectiveDefaultVatBp(800, new Date('2027-03-15T00:00:00Z'))).toBe(1000);
  });
  it('không đổi mức khác 8%', () => {
    for (const bp of [0, 500, 1000]) expect(effectiveDefaultVatBp(bp, '2027-06-01')).toBe(bp);
  });
  it('gia hạn bằng cấu hình', () => {
    const until = vatReductionUntil('2027-06-30');
    expect(effectiveDefaultVatBp(800, '2027-06-30', until)).toBe(800);
    expect(effectiveDefaultVatBp(800, '2027-07-01', until)).toBe(1000);
  });
  it('cấu hình sai thì dùng mặc định', () => {
    expect(vatReductionUntil('31/12/2027')).toBe(VAT_REDUCTION.until);
    expect(vatReductionUntil('')).toBe(VAT_REDUCTION.until);
    expect(vatReductionUntil(undefined)).toBe(VAT_REDUCTION.until);
  });
});
