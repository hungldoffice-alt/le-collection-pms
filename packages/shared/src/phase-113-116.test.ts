import { describe, expect, it } from 'vitest';
import { budgetAvailable, budgetPeriod, budgetPeriodLabel, budgetUsedPct, budgetVerdict, parseVendorWeights, rfqVerdict, vendorScore } from './procurement-ops';
import { checkTrip, fuelL100, fuelSegments, fuelVariancePct } from './fleet-ops';
import { STAY_PASS_TOKEN, isConciergeToken, slaState } from './concierge';

describe('Phase 113: ngân sách bộ phận', () => {
  it('kỳ tháng và quý', () => {
    expect(budgetPeriod('2026-12-13', 'MONTH')).toEqual({ start: '2026-12-01', end: '2027-01-01' });
    expect(budgetPeriod('2026-12-13', 'QUARTER')).toEqual({ start: '2026-10-01', end: '2027-01-01' });
    expect(budgetPeriod('2027-02-28', 'QUARTER')).toEqual({ start: '2027-01-01', end: '2027-04-01' });
    expect(budgetPeriod('2027-06-30', 'MONTH')).toEqual({ start: '2027-06-01', end: '2027-07-01' });
    expect(budgetPeriodLabel('2026-10-01', 'QUARTER')).toBe('Q4/2026');
    expect(budgetPeriodLabel('2026-12-01', 'MONTH')).toBe('12/2026');
  });

  it('còn được dùng = ngân sách − đã ghi sổ − đã cam kết; vượt kỳ nào là vượt', () => {
    const month = { envelopeId: 'm', periodKind: 'MONTH' as const, periodStart: '2026-12-01', amount: 10_000_000n, actual: 4_000_000n, committed: 3_000_000n };
    const quarter = { envelopeId: 'q', periodKind: 'QUARTER' as const, periodStart: '2026-10-01', amount: 30_000_000n, actual: 26_000_000n, committed: 2_000_000n };
    expect(budgetAvailable(month)).toBe(3_000_000n);
    expect(budgetUsedPct(month)).toBe(70);
    const ok = budgetVerdict(2_000_000n, [month, quarter]);
    expect(ok.ok).toBe(true);
    expect(ok.tightest?.envelopeId).toBe('q');
    const over = budgetVerdict(2_500_000n, [month, quarter]);
    expect(over.ok).toBe(false);
    expect(over.positions.find((p) => p.envelopeId === 'q')?.over).toBe(true);
    expect(over.positions.find((p) => p.envelopeId === 'm')?.over).toBe(false);
    const none = budgetVerdict(99n, []);
    expect(none).toMatchObject({ configured: false, ok: true });
  });
});

describe('Phase 114: công tơ mét, nhiên liệu', () => {
  const base = { lastEnd: 10_000, expectedKm: 40, routeTolerancePct: 15, gapToleranceKm: 5, maxTripKm: 500 };
  it('chuyến hợp lệ, vượt tuyến chuẩn, khoảng trống công tơ', () => {
    expect(checkTrip({ ...base, start: 10_000, end: 10_042 })).toMatchObject({ ok: true, distanceKm: 42, gapKm: 0, overBaseline: false, overPct: 5 });
    expect(checkTrip({ ...base, start: 10_003, end: 10_050 })).toMatchObject({ ok: true, distanceKm: 47, gapKm: 3, gapFlag: false, overBaseline: true, overPct: 17.5 });
    expect(checkTrip({ ...base, start: 10_020, end: 10_060 })).toMatchObject({ gapKm: 20, gapFlag: true });
    expect(checkTrip({ ...base, lastEnd: null, expectedKm: null, start: 5, end: 9 })).toMatchObject({ ok: true, gapKm: 0, overBaseline: false, overPct: null });
  });
  it('công tơ lùi, đảo số, chuyến quá dài', () => {
    expect(checkTrip({ ...base, start: 9_990, end: 10_030 })).toMatchObject({ ok: false, code: 'ODOMETER_BACKWARDS' });
    expect(checkTrip({ ...base, start: 10_030, end: 10_030 })).toMatchObject({ ok: false, code: 'ODOMETER_ORDER' });
    expect(checkTrip({ ...base, start: 10_000, end: 10_900 })).toMatchObject({ ok: false, code: 'TRIP_TOO_LONG' });
  });
  it('đầy bình đến đầy bình, lần đổ không đầy cộng vào đoạn sau', () => {
    const segs = fuelSegments([
      { id: 'a', odometer: 1_000, liters: 40, fullTank: true, filledAt: '2026-12-01T08:00:00Z' },
      { id: 'b', odometer: 1_200, liters: 10, fullTank: false, filledAt: '2026-12-03T08:00:00Z' },
      { id: 'c', odometer: 1_400, liters: 26, fullTank: true, filledAt: '2026-12-05T08:00:00Z' },
      { id: 'd', odometer: 1_700, liters: 30, fullTank: true, filledAt: '2026-12-08T08:00:00Z' },
    ]);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ toFillId: 'c', km: 400, liters: 36, l100: 9 });
    expect(segs[1]).toMatchObject({ toFillId: 'd', km: 300, liters: 30, l100: 10 });
    expect(fuelL100(segs)).toBe(9.43);
    expect(fuelVariancePct(10, 8.5)).toBe(17.6);
    expect(fuelVariancePct(9, 8.5)).toBe(5.9);
    expect(fuelVariancePct(null, 8)).toBeNull();
    // chưa có lần đầy bình mở đầu: chưa tính được
    expect(fuelSegments([{ id: 'x', odometer: 10, liters: 5, fullTank: false, filledAt: '2026-12-01T00:00:00Z' }])).toEqual([]);
  });
});

describe('Phase 115: chấm điểm nhà cung cấp, 3 báo giá', () => {
  it('điểm có trọng số, thiếu dữ liệu, dưới ngưỡng', () => {
    const s = vendorScore({ deliveries: 10, onTime: 6, receipts: 10, qualityPass: 8, invoices: 4, priceMatched: 2 });
    // 60×40 + 80×35 + 50×25 = 2400 + 2800 + 1250 = 6450 / 100
    expect(s).toMatchObject({ score: 65, onTimePct: 60, qualityPct: 80, priceStabilityPct: 50, underperforming: true, enoughData: true });
    const noInvoices = vendorScore({ deliveries: 4, onTime: 4, receipts: 4, qualityPass: 3, invoices: 0, priceMatched: 0 });
    // (100×40 + 75×35) / 75 = 88.33
    expect(noInvoices).toMatchObject({ score: 88, priceStabilityPct: null, underperforming: false });
    expect(vendorScore({ deliveries: 2, onTime: 0, receipts: 2, qualityPass: 0, invoices: 0, priceMatched: 0 })).toMatchObject({ score: null, enoughData: false, underperforming: false });
    expect(parseVendorWeights('50:30:20')).toEqual({ onTime: 50, quality: 30, price: 20 });
    expect(parseVendorWeights('x')).toEqual({ onTime: 40, quality: 35, price: 25 });
  });

  it('dưới ngưỡng không cần; cộng đơn mở cùng nhà cung cấp để chống chia nhỏ', () => {
    const q = (supplierId: string, total: bigint, validUntil: string | null = null) => ({ supplierId, total, validUntil });
    const base = { threshold: 20_000_000n, minQuotes: 3, today: '2026-12-13' };
    expect(rfqVerdict({ ...base, orderTotal: 15_000_000n, windowTotal: 0n, supplierId: 'A', quotes: [] })).toEqual({ required: false });
    const split = rfqVerdict({ ...base, orderTotal: 15_000_000n, windowTotal: 6_000_000n, supplierId: 'A', quotes: [] });
    expect(split).toMatchObject({ required: true, ok: false, code: 'RFQ_REQUIRED', quoteCount: 0 });
    // báo giá hết hạn không tính; hai báo giá cùng nhà cung cấp tính một
    const expired = rfqVerdict({ ...base, orderTotal: 25_000_000n, windowTotal: 0n, supplierId: 'A', quotes: [q('A', 25_000_000n), q('A', 24_000_000n), q('B', 26_000_000n), q('C', 23_000_000n, '2026-12-01')] });
    expect(expired).toMatchObject({ ok: false, code: 'RFQ_REQUIRED', quoteCount: 2 });
    const ok = rfqVerdict({ ...base, orderTotal: 24_000_000n, windowTotal: 0n, supplierId: 'A', quotes: [q('A', 24_000_000n), q('B', 26_000_000n), q('C', 23_000_000n, '2026-12-31')] });
    expect(ok).toMatchObject({ required: true, ok: true, quoteCount: 3, cheapest: false, chosenTotal: 24_000_000n, lowestTotal: 23_000_000n });
    expect(rfqVerdict({ ...base, orderTotal: 24_500_000n, windowTotal: 0n, supplierId: 'A', quotes: [q('A', 24_000_000n), q('B', 26_000_000n), q('C', 23_000_000n)] })).toMatchObject({ ok: false, code: 'RFQ_ORDER_ABOVE_QUOTE' });
    expect(rfqVerdict({ ...base, orderTotal: 24_000_000n, windowTotal: 0n, supplierId: 'D', quotes: [q('A', 24_000_000n), q('B', 26_000_000n), q('C', 23_000_000n)] })).toMatchObject({ ok: false, code: 'RFQ_SUPPLIER_NOT_QUOTED' });
  });
});

describe('Phase 116: QR lượt ở, hạn 15 phút', () => {
  it('nhận dạng mã và trạng thái hạn', () => {
    expect(STAY_PASS_TOKEN.test('a'.repeat(32))).toBe(true);
    expect(isConciergeToken('b'.repeat(20))).toBe(true);
    expect(isConciergeToken('c'.repeat(24))).toBe(false);
    const due = Date.parse('2026-12-13T10:15:00Z');
    expect(slaState({ slaDueAt: due, acknowledgedAt: null }, Date.parse('2026-12-13T10:00:00Z'))).toBe('ON_TIME');
    expect(slaState({ slaDueAt: due, acknowledgedAt: null }, Date.parse('2026-12-13T10:12:00Z'))).toBe('DUE_SOON');
    expect(slaState({ slaDueAt: due, acknowledgedAt: null }, Date.parse('2026-12-13T10:16:00Z'))).toBe('OVERDUE');
    expect(slaState({ slaDueAt: due, acknowledgedAt: Date.parse('2026-12-13T10:14:00Z') }, Date.now())).toBe('MET');
    expect(slaState({ slaDueAt: due, acknowledgedAt: Date.parse('2026-12-13T10:20:00Z') }, Date.now())).toBe('MISSED');
  });
});
