import { describe, expect, it } from 'vitest';
import { evaluateWaterQc, mealsEnded, needsQuietRoom } from './ops';

describe('Phase 85 khách cần yên tĩnh', () => {
  it('VIP, thẻ, sở thích, yêu cầu đặc biệt', () => {
    expect(needsQuietRoom({ vip: 'V1' }).quiet).toBe(true);
    expect(needsQuietRoom({ tags: ['QUIET'] }).quiet).toBe(true);
    expect(needsQuietRoom({ tags: ['yên tĩnh'] }).quiet).toBe(true);
    expect(needsQuietRoom({ preferences: 'Phòng tầng cao, yên tĩnh' }).quiet).toBe(true);
    expect(needsQuietRoom({}, 'Please a quiet room').quiet).toBe(true);
    expect(needsQuietRoom({ vip: ' ', tags: ['honeymoon'], preferences: 'giường đôi' }, 'late check-in').quiet).toBe(false);
  });
});

describe('Phase 86 kiểm lô nước', () => {
  it('đạt / không đạt', () => {
    expect(evaluateWaterQc({ ph: 7.2, tdsPpm: 40, sterilization: 'UV', sterilizationOk: true })).toEqual({ passed: true, issues: [] });
    const r = evaluateWaterQc({ ph: 9, tdsPpm: 800, sterilization: 'UV', sterilizationOk: false });
    expect(r.passed).toBe(false);
    expect(r.issues).toHaveLength(3);
    expect(evaluateWaterQc({ ph: 7, tdsPpm: 10, sterilization: 'X', sterilizationOk: true }).passed).toBe(false);
  });
  it('bữa đã kết thúc theo giờ VN', () => {
    expect(mealsEnded(new Date('2026-12-12T04:00:00Z'), '2026-12-12')).toEqual(['BREAKFAST']); // 11:00 VN
    expect(mealsEnded(new Date('2026-12-12T15:30:00Z'), '2026-12-12')).toEqual(['BREAKFAST', 'LUNCH', 'DINNER']);
    expect(mealsEnded(new Date('2026-12-11T23:00:00Z'), '2026-12-12')).toEqual([]);
  });
});
