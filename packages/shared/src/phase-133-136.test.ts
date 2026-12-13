import { describe, expect, it } from 'vitest';
import { canonicalJson, cctvPreserveBy, liabilitySealPayload, liabilitySubmitErrors, type LiabilityDraft } from './liability';
import { affiliateCommissionAmount, commissionGate, maskTaxCode, normalizeReferralCode, pitConfig, pitWithholding, splitPaymentRisk } from './affiliate';
import { priceGuardConfig, priceHoldCovers, priceVariance, qtyScaled, weightedAverageCost } from './price-guard';
import { fiscalYearOf, fiscalYearRange, openingCategory, splitBalance, yearCloseBlockers } from './fiscal-year';
import { expandPerms, LEAN_POSITION_TEMPLATES, POSITION_TEMPLATES, roleDefaultPerms } from './permissions';
import { MEDIA_PRIVATE, MEDIA_SEALED } from './media';

const draft = (o: Partial<LiabilityDraft> = {}): LiabilityDraft => ({
  occurredAt: '2026-12-12T08:30:00Z', zone: 'POOL', category: 'SLIP_FALL', severity: 'MODERATE', personName: 'Khách A',
  description: 'Khách trượt chân ở bậc thứ hai lối xuống hồ bơi, đau cổ chân trái, tự đứng dậy được.',
  firstAidGiven: true, firstAidDetail: 'Chườm đá, băng cổ chân (lễ tân ca sáng)', medicalReferral: false,
  witnesses: [{ name: 'Nhân viên cứu hộ B', role: 'STAFF', statement: 'Thấy khách chạy trên sàn ướt và ngã.' }],
  cctv: [{ camera: 'CAM-POOL-02', from: '2026-12-12T08:15:00Z', to: '2026-12-12T08:45:00Z' }], attachments: [], ...o,
});

describe('Phase 133: hồ sơ sự cố niêm phong', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  it('hồ sơ đủ thì nộp được', () => {
    expect(liabilitySubmitErrors(draft(), now)).toEqual([]);
  });
  it('bắt buộc ghi sơ cứu, y tế, camera hoặc lý do không có camera', () => {
    const e = liabilitySubmitErrors(draft({ firstAidGiven: null, medicalReferral: null, cctv: [], description: 'ngã' }), now);
    expect(e.join('|')).toMatch(/sơ cứu/);
    expect(e.join('|')).toMatch(/cơ sở y tế/);
    expect(e.join('|')).toMatch(/camera/);
    expect(e.join('|')).toMatch(/30 ký tự/);
    expect(liabilitySubmitErrors(draft({ cctv: [], noCctvReason: 'Khu vực không có camera' }), now)).toEqual([]);
  });
  it('chuyển y tế phải ghi tên cơ sở; nghiêm trọng mà không sơ cứu, không chuyển y tế bị chặn', () => {
    expect(liabilitySubmitErrors(draft({ medicalReferral: true }), now).join()).toMatch(/tên cơ sở y tế/);
    expect(liabilitySubmitErrors(draft({ severity: 'SERIOUS', firstAidGiven: false, medicalReferral: false }), now).join()).toMatch(/nghiêm trọng/);
  });
  it('đoạn camera hợp lệ, không ở tương lai', () => {
    expect(liabilitySubmitErrors(draft({ cctv: [{ camera: 'C1', from: '2026-12-12T09:00:00Z', to: '2026-12-12T08:00:00Z' }] }), now).join()).toMatch(/trước giờ kết thúc/);
    expect(liabilitySubmitErrors(draft({ occurredAt: '2026-12-13T08:00:00Z' }), now).join()).toMatch(/tương lai/);
  });
  it('hạn trích xuất camera', () => {
    expect(cctvPreserveBy('2026-12-12T08:15:00Z', 15)).toBe('2026-12-26');
  });
  it('dấu niêm phong không phụ thuộc thứ tự khoá', () => {
    expect(canonicalJson({ b: 1, a: [2n, { d: null, c: 'x' }] })).toBe('{"a":["2",{"c":"x","d":null}],"b":1}');
    const p = liabilitySealPayload({ ...draft(), code: 'SC-1', propertyId: 'LE_BOUTIQUE', reportedBy: 'a', submittedBy: 'a', submittedAt: '2026-12-12T10:00:00Z' });
    expect(canonicalJson(p)).toBe(canonicalJson({ ...p }));
    expect(p.occurredAt).toBe('2026-12-12T08:30:00.000Z');
  });
  it('tệp sự cố là loại niêm phong, không ra kho ảnh', () => {
    expect(MEDIA_PRIVATE).toContain('INCIDENT');
    expect(MEDIA_SEALED).toContain('INCIDENT');
  });
});

describe('Phase 134: hoa hồng cộng tác viên, khấu trừ TNCN', () => {
  it('ngưỡng 2 triệu trước 01/7/2026, 5 triệu từ 01/7/2026 (NĐ 253/2026)', () => {
    expect(pitConfig({}, '2026-06-30').thresholdVnd).toBe(2_000_000n);
    expect(pitConfig({}, '2026-07-01').thresholdVnd).toBe(5_000_000n);
    expect(pitConfig({ PIT_WITHHOLD_THRESHOLD_VND: '2000000' }, '2026-12-13').thresholdVnd).toBe(2_000_000n);
  });
  it('cư trú: từ ngưỡng trở lên khấu trừ 10%, dưới ngưỡng không', () => {
    const cfg = pitConfig({}, '2026-12-13');
    expect(pitWithholding({ gross: 5_000_000n, kind: 'INDIVIDUAL', resident: true }, cfg)).toEqual({ rateBp: 1000, withheld: 500_000n, net: 4_500_000n, reason: 'RESIDENT_10' });
    expect(pitWithholding({ gross: 4_999_999n, kind: 'INDIVIDUAL', resident: true }, cfg).withheld).toBe(0n);
    expect(pitWithholding({ gross: 7_777_775n, kind: 'INDIVIDUAL', resident: true }, cfg).withheld).toBe(777_778n);
  });
  it('không cư trú 20%, tổ chức không khấu trừ', () => {
    const cfg = pitConfig({}, '2026-12-13');
    expect(pitWithholding({ gross: 1_000_000n, kind: 'INDIVIDUAL', resident: false }, cfg)).toMatchObject({ rateBp: 2000, withheld: 200_000n, reason: 'NON_RESIDENT_20' });
    expect(pitWithholding({ gross: 9_000_000n, kind: 'ORGANIZATION', resident: true }, cfg)).toMatchObject({ withheld: 0n, reason: 'ORGANIZATION' });
  });
  it('cảnh báo chia nhỏ lần chi để né ngưỡng', () => {
    expect(splitPaymentRisk([3_000_000n], 2_500_000n, 5_000_000n)).toBe(true);
    expect(splitPaymentRisk([], 2_500_000n, 5_000_000n)).toBe(false);
    expect(splitPaymentRisk([3_000_000n], 6_000_000n, 5_000_000n)).toBe(false);
  });
  it('chỉ đủ điều kiện chi khi đã trả phòng, folio đóng, công nợ thu đủ', () => {
    expect(commissionGate({ reservationStatus: 'CONFIRMED', openFolios: 1, arOutstanding: 0n })).toBe('WAIT_CHECKOUT');
    expect(commissionGate({ reservationStatus: 'CHECKED_OUT', openFolios: 1, arOutstanding: 0n })).toBe('WAIT_FOLIO');
    expect(commissionGate({ reservationStatus: 'CHECKED_OUT', openFolios: 0, arOutstanding: 10n })).toBe('WAIT_AR');
    expect(commissionGate({ reservationStatus: 'CHECKED_OUT', openFolios: 0, arOutstanding: 0n })).toBe('ELIGIBLE');
    expect(commissionGate({ reservationStatus: 'CANCELLED', openFolios: 0, arOutstanding: 0n })).toBe('VOID');
  });
  it('mã giới thiệu, hoa hồng, che mã số thuế', () => {
    expect(normalizeReferralCode(' ctv-lan 01 ')).toBe('CTV-LAN01');
    expect(normalizeReferralCode('ab')).toBeNull();
    expect(affiliateCommissionAmount(3_333_333n, 500)).toBe(166_666n);
    expect(maskTaxCode('079123456789')).toBe('•••••••••789');
  });
});

describe('Phase 135: chặn giá mua bất thường', () => {
  it('cấu hình mặc định 8%, 90 ngày, bật', () => {
    expect(priceGuardConfig({})).toEqual({ enabled: true, spikeBp: 800, windowDays: 90 });
    expect(priceGuardConfig({ PRICE_GUARD: 'off', PRICE_SPIKE_PCT: '12.5' })).toMatchObject({ enabled: false, spikeBp: 1250 });
  });
  it('bình quân gia quyền theo số lượng', () => {
    expect(qtyScaled('1.5')).toBe(15000n);
    expect(weightedAverageCost([{ qty: '10', unitCost: 100_000n }, { qty: '30', unitCost: 120_000n }])).toBe(115_000n);
    expect(weightedAverageCost([])).toBeNull();
  });
  it('vượt trần hoặc cao hơn bình quân quá 8% thì giữ; đúng 8% không giữ', () => {
    expect(priceVariance({ unitPrice: 108_000n, ceiling: null, avg: 100_000n }, 800)).toEqual({ reasons: [], varianceBp: 800, held: false });
    expect(priceVariance({ unitPrice: 108_001n, ceiling: null, avg: 100_000n }, 800).reasons).toEqual(['SPIKE_OVER_AVG']);
    expect(priceVariance({ unitPrice: 105_000n, ceiling: 104_000n, avg: 100_000n }, 800).reasons).toEqual(['ABOVE_CEILING']);
    expect(priceVariance({ unitPrice: 90_000n, ceiling: null, avg: 100_000n }, 800)).toMatchObject({ held: false, varianceBp: -1000 });
    expect(priceVariance({ unitPrice: 90_000n, ceiling: null, avg: null }, 800)).toEqual({ reasons: [], varianceBp: null, held: false });
  });
  it('giá đã duyệt che được giá bằng hoặc thấp hơn', () => {
    expect(priceHoldCovers({ status: 'APPROVED', unitPrice: 120_000n }, 120_000n)).toBe(true);
    expect(priceHoldCovers({ status: 'APPROVED', unitPrice: 120_000n }, 120_001n)).toBe(false);
    expect(priceHoldCovers({ status: 'PENDING', unitPrice: 120_000n }, 100_000n)).toBe(false);
  });
  it('chỉ quản trị và kế toán trưởng duyệt giá, khoá sổ năm', () => {
    const smile = Object.fromEntries(POSITION_TEMPLATES.map((t) => [t.code, expandPerms(t.perms)]));
    const lean = Object.fromEntries(LEAN_POSITION_TEMPLATES.map((t) => [t.code, expandPerms(t.perms)]));
    for (const code of ['PC.PRICE.OVERRIDE', 'GL.YEAR.CLOSE']) {
      expect(smile.FC).toContain(code);
      expect(lean.KTT).toContain(code);
      expect(lean['KTV-TH']).not.toContain(code);
      for (const r of ['MANAGER', 'ACCOUNTANT', 'STOREKEEPER'] as const) expect(roleDefaultPerms(r)).not.toContain(code);
      expect(roleDefaultPerms('ADMIN')).toContain(code);
    }
    expect(smile.LEGAL).toEqual(['SEC.LIABILITY.READ']);
    expect(roleDefaultPerms('MANAGER')).toContain('SEC.LIABILITY.READ');
    expect(roleDefaultPerms('FRONT_OFFICE')).not.toContain('SEC.LIABILITY.READ');
    expect(roleDefaultPerms('VIEWER')).not.toContain('SEC.LIABILITY.READ');
  });
});

describe('Phase 136: năm tài chính, khoá sổ năm', () => {
  it('năm dương lịch và năm kết thúc tháng 3', () => {
    const y = fiscalYearRange(2026);
    expect(y.from).toBe('2026-01-01');
    expect(y.to).toBe('2026-12-31');
    expect(y.months).toHaveLength(12);
    expect(y.openingDate).toBe('2027-01-01');
    const m = fiscalYearRange(2027, 3);
    expect(m.months[0]).toBe('2026-04');
    expect(m.months[11]).toBe('2027-03');
    expect(m.to).toBe('2027-03-31');
    expect(m.openingDate).toBe('2027-04-01');
    expect(fiscalYearOf('2026-05-10', 3)).toBe(2027);
    expect(fiscalYearOf('2026-02-10', 3)).toBe(2026);
  });
  it('điều kiện chặn khoá năm', () => {
    const months = fiscalYearRange(2026).months.map((month) => ({ month, status: month === '2026-12' ? 'OPEN' : 'CLOSED' }));
    const b = yearCloseBlockers({ months, debit: 10n, credit: 9n, resultBalance: 5n });
    expect(b.map((x) => x.code)).toEqual(['MONTH_OPEN', 'TB_UNBALANCED', 'RESULT_NOT_ZERO']);
    expect(b[0].message).toMatch('12/2026');
    expect(yearCloseBlockers({ months: months.map((m) => ({ ...m, status: 'CLOSED' })), debit: 1n, credit: 1n, resultBalance: 0n })).toEqual([]);
  });
  it('nhóm tài khoản và tách số dư', () => {
    expect(openingCategory('1311')).toBe('AR');
    expect(openingCategory('331')).toBe('AP');
    expect(openingCategory('3387')).toBe('UNEARNED');
    expect(openingCategory('1561')).toBe('INVENTORY');
    expect(openingCategory('1121')).toBe('OTHER');
    expect(splitBalance(-5n)).toEqual({ debit: 0n, credit: 5n });
  });
});
