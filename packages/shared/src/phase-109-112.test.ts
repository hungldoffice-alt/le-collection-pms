import { describe, expect, it } from 'vitest';
import { buildJournal } from './journal';
import { splitInclusive } from './money';
import { icRateAt, isInterCompanyEntry } from './intercompany';
import { lowestOta, metaChannelOf, metaCost, parityCheck } from './parity';
import { splitByRule, splitLike, type TaxContext, type TaxRuleLike } from './tax-rules';
import { emailNorm, idNorm, matchScore, nameKey, nameSimilarity, parseTierRules, phoneE164, suggestTier } from './guest-identity';

const ctx: TaxContext = { propertyScBp: 500, defaultVatBp: 800, department: { revenueAccount: '5113' } };
const rule = (r: Partial<TaxRuleLike>): TaxRuleLike => ({ scMode: 'PROPERTY', scBp: null, vatBp: null, vatBase: 'TAX_ON_SERVICE_CHARGE', exciseBp: 0, exciseBase: 'TAX_ON_SERVICE_CHARGE', levyBp: 0, levyPerUnit: 0n, passThrough: false, revenueAccount: null, passThroughAccount: '1388', ...r });
const sum = (s: { net: bigint; serviceCharge: bigint; excise: bigint; levy: bigint; vat: bigint }) => s.net + s.serviceCharge + s.excise + s.levy + s.vat;

describe('Phase 109: nội bộ', () => {
  it('giá nội bộ: giá riêng loại đồ vải trước, giá chung sau, theo ngày hiệu lực', () => {
    const rates = [
      { service: 'LAUNDRY_PIECE', itemKey: '*', unitPrice: 5000n, receiverDept: 'ROOMS', effectiveFrom: '2026-01-01' },
      { service: 'LAUNDRY_PIECE', itemKey: '*', unitPrice: 6000n, receiverDept: 'ROOMS', effectiveFrom: '2026-12-01' },
      { service: 'LAUNDRY_PIECE', itemKey: 'towel', unitPrice: 4000n, receiverDept: 'ROOMS', effectiveFrom: '2026-06-01' },
    ];
    expect(icRateAt(rates, 'LAUNDRY_PIECE', 'sheet', '2026-11-30')?.unitPrice).toBe(5000n);
    expect(icRateAt(rates, 'LAUNDRY_PIECE', 'sheet', '2026-12-05')?.unitPrice).toBe(6000n);
    expect(icRateAt(rates, 'LAUNDRY_PIECE', 'towel', '2026-12-05')?.unitPrice).toBe(4000n);
    expect(icRateAt(rates, 'LAUNDRY_PIECE', 'towel', '2026-05-01')?.unitPrice).toBe(5000n);
    expect(icRateAt(rates, 'WATER_20L', '*', '2026-12-05')).toBeNull();
  });
  it('chứng từ đảo của chứng từ nội bộ cũng là nội bộ', () => {
    expect(isInterCompanyEntry({ source: 'INTERCOMPANY' })).toBe(true);
    expect(isInterCompanyEntry({ source: 'REVERSAL', reversalOf: { source: 'INTERCOMPANY' } })).toBe(true);
    expect(isInterCompanyEntry({ source: 'REVERSAL', reversalOf: { source: 'MANUAL' } })).toBe(false);
  });
});

describe('Phase 110: parity, meta-search', () => {
  it('web đắt hơn OTA vượt ngưỡng là vi phạm', () => {
    expect(parityCheck(1_050_000n, 1_000_000n, 0)).toEqual({ breach: true, diffBp: 500 });
    expect(parityCheck(1_000_000n, 1_000_000n, 0).breach).toBe(false);
    expect(parityCheck(1_009_000n, 1_000_000n, 100).breach).toBe(false);
    expect(parityCheck(1_011_000n, 1_000_000n, 100).breach).toBe(true);
    expect(parityCheck(950_000n, 1_000_000n).diffBp).toBe(-500);
    expect(lowestOta([{ channel: 'AGODA', rate: 990n }, { channel: 'BOOKING', rate: 1000n }])?.channel).toBe('AGODA');
  });
  it('nhận nguồn meta-search từ UTM, không nhầm tìm kiếm thường', () => {
    expect(metaChannelOf({ utmSource: 'google', utmMedium: 'metasearch' })).toBe('GOOGLE_HOTEL_ADS');
    expect(metaChannelOf({ utmSource: 'Google', utmMedium: 'free_booking_links' })).toBe('GOOGLE_HOTEL_ADS');
    expect(metaChannelOf({ utmSource: 'gha' })).toBe('GOOGLE_HOTEL_ADS');
    expect(metaChannelOf({ utmSource: 'google', utmMedium: 'organic' })).toBeNull();
    expect(metaChannelOf({ utmSource: 'google', utmMedium: 'cpc', utmCampaign: 'brand' })).toBeNull();
    expect(metaChannelOf({ utmSource: 'google', utmMedium: 'cpc', utmCampaign: 'hotel-ads-dec' })).toBe('GOOGLE_HOTEL_ADS');
    expect(metaChannelOf({ utmSource: 'tripadvisor', utmMedium: 'meta' })).toBe('TRIPADVISOR_META');
    expect(metaChannelOf({ utmSource: 'tripconnect' })).toBe('TRIPADVISOR_META');
    expect(metaChannelOf({ utmSource: 'tripadvisor', utmMedium: 'referral' })).toBeNull();
    expect(metaCost('COMMISSION', { cpcCost: 0n, revenue: 10_000_000n, commissionBp: 1200 })).toBe(1_200_000n);
    expect(metaCost('CPC', { cpcCost: 345_000n, revenue: 10_000_000n, commissionBp: 0 })).toBe(345_000n);
    expect(metaCost('FREE', { cpcCost: 1n, revenue: 1n, commissionBp: 0 })).toBe(0n);
  });
});

describe('Phase 111: thuế nhiều tầng', () => {
  it('không có quy tắc hoặc quy tắc chỉ đổi tỷ lệ: đúng như cách tính cũ', () => {
    for (const g of [1n, 99n, 1_234_567n, 2_500_000n]) {
      const a = splitByRule(g, 1, null, ctx);
      const b = splitInclusive(g, { serviceChargeBp: 500, vatBp: 800 });
      expect([a.net, a.serviceCharge, a.vat, a.excise, a.levy]).toEqual([b.net, b.serviceCharge, b.vat, 0n, 0n]);
    }
    const c = splitByRule(1_100_000n, 1, rule({ scMode: 'NONE', vatBp: 1000 }), ctx);
    expect([c.net, c.serviceCharge, c.vat]).toEqual([1_000_000n, 0n, 100_000n]);
  });
  it('mát-xa: TTĐB 30% trên giá + phí phục vụ, VAT 8% trên giá + phí + TTĐB', () => {
    // giá 1.000.000 → SC 50.000 → TTĐB 315.000 → VAT (1.365.000 × 8%) 109.200 → khách trả 1.474.200
    const s = splitByRule(1_474_200n, 1, rule({ exciseBp: 3000 }), ctx);
    expect(s).toMatchObject({ net: 1_000_000n, serviceCharge: 50_000n, excise: 315_000n, vat: 109_200n, levy: 0n, exciseBp: 3000, vatBp: 800, serviceChargeBp: 500 });
    // TTĐB chỉ trên giá: 300.000; VAT trên 1.350.000 = 108.000; tổng 1.458.000
    expect(splitByRule(1_458_000n, 1, rule({ exciseBp: 3000, exciseBase: 'BASE_AMOUNT' }), ctx)).toMatchObject({ net: 1_000_000n, excise: 300_000n, vat: 108_000n });
  });
  it('VAT chỉ trên giá (phí phục vụ ngoài giá tính VAT), phí thu hộ cố định theo đơn vị', () => {
    const s = splitByRule(1_130_000n, 1, rule({ vatBase: 'BASE_AMOUNT' }), ctx); // 1.000.000 + 50.000 + 80.000
    expect(s).toMatchObject({ net: 1_000_000n, serviceCharge: 50_000n, vat: 80_000n, vatOnServiceCharge: false });
    const l = splitByRule(1_174_000n + 40_000n, 2, rule({ levyPerUnit: 20_000n }), ctx); // phí 20.000 × 2
    expect(l.levy).toBe(40_000n);
    expect(l.net + l.serviceCharge + l.vat).toBe(1_174_000n);
  });
  it('chi hộ: không phí, không thuế, ghi Có tài khoản chi hộ', () => {
    expect(splitByRule(750_000n, 1, rule({ passThrough: true, scMode: 'NONE' }), ctx)).toMatchObject({ net: 750_000n, serviceCharge: 0n, vat: 0n, revenueAccount: '1388', passThrough: true });
  });
  it('mọi số tiền: các phần cộng lại đúng bằng số khách trả, số âm đối xứng', () => {
    const r = rule({ exciseBp: 3000, levyBp: 100, levyPerUnit: 5_000n, scMode: 'CUSTOM', scBp: 700, vatBp: 1000 });
    for (let g = 10_000n; g < 3_000_000n; g += 77_777n) {
      const s = splitByRule(g, 1, r, ctx);
      expect(sum(s)).toBe(g);
      const n = splitByRule(-g, 1, r, ctx);
      expect([n.net, n.serviceCharge, n.excise, n.levy, n.vat]).toEqual([-s.net, -s.serviceCharge, -s.excise, -s.levy, -s.vat]);
    }
  });
  it('giảm trừ theo tỷ lệ phần còn lại: giảm hết ra đúng số âm', () => {
    const s = splitByRule(1_474_200n, 1, rule({ exciseBp: 3000 }), ctx);
    const part = splitLike(-474_200n, s);
    expect(sum(part)).toBe(-474_200n);
    const rest = { net: s.net + part.net, serviceCharge: s.serviceCharge + part.serviceCharge, excise: s.excise + part.excise, levy: s.levy + part.levy, vat: s.vat + part.vat };
    const all = splitLike(-1_000_000n, rest);
    expect([all.net, all.serviceCharge, all.excise, all.vat]).toEqual([-rest.net, -rest.serviceCharge, -rest.excise, -rest.vat]);
  });
  it('bút toán Night Audit tách TTĐB, phí thu hộ, chi hộ sang tài khoản riêng', () => {
    const j = buildJournal(
      [
        { usaliDept: 'SPA', revenueAccount: '5113', net: 1_000_000n, serviceCharge: 50_000n, vat: 109_200n, excise: 315_000n },
        { usaliDept: 'ROOMS', revenueAccount: '5113', net: 1_000_000n, serviceCharge: 50_000n, vat: 84_000n, levy: 40_000n, accounts: { levy: '3338' } },
        { usaliDept: 'OOD', revenueAccount: '1388', net: 750_000n, serviceCharge: 0n, vat: 0n },
      ],
      [],
    );
    const by = (acct: string) => j.filter((x) => x.creditAccount === acct).reduce((a, x) => a + x.amount, 0n);
    expect(by('3332')).toBe(315_000n);
    expect(by('3338')).toBe(40_000n);
    expect(by('1388')).toBe(750_000n);
    expect(j.find((x) => x.creditAccount === '1388')?.description).toMatch(/Chi hộ/);
    expect(by('33311')).toBe(193_200n);
  });
});

describe('Phase 112: nhận diện khách', () => {
  it('chuẩn hoá điện thoại, email, giấy tờ, họ tên giống hàm trong CSDL', () => {
    expect(['0912 345 678', '+84 (0)912345678', '84912345678', '912345678', '0084912345678'].map(phoneE164)).toEqual(Array(5).fill('+84912345678'));
    expect(phoneE164('+1 415-555-0100')).toBe('+14155550100');
    expect(phoneE164('028 3822 1234')).toBe('+842838221234');
    expect(phoneE164('12345')).toBeNull();
    expect(emailNorm(' Hung@Example.COM ')).toBe('hung@example.com');
    expect(emailNorm('abc')).toBeNull();
    expect(idNorm('079 123-456.789')).toBe('079123456789');
    expect(nameKey('Nguyễn Văn Hùng')).toBe('hung nguyen van');
    expect(nameKey('HUNG NGUYEN VAN')).toBe('hung nguyen van');
    expect(nameKey('Đặng  Thị-Ánh')).toBe('anh dang thi');
  });
  it('độ giống tên chịu lỗi gõ và đảo thứ tự', () => {
    expect(nameSimilarity('Nguyễn Văn Hùng', 'NGUYEN VAN HUNGG')).toBe(1);
    expect(nameSimilarity('Nguyen Van Hung', 'Hung Nguyen')).toBeCloseTo(2 / 3);
    expect(nameSimilarity('Tran Thi Mai', 'Le Van Nam')).toBe(0);
  });
  it('cùng email / điện thoại mà khác tên thì chỉ gợi ý, không tự gộp', () => {
    expect(matchScore({ fullName: 'Nguyễn Văn Hùng', phone: '0912345678' }, { fullName: 'NGUYEN VAN HUNG', phone: '+84912345678' })).toMatchObject({ score: 85, auto: true });
    expect(matchScore({ fullName: 'Nguyễn Văn Hùng', email: 'sales@agency.vn' }, { fullName: 'Tran Thi Mai', email: 'SALES@agency.vn' })).toMatchObject({ score: 40, auto: false, reasons: ['EMAIL'] });
    expect(matchScore({ fullName: 'A', idNumber: '079123456789' }, { fullName: 'B', idNumber: '079 123 456 789' })).toMatchObject({ score: 100, auto: true });
    expect(matchScore({ fullName: 'Le Van Nam', dateOfBirth: '1990-01-02' }, { fullName: 'Lê Văn Nam', dateOfBirth: '1990-01-02' })).toMatchObject({ score: 80, auto: false });
  });
  it('hạng gợi ý theo đêm hoặc giá trị trọn đời', () => {
    expect(suggestTier({ nights: 3, ltvNet: 5_000_000n }).tier).toBeNull();
    expect(suggestTier({ nights: 16, ltvNet: 5_000_000n }).tier).toBe('VIP2');
    expect(suggestTier({ nights: 2, ltvNet: 200_000_000n })).toMatchObject({ tier: 'VIP3' });
    expect(parseTierRules('VIP1:3:1000000')).toEqual([{ tier: 'VIP1', nights: 3, ltv: 1_000_000n }]);
    expect(parseTierRules('sai')).toHaveLength(3);
  });
});
