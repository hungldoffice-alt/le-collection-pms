import { describe, expect, it } from 'vitest';
import { briefingDue, dailyTarget, healthScore, privacyDueAt } from './governance';

describe('Phase 97-99', () => {
  it('hạn yêu cầu dữ liệu 72 giờ', () => {
    expect(privacyDueAt(new Date('2027-01-01T00:00:00Z')).toISOString()).toBe('2027-01-04T00:00:00.000Z');
  });
  it('điểm sức khoẻ thiết bị', () => {
    expect(healthScore({ ageMonths: 0, lifeMonths: 120, daysSinceService: 0, intervalDays: 90, faults90: 0 }).score).toBe(100);
    // mới bảo dưỡng giữa chu kỳ, nửa đời, không hỏng: 100 − 15 − 5 = 80
    expect(healthScore({ ageMonths: 60, lifeMonths: 120, daysSinceService: 45, intervalDays: 90, faults90: 0 }).score).toBe(80);
    // già, quá hạn gấp đôi, hỏng 2 lần: 100 − 30 − 35 − 20 = 15
    expect(healthScore({ ageMonths: 150, lifeMonths: 120, daysSinceService: 200, intervalDays: 90, faults90: 2 }).score).toBe(15);
    expect(healthScore({ ageMonths: 200, lifeMonths: 60, daysSinceService: 900, intervalDays: 30, faults90: 9 }).score).toBe(0);
  });
  it('giờ gửi bản tin, chỉ tiêu ngày', () => {
    expect(briefingDue(new Date('2027-01-10T00:20:00Z'))).toEqual({ day: '2027-01-10', due: false }); // 07:20 VN
    expect(briefingDue(new Date('2027-01-10T00:31:00Z'))).toEqual({ day: '2027-01-10', due: true });
    expect(dailyTarget(3_100_000_000n, '2027-01')).toBe(100_000_000n);
  });
});
