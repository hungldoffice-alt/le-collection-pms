import { describe, expect, it } from 'vitest';
import { normUtm, pickAttribution, roi } from './attribution';

describe('attribution', () => {
  it('chuẩn hoá UTM', () => {
    expect(normUtm(' Facebook ')).toBe('facebook');
    expect(normUtm('Tet Sale 2027')).toBe('tet-sale-2027');
    expect(normUtm('<script>')).toBeNull();
    expect(normUtm('a')).toBeNull();
    expect(pickAttribution({ utmSource: 'Google', utmCampaign: 'x'.repeat(61) })).toEqual({ utmSource: 'google', utmMedium: null, utmCampaign: null, referralCode: null });
  });
  it('ROI ròng sau hoa hồng, quảng cáo', () => {
    const r = roi({ gross: 10_000_000n, commission: 1_500_000n, promoDiscount: 500_000n, adSpend: 2_000_000n });
    expect(r.net).toBe(6_500_000n);
    expect(r.acquisitionCost).toBe(4_000_000n);
    expect(r.roiBp).toBe(16250);
    expect(roi({ gross: 1n, commission: 0n, promoDiscount: 0n, adSpend: 0n }).roiBp).toBeNull();
  });
});
