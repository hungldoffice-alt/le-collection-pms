import { describe, expect, it } from 'vitest';
import { rotationSpread, spaQualified, spaRoomsFor, spaRotation } from './spa-ops';
import { breakfastForecast, breakfastForecastDue, foodCostFlag, foodCostThreshold, foodCostVariancePct, forecastAccuracyPct, previousWeek } from './fnb-forecast';
import { leaseMonthAccrual, leaseMonths, leaseRentOn, leaseStepsError, type LeaseTerms } from './lease-engine';
import { biStatementTimeoutMs, channelLabel, findPii, profitCenterOf, profitCenterOfIc, sharePct, stripPii, WALK_IN_CHANNEL } from './bi-drill';

describe('Phase 125: spa 3 nguồn lực, xoay tua', () => {
  it('kỹ năng: chưa khai báo = làm được mọi dịch vụ', () => {
    expect(spaQualified(undefined, 's1')).toBe(true);
    expect(spaQualified(new Set(), 's1')).toBe(true);
    expect(spaQualified(new Set(['s1']), 's1')).toBe(true);
    expect(spaQualified(new Set(['s2']), 's1')).toBe(false);
  });
  it('phòng: đủ chỗ, VIP, phòng nhỏ và phòng thường trước', () => {
    const rooms = [
      { id: 'v', name: 'VIP đôi', capacity: 2, isVip: true },
      { id: 'd', name: 'Phòng đôi', capacity: 2, isVip: false },
      { id: 'a', name: 'Phòng 1', capacity: 1, isVip: false },
    ];
    expect(spaRoomsFor(rooms, 1, false).map((r) => r.id)).toEqual(['a', 'd', 'v']);
    expect(spaRoomsFor(rooms, 2, false).map((r) => r.id)).toEqual(['d', 'v']);
    expect(spaRoomsFor(rooms, 2, true).map((r) => r.id)).toEqual(['v']);
    expect(spaRoomsFor(rooms, 1, true).map((r) => r.id)).toEqual(['v']);
  });
  it('xoay tua: khách yêu cầu không tính tua, ít tua trước, bằng tua thì ai nhận tua sớm hơn trước', () => {
    const t = [{ id: 'A', name: 'An' }, { id: 'B', name: 'Bình' }, { id: 'C', name: 'Cúc' }];
    const rows = spaRotation(t, [
      { therapistId: 'A', startsAt: '2026-12-12T03:00:00Z', minutes: 60, requested: false },
      { therapistId: 'A', startsAt: '2026-12-12T05:00:00Z', minutes: 60, requested: true },
      { therapistId: 'B', startsAt: '2026-12-12T02:00:00Z', minutes: 60, requested: false },
      { therapistId: 'X', startsAt: '2026-12-12T02:00:00Z', minutes: 60, requested: false },
    ]);
    expect(rows.map((r) => r.therapistId)).toEqual(['C', 'B', 'A']);
    expect(rows.find((r) => r.therapistId === 'A')).toMatchObject({ turns: 1, requested: 1, minutes: 60 });
    expect(rotationSpread(rows)).toBe(1);
    expect(rotationSpread([])).toBe(0);
  });
});

describe('Phase 126: dự báo ăn sáng, giá vốn tuần', () => {
  it('chỉ đặt phòng kèm ăn sáng, chia đang ở / dự kiến đến, gói bữa, quốc tịch', () => {
    const f = breakfastForecast([
      { kind: 'IN_HOUSE', mealPlan: 'BB', adults: 2, children: 1, nationality: 'KR' },
      { kind: 'IN_HOUSE', mealPlan: 'RO', adults: 2, children: 0, nationality: 'KR' },
      { kind: 'ARRIVAL', mealPlan: 'HB', adults: 2, children: 0, nationality: 'vn' },
      { kind: 'ARRIVAL', mealPlan: 'FB', adults: 1, children: 0, nationality: null },
    ]);
    expect(f).toMatchObject({ rooms: 3, adults: 5, children: 1, inHouse: { rooms: 1, adults: 2, children: 1 }, arrivals: { rooms: 2, adults: 3, children: 0 } });
    expect(f.byMealPlan.BB).toEqual({ rooms: 1, adults: 2, children: 1 });
    expect(f.byMealPlan.RO).toBeUndefined();
    expect(f.byNationality.map((n) => n.label)).toEqual(['Hàn Quốc', 'Việt Nam', 'Chưa rõ']);
    const many = breakfastForecast(Array.from({ length: 10 }, (_, i) => ({ kind: 'IN_HOUSE' as const, mealPlan: 'BB', adults: 1, children: 0, nationality: `X${i}` })), 3);
    expect(many.byNationality).toHaveLength(4);
    expect(many.byNationality[3]).toMatchObject({ code: 'OTHER', adults: 7 });
  });
  it('giờ dự báo theo giờ Việt Nam, ngày phục vụ là ngày mai', () => {
    expect(breakfastForecastDue(Date.parse('2026-12-12T10:59:00Z'))).toEqual({ due: false, today: '2026-12-12', serviceDate: '2026-12-13' });
    expect(breakfastForecastDue(Date.parse('2026-12-12T11:00:00Z'))).toMatchObject({ due: true });
    expect(breakfastForecastDue(Date.parse('2026-12-12T17:30:00Z'), 'xx')).toEqual({ due: false, today: '2026-12-13', serviceDate: '2026-12-14' });
    expect(forecastAccuracyPct(40, 38)).toBe(95);
    expect(forecastAccuracyPct(0, 3)).toBeNull();
  });
  it('chênh lệch giá vốn: ngưỡng 3% theo hai chiều, có xuất mà không có định mức', () => {
    expect(foodCostThreshold(undefined)).toBe(3);
    expect(foodCostThreshold('5')).toBe(5);
    expect(foodCostThreshold('0')).toBe(3);
    expect(foodCostVariancePct(1_000_000n, 1_031_000n)).toBe(3.1);
    expect(foodCostFlag(1_000_000n, 1_030_000n, 3)).toBe(false);
    expect(foodCostFlag(1_000_000n, 1_031_000n, 3)).toBe(true);
    expect(foodCostFlag(1_000_000n, 960_000n, 3)).toBe(true);
    expect(foodCostFlag(0n, 50_000n, 3)).toBe(true);
    expect(foodCostFlag(0n, 0n, 3)).toBe(false);
    expect(previousWeek('2026-12-14')).toEqual({ from: '2026-12-07', to: '2026-12-13' }); // thứ Hai
    expect(previousWeek('2026-12-13')).toEqual({ from: '2026-11-30', to: '2026-12-06' }); // Chủ nhật
  });
});

describe('Phase 127: hợp đồng thuê', () => {
  const base: LeaseTerms = { startDate: '2026-03-16', endDate: '2031-03-15', monthlyRent: 100_000_000n, escalationBp: 500, escalationEveryMonths: 12 };
  it('bậc tăng giá: kiểm tra và cộng dồn, thay cho tăng đều', () => {
    expect(leaseStepsError([{ afterMonths: 24, increaseBp: 500 }, { afterMonths: 12, increaseBp: 500 }])).toMatch(/tăng dần/);
    expect(leaseStepsError([{ afterMonths: 0, increaseBp: 500 }])).toMatch(/1 đến 600/);
    expect(leaseStepsError([{ afterMonths: 12, increaseBp: 20000 }])).toMatch(/100%/);
    expect(leaseStepsError([])).toBeNull();
    expect(leaseRentOn(base, '2027-03-16')).toBe(105_000_000n);
    const steps = { ...base, stepSchedule: [{ afterMonths: 24, increaseBp: 500 }, { afterMonths: 36, increaseBp: 700 }] };
    expect(leaseRentOn(steps, '2027-03-16')).toBe(100_000_000n);
    expect(leaseRentOn(steps, '2028-03-16')).toBe(105_000_000n);
    expect(leaseRentOn(steps, '2029-03-16')).toBe(112_350_000n);
    expect(leaseRentOn(steps, '2026-03-15')).toBe(0n);
  });
  it('trích tháng: chia theo ngày, miễn tiền thuê, % doanh thu vượt ngưỡng', () => {
    // tháng đầu: thuê từ 16/3 (16 ngày / 31), miễn tiền thuê đến 31/3
    const t = { ...base, rentFreeUntil: '2026-04-15', revenueShareBp: 300, revenueShareThreshold: 1_000_000_000n };
    const mar = leaseMonthAccrual(t, '2026-03', 0n);
    expect(mar).toMatchObject({ leasedDays: 16, rentFreeDays: 16, baseRent: 0n, revenueShare: 0n, total: 0n });
    const apr = leaseMonthAccrual(t, '2026-04', 1_500_000_000n);
    expect(apr).toMatchObject({ leasedDays: 30, rentFreeDays: 15, baseRent: 50_000_000n, threshold: 1_000_000_000n, revenueShare: 15_000_000n, total: 65_000_000n });
    const may = leaseMonthAccrual(t, '2026-05', 900_000_000n);
    expect(may).toMatchObject({ baseRent: 100_000_000n, revenueShare: 0n });
    // tháng có bậc tăng giữa tháng: 15 ngày giá cũ + 16 ngày giá mới
    const m27 = leaseMonthAccrual(base, '2027-03', null);
    expect(m27.segments.map((s) => [s.days, s.monthlyRent])).toEqual([[15, 100_000_000n], [16, 105_000_000n]]);
    expect(m27.baseRent).toBe((15n * 100_000_000n + 16n * 105_000_000n + 15n) / 31n);
    expect(leaseMonths(base, '2026-01', '2026-05')).toEqual(['2026-03', '2026-04', '2026-05']);
  });
});

describe('Phase 128: BI nhiều chiều, không dữ liệu cá nhân', () => {
  it('trung tâm lợi nhuận và kênh', () => {
    expect(profitCenterOf('ROOMS', 'ROOM')).toBe('ROOMS');
    expect(profitCenterOf('MINIBAR', 'MINIBAR')).toBe('FB');
    expect(profitCenterOf('OOD', 'LAUNDRY')).toBe('LAUNDRY');
    expect(profitCenterOf('OOD', 'TRANSFER')).toBe('OTHER');
    expect(profitCenterOfIc('WATER_20L')).toBe('WATER');
    expect(channelLabel(null)).toBe(WALK_IN_CHANNEL);
    expect(channelLabel(' Booking.com ')).toBe('Booking.com');
    expect(sharePct(25n, 200n)).toBe(12.5);
    expect(sharePct(1n, 0n)).toBeNull();
  });
  it('bỏ khoá cá nhân đệ quy, tìm khoá sót', () => {
    const x = { rows: [{ key: 'LE_LODGE', revenue: '1', guest_name: 'Nguyễn A', meta: { phone: '090', ID_number: '0123' } }], fullName: 'B' };
    expect(findPii(x)).toEqual(['$.rows[0].guest_name', '$.rows[0].meta.phone', '$.rows[0].meta.ID_number', '$.fullName']);
    const y = stripPii(x);
    expect(y).toEqual({ rows: [{ key: 'LE_LODGE', revenue: '1', meta: {} }] });
    expect(findPii(y)).toEqual([]);
    expect(biStatementTimeoutMs(undefined)).toBe(15000);
    expect(biStatementTimeoutMs('500')).toBe(15000);
    expect(biStatementTimeoutMs('30000')).toBe(30000);
  });
});
