import { describe, expect, it } from 'vitest';
import { isStatutoryPermit, nextWorkday, obligationsDue, parseHolidays, periodLabel, receiptRefError, statutoryDue, statutoryRawDue, statutoryStage, STATUTORY_PERMIT_STAGES } from './statutory';
import { avgWashCycles, linenLifecycle, linenPar, linenParAlertPct, linenReceiveSplit, parLabel } from './linen-par';
import { allocateRedemption, loyaltyClearingAccounts, loyaltyConfig, loyaltyEarn, loyaltyExpiry } from './loyalty';
import { connectorStatus, failureRatePct, healthLimits, needsResync, shouldEscalate } from './integration-health';
import { buildJournal, LEDGER_ACCOUNTS } from './journal';

describe('Phase 129: lịch nghĩa vụ định kỳ', () => {
  it('hạn theo luật trước khi lùi ngày nghỉ', () => {
    expect(statutoryRawDue('VAT', '2026-11')).toBe('2026-12-20');
    expect(statutoryRawDue('FCT', '2026-12')).toBe('2027-01-20');
    expect(statutoryRawDue('VAT', '2026-Q4')).toBe('2027-01-31');
    expect(statutoryRawDue('PIT', '2027-Q1')).toBe('2027-04-30');
    expect(statutoryRawDue('CIT_PROVISIONAL', '2026-Q4')).toBe('2027-01-30');
    expect(statutoryRawDue('SOCIAL_INSURANCE', '2026-12')).toBe('2027-01-31');
    expect(statutoryRawDue('SOCIAL_INSURANCE', '2027-01')).toBe('2027-02-28');
    expect(statutoryRawDue('CIT_ANNUAL', '2026')).toBe('2027-03-31');
    expect(statutoryRawDue('CIT_ANNUAL', '2027', 6)).toBe('2027-09-30');
    expect(statutoryRawDue('PIT_ANNUAL', '2027', 6)).toBe('2028-03-31'); // TNCN luôn theo năm dương lịch
    expect(statutoryRawDue('FINANCIAL_STATEMENTS', '2026')).toBe('2027-03-31');
    expect(statutoryRawDue('FINANCIAL_STATEMENTS', '2027')).toBe('2028-03-30'); // 2028 nhuận
  });
  it('lùi sang ngày làm việc kế tiếp: cuối tuần, lễ cố định, lễ khai thêm', () => {
    expect(nextWorkday('2026-12-20')).toBe('2026-12-21'); // Chủ nhật
    expect(nextWorkday('2027-01-30')).toBe('2027-02-01'); // thứ Bảy
    expect(nextWorkday('2027-01-01')).toBe('2027-01-04'); // lễ, rồi cuối tuần
    expect(nextWorkday('2027-04-30')).toBe('2027-05-03'); // 30/4, 1/5, Chủ nhật
    const h = parseHolidays('2027-02-08, 2027-02-09 x');
    expect([...h]).toEqual(['2027-02-08', '2027-02-09']);
    expect(nextWorkday('2027-02-08', h)).toBe('2027-02-10');
    expect(statutoryDue('VAT', '2026-11')).toBe('2026-12-21');
    expect(statutoryDue('CIT_PROVISIONAL', '2026-Q4')).toBe('2027-02-01');
  });
  it('sinh kỳ theo hồ sơ thuế, không tạo kỳ đã qua', () => {
    const p = { vatPeriod: 'MONTHLY' as const, pitPeriod: 'QUARTERLY' as const, fctEnabled: true, siEnabled: true, fiscalYearEndMonth: 12 };
    const due = obligationsDue(p, '2026-12-13', 100);
    expect(due.every((d) => d.dueDate >= '2026-12-13' && d.dueDate <= '2027-03-23')).toBe(true);
    const keys = due.map((d) => `${d.kind}:${d.period}`);
    expect(keys).toEqual(expect.arrayContaining(['VAT:2026-11', 'VAT:2026-12', 'VAT:2027-01', 'FCT:2026-11', 'SOCIAL_INSURANCE:2026-11', 'SOCIAL_INSURANCE:2026-12', 'PIT:2026-Q4', 'CIT_PROVISIONAL:2026-Q4']));
    expect(keys).not.toContain('VAT:2026-10'); // hạn 20/11 đã qua
    expect(keys).not.toContain('PIT:2026-11'); // TNCN khai quý
    expect(keys).not.toContain('CIT_ANNUAL:2026'); // 31/03/2027 ngoài 100 ngày
    expect(new Set(keys).size).toBe(keys.length);
    const q = obligationsDue({ ...p, vatPeriod: 'QUARTERLY', fctEnabled: false, siEnabled: false }, '2027-01-02', 120).map((d) => `${d.kind}:${d.period}`);
    expect(q).toEqual(expect.arrayContaining(['VAT:2026-Q4', 'CIT_ANNUAL:2026', 'PIT_ANNUAL:2026', 'FINANCIAL_STATEMENTS:2026']));
    expect(q.some((k) => k.startsWith('FCT') || k.startsWith('SOCIAL'))).toBe(false);
  });
  it('mốc nhắc 30 / 15 / 3 / đến hạn; giấy phép thêm 15 và 3', () => {
    expect([45, 30, 20, 15, 10, 3, 1, 0, -5].map((d) => statutoryStage(d))).toEqual([null, 30, 30, 15, 15, 3, 3, 0, 0]);
    expect([25, 12, 5, 2].map((d) => statutoryStage(d, STATUTORY_PERMIT_STAGES))).toEqual([30, 15, 7, 3]);
    expect(isStatutoryPermit('BOTTLED_WATER_CONFORMITY')).toBe(true);
    expect(isStatutoryPermit('INSURANCE')).toBe(false);
  });
  it('phải có số biên nhận', () => {
    expect(receiptRefError('')).not.toBeNull();
    expect(receiptRefError('  ab ')).not.toBeNull();
    expect(receiptRefError('----')).not.toBeNull();
    expect(receiptRefError('11020260012345')).toBeNull();
    expect(periodLabel('2026-11')).toBe('11/2026');
    expect(periodLabel('2026-Q4')).toBe('Quý 4/2026');
    expect(periodLabel('2026')).toBe('Năm 2026');
  });
});

describe('Phase 130: định mức đồ vải, vòng đời', () => {
  it('định mức 3,0 lần, báo dưới 2,8 lần', () => {
    expect(linenParAlertPct(undefined)).toBe(280);
    expect(linenParAlertPct('abc')).toBe(280);
    const ok = linenPar({ usable: 300, rooms: 50, perRoomQty: 2, parPct: 300, alertPct: 280 });
    expect(ok).toEqual({ perTurn: 100, target: 300, ratioPct: 300, shortfall: 0, belowAlert: false });
    const low = linenPar({ usable: 275, rooms: 50, perRoomQty: 2, parPct: 300, alertPct: 280 });
    expect(low).toMatchObject({ ratioPct: 275, shortfall: 25, belowAlert: true });
    expect(linenPar({ usable: 10, rooms: 0, perRoomQty: 2, parPct: 300, alertPct: 280 }).ratioPct).toBeNull(); // spa không phòng
    expect(parLabel(280)).toBe('2,80 lần');
  });
  it('chia số nhận về: thiếu chờ ở xưởng, nhận dư lấy từ đồ giặt lại chuyến trước', () => {
    expect(linenReceiveSplit(100, 90, 3, 5)).toEqual({ shortage: 2, extraFromPlant: 0, pendingAtPlant: 7 });
    expect(linenReceiveSplit(100, 104, 0, 0)).toEqual({ shortage: -4, extraFromPlant: 4, pendingAtPlant: 0 });
  });
  it('tỷ lệ giặt lại, hao hụt, chi phí trên phòng có khách', () => {
    const r = linenLifecycle({ sent: 1000, cleanReturned: 950, rewash: 30, discarded: 15, lost: 5, unitCost: 120000n, occupiedRooms: 400 });
    expect(r).toEqual({ rewashBp: 300, lossBp: 200, writeOffValue: 2400000n, costPerOccupiedRoom: 6000n });
    expect(linenLifecycle({ sent: 0, cleanReturned: 0, rewash: 0, discarded: 0, lost: 0, unitCost: null, occupiedRooms: 0 })).toEqual({ rewashBp: null, lossBp: null, writeOffValue: 0n, costPerOccupiedRoom: null });
    expect(avgWashCycles(950, 300)).toBe(3.2);
    expect(avgWashCycles(5, 0)).toBeNull();
  });
});

describe('Phase 131: điểm thưởng', () => {
  const lines = [
    { usaliDept: 'ROOMS', revenueAccount: '5113', net: 3_000_000n },
    { usaliDept: 'FB', revenueAccount: '5113', net: 500_000n },
    { usaliDept: 'MISC', revenueAccount: '5113', net: 200_000n },
    { usaliDept: 'NONOP', revenueAccount: '3387', net: 1_000_000n },
  ];
  it('cấu hình mặc định tắt, 1%, 1.000 đ/điểm, 24 tháng', () => {
    expect(loyaltyConfig({})).toEqual({ enabled: false, defaultRateBp: 100, pointValue: 1000n, expiryMonths: 24 });
    expect(loyaltyConfig({ LOYALTY_ENABLED: 'on', LOYALTY_EARN_RATE_BP: '50000', LOYALTY_POINT_VALUE_VND: '0', LOYALTY_EXPIRY_MONTHS: '0' })).toEqual({ enabled: true, defaultRateBp: 100, pointValue: 1000n, expiryMonths: 0 });
  });
  it('tích trên doanh thu bộ phận có tỷ lệ, trừ phần công nợ đối tác', () => {
    const r = loyaltyEarn(lines, { ROOMS: 100, FB: 200 }, { total: 4_070_000n, excluded: 0n }, 1000n);
    expect(r).toMatchObject({ base: 3_500_000n, points: 40n, value: 40_000n, byAccount: [{ account: '5113', value: 40_000n }] });
    const half = loyaltyEarn(lines, { ROOMS: 100, FB: 200 }, { total: 4_000_000n, excluded: 2_000_000n }, 1000n);
    expect(half.points).toBe(20n);
    expect(loyaltyEarn(lines, { ROOMS: 100 }, { total: 1_000n, excluded: 1_000n }, 1000n).points).toBe(0n);
    expect(loyaltyEarn(lines, {}, { total: 4_000_000n, excluded: 0n }, 1000n).points).toBe(0n);
    const two = loyaltyEarn([{ usaliDept: 'ROOMS', revenueAccount: '5113', net: 1_000_000n }, { usaliDept: 'FB', revenueAccount: '5111', net: 1_000_000n }], { ROOMS: 100, FB: 100 }, { total: 2_200_000n, excluded: 0n }, 1000n);
    expect(two.value).toBe(20_000n);
    expect(two.byAccount.reduce((a, b) => a + b.value, 0n)).toBe(two.value);
  });
  it('trừ điểm theo lô, bội số giá trị điểm, thiếu điểm báo lỗi', () => {
    const lots = [
      { id: 'a', remainingPoints: 30n, pointValue: 1000n, earnPropertyId: 'A', expiresOn: '2027-01-31' },
      { id: 'b', remainingPoints: 50n, pointValue: 1000n, earnPropertyId: 'B', expiresOn: null },
    ];
    expect(allocateRedemption(lots, 45_000n)).toEqual([
      { lotId: 'a', earnPropertyId: 'A', points: 30n, value: 30_000n },
      { lotId: 'b', earnPropertyId: 'B', points: 15n, value: 15_000n },
    ]);
    expect(() => allocateRedemption(lots, 45_500n)).toThrow('bội số');
    expect(() => allocateRedemption(lots, 90_000n)).toThrow('80000');
    expect(() => allocateRedemption(lots, 0n)).toThrow();
  });
  it('bù trừ: cùng pháp nhân 336/136, khác pháp nhân 3388/1388; hạn dùng cuối tháng', () => {
    expect(loyaltyClearingAccounts(false)).toEqual({ earnSide: { debit: '3387', credit: '336' }, redeemSide: { debit: '136', credit: '3387' } });
    expect(loyaltyClearingAccounts(true).earnSide.credit).toBe('3388');
    expect(loyaltyExpiry('2026-12-13', 24)).toBe('2028-12-31');
    expect(loyaltyExpiry('2027-01-31', 1)).toBe('2027-02-28');
    expect(loyaltyExpiry('2026-12-13', 0)).toBeNull();
  });
  it('Night Audit: thu bằng điểm ghi Nợ 3387 / Có 131', () => {
    expect(LEDGER_ACCOUNTS.PAYMENT.LOYALTY).toBe('3387');
    const j = buildJournal([], [{ method: 'LOYALTY', amount: 40_000n }]);
    expect(j).toEqual([expect.objectContaining({ debitAccount: '3387', creditAccount: '131', amount: 40_000n })]);
  });
});

describe('Phase 132: sức khoẻ kết nối', () => {
  const lim = healthLimits({});
  it('ngưỡng mặc định 5 phút, báo quản trị sau 30 phút', () => {
    expect(lim).toEqual({ lagMinutes: 5, degradedFailPct: 10, downFailPct: 50, downLagMinutes: 30, escalateMinutes: 30, resyncMax: 20 });
    expect(healthLimits({ INTEGRATION_LAG_MINUTES: '0' }).lagMinutes).toBe(5);
  });
  it('trạng thái theo độ trễ và tỷ lệ lỗi', () => {
    expect(connectorStatus({ configured: false, lagMinutes: 99, ok24h: 0, failed24h: 9 }, lim)).toBe('NOT_CONFIGURED');
    expect(connectorStatus({ configured: true, lagMinutes: null, ok24h: 50, failed24h: 0 }, lim)).toBe('OK');
    expect(connectorStatus({ configured: true, lagMinutes: 6, ok24h: 50, failed24h: 0 }, lim)).toBe('DEGRADED');
    expect(connectorStatus({ configured: true, lagMinutes: 2, ok24h: 8, failed24h: 2 }, lim)).toBe('DEGRADED');
    expect(connectorStatus({ configured: true, lagMinutes: 31, ok24h: 50, failed24h: 0 }, lim)).toBe('DOWN');
    expect(connectorStatus({ configured: true, lagMinutes: 0, ok24h: 1, failed24h: 3 }, lim)).toBe('DOWN');
    expect(failureRatePct(0, 0)).toBeNull();
    expect(failureRatePct(2, 1)).toBe(33.3);
  });
  it('chỉ chạy lại hàng đợi của PMS; báo quản trị một lần', () => {
    expect(needsResync('EINVOICE', 6, lim)).toBe(true);
    expect(needsResync('EINVOICE', 5, lim)).toBe(false);
    expect(needsResync('OTA_CHANNEL', 60, lim)).toBe(false);
    const t0 = new Date('2026-12-13T00:00:00Z');
    expect(shouldEscalate(t0, null, new Date('2026-12-13T00:29:00Z'), lim)).toBe(false);
    expect(shouldEscalate(t0, null, new Date('2026-12-13T00:30:00Z'), lim)).toBe(true);
    expect(shouldEscalate(t0, t0, new Date('2026-12-13T02:00:00Z'), lim)).toBe(false);
  });
});
