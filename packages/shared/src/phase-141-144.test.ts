import { describe, expect, it } from 'vitest';
import { applyFx, foreignOf, fromScaled, toScaled, unrealizedFx, vndAt } from './fx-settlement';
import { classifyTopics, needsRecovery, recoveryDueAt } from './reputation-radar';
import { entitlementValidUntil, isEntitlementExpired, splitEntitlementNet } from './package-bundle';
import { allocateInfraCost, fitWithin, tierAction } from './storage-tier';

describe('Phase 141: công nợ ngoại tệ, lãi lỗ tỷ giá', () => {
  it('số nguyên có tỉ lệ, làm tròn nửa lên', () => {
    expect(toScaled('1234.5', 2)).toBe(123450n);
    expect(toScaled('1.234', 2)).toBeNull();
    expect(toScaled('abc', 2)).toBeNull();
    expect(fromScaled(123405n, 2)).toBe('1234.05');
    expect(vndAt('100', '25350.5', 'USD')).toBe(2_535_050n);
    expect(vndAt('0.01', '25350.55', 'USD')).toBe(254n); // 253,5055 → 254
    expect(vndAt('100000', '18.25', 'KRW')).toBe(1_825_000n);
    expect(() => vndAt('10.5', '18', 'KRW')).toThrow('FX_BAD_NUMBER');
    expect(foreignOf(25_350_000n, '25350', 'USD')).toBe('1000.00');
  });
  it('cấn trừ một phần rồi khép: hoá đơn về 0 cả ngoại tệ lẫn VND, chênh lệch là lãi / lỗ', () => {
    // hoá đơn 1.000 USD tỷ giá 25.000 = 25.000.000; thu 600 USD tỷ giá 25.400
    const a = applyFx({ currency: 'USD', foreign: '600', invoiceOpenForeign: '1000', invoiceOpenVnd: 25_000_000n, invoiceRate: '25000', receiptFreeForeign: '600', receiptFreeVnd: 15_240_000n, settleRate: '25400' });
    expect(a).toEqual({ carryingVnd: 15_000_000n, settledVnd: 15_240_000n, diff: 240_000n, closesInvoice: false, closesReceipt: true });
    // còn 400 USD / 10.000.000; thu 400 USD tỷ giá 24.800 → lỗ 80.000
    const b = applyFx({ currency: 'USD', foreign: '400', invoiceOpenForeign: '400', invoiceOpenVnd: 10_000_000n, invoiceRate: '25000', receiptFreeForeign: '1000', receiptFreeVnd: 24_800_000n, settleRate: '24800' });
    expect(b).toMatchObject({ carryingVnd: 10_000_000n, settledVnd: 9_920_000n, diff: -80_000n, closesInvoice: true, closesReceipt: false });
    expect(applyFx({ currency: 'USD', foreign: '401', invoiceOpenForeign: '400', invoiceOpenVnd: 1n, invoiceRate: '1', receiptFreeForeign: '1000', receiptFreeVnd: 1n, settleRate: '1' })).toEqual({ error: 'OVER_INVOICE' });
    expect(applyFx({ currency: 'USD', foreign: '0', invoiceOpenForeign: '400', invoiceOpenVnd: 1n, invoiceRate: '1', receiptFreeForeign: '1000', receiptFreeVnd: 1n, settleRate: '1' })).toEqual({ error: 'BAD_AMOUNT' });
  });
  it('khép hoá đơn lấy đúng số VND còn lại dù tỷ giá lẻ', () => {
    // 3 lần 33,33 + 33,34 USD với tỷ giá lẻ: tổng giảm đúng bằng số VND của hoá đơn
    let openF = toScaled('100', 2)!;
    let openV = vndAt('100', '25123.4567', 'USD');
    const start = openV;
    let reduced = 0n;
    for (const part of ['33.33', '33.33', '33.34']) {
      const r = applyFx({ currency: 'USD', foreign: part, invoiceOpenForeign: fromScaled(openF, 2), invoiceOpenVnd: openV, invoiceRate: '25123.4567', receiptFreeForeign: part, receiptFreeVnd: vndAt(part, '25200', 'USD'), settleRate: '25200' });
      if ('error' in r) throw new Error(r.error);
      openF -= toScaled(part, 2)!;
      openV -= r.carryingVnd;
      reduced += r.carryingVnd;
    }
    expect(openF).toBe(0n);
    expect(openV).toBe(0n);
    expect(reduced).toBe(start);
  });
  it('đánh giá lại cuối kỳ chỉ tính, dương là lãi', () => {
    expect(unrealizedFx('400', 10_000_000n, '25500', 'USD')).toBe(200_000n);
    expect(unrealizedFx('400', 10_000_000n, '24500', 'USD')).toBe(-200_000n);
  });
});

describe('Phase 142: trung tâm danh tiếng', () => {
  it('phân chủ đề tiếng Việt có / không dấu và tiếng Anh, không nhầm từ ngắn', () => {
    expect(classifyTopics(null, 'Phòng không sạch sẽ, ga giường có vết bẩn')).toEqual(['CLEANLINESS']);
    expect(classifyTopics('Great stay', 'Friendly staff, delicious breakfast, the massage was amazing')).toEqual(['SERVICE', 'FNB', 'SPA']);
    expect(classifyTopics(null, 'Dieu hoa bi hong, nuoc nong yeu')).toEqual(['FACILITIES']);
    // "bạn", "ý kiến", "hơi" không phải vệ sinh
    expect(classifyTopics(null, 'Bạn bè tôi cho ý kiến là hơi xa trung tâm')).toEqual([]);
    // từ có dấu khớp trên chữ gốc: "phòng bẩn" là vệ sinh, "bàn ăn" / "bạn" thì không
    expect(classifyTopics(null, 'Phòng bẩn, nhân viên lễ tân chậm')).toEqual(['CLEANLINESS', 'SERVICE']);
    expect(classifyTopics(null, 'PHÒNG HÔI quá')).toEqual(['CLEANLINESS']);
    expect(classifyTopics(null, 'Bàn ăn rộng, bạn tôi thích')).toEqual([]);
  });
  it('ngưỡng khôi phục theo thang gốc của kênh', () => {
    expect(needsRecovery(3.9, 5)).toBe(true);
    expect(needsRecovery(4, 5)).toBe(false);
    expect(needsRecovery(7.4, 10)).toBe(true);
    expect(needsRecovery(7.5, 10)).toBe(false);
    expect(needsRecovery(8, 10, { below10: 8.5 })).toBe(true);
    expect(recoveryDueAt(new Date('2026-12-13T02:00:00Z')).toISOString()).toBe('2026-12-13T02:30:00.000Z');
  });
});

describe('Phase 143: gói liên cơ sở', () => {
  it('chia tiền theo lượt, lượt cuối nhận phần lẻ; hạn dùng', () => {
    expect(splitEntitlementNet(1_000_000n, 3)).toEqual([333_333n, 333_333n, 333_334n]);
    expect(splitEntitlementNet(500n, 0)).toEqual([500n]);
    expect(entitlementValidUntil('2026-12-15')).toBe('2026-12-15');
    expect(entitlementValidUntil('2026-12-30', 3)).toBe('2027-01-02');
    expect(isEntitlementExpired('2026-12-15', '2026-12-16')).toBe(true);
    expect(isEntitlementExpired('2026-12-15', '2026-12-15')).toBe(false);
  });
});

describe('Phase 144: vòng đời lưu trữ, chi phí mỗi phòng', () => {
  const now = new Date('2026-12-13T00:00:00Z');
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
  it('nén ảnh vận hành sau 60 ngày, chứng từ chuyển lạnh sau 365 ngày, ảnh công khai giữ nguyên', () => {
    const base = { mime: 'image/jpeg', tier: 'HOT' as const, compressedAt: null, sizeBytes: 2_000_000 };
    expect(tierAction({ ...base, category: 'QA', createdAt: daysAgo(61) }, now)).toBe('COMPRESS');
    expect(tierAction({ ...base, category: 'QA', createdAt: daysAgo(59) }, now)).toBeNull();
    expect(tierAction({ ...base, category: 'QA', createdAt: daysAgo(90), compressedAt: daysAgo(5) }, now)).toBeNull();
    expect(tierAction({ ...base, category: 'QA', createdAt: daysAgo(90), sizeBytes: 100_000 }, now)).toBeNull();
    expect(tierAction({ ...base, category: 'INSPECTION', mime: 'application/pdf', createdAt: daysAgo(90) }, now)).toBeNull();
    expect(tierAction({ ...base, category: 'LOCAL_PURCHASE', createdAt: daysAgo(400) }, now)).toBe('COLD');
    expect(tierAction({ ...base, category: 'INCIDENT', createdAt: daysAgo(100) }, now)).toBeNull();
    expect(tierAction({ ...base, category: 'INCIDENT', createdAt: daysAgo(366), tier: 'COLD' }, now)).toBeNull();
    expect(tierAction({ ...base, category: 'ROOM_GALLERY', createdAt: daysAgo(900) }, now)).toBeNull();
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
  it('chia chi phí: lưu trữ theo dung lượng, còn lại theo phòng, khớp từng đồng', () => {
    const r = allocateInfraCost([{ propertyId: 'A', rooms: 30, bytes: 3_000n }, { propertyId: 'B', rooms: 10, bytes: 1_000n }, { propertyId: 'C', rooms: 3, bytes: 0n }], 1_000_001n, 4_300_000n);
    expect(r.reduce((a, x) => a + x.cost, 0n)).toBe(5_300_001n);
    expect(r[0]).toMatchObject({ storageCost: 750_001n, otherCost: 3_000_000n, costPerRoom: 125_000n });
    expect(r[2]).toMatchObject({ storageCost: 0n, otherCost: 300_000n, costPerRoom: 100_000n });
  });
});
