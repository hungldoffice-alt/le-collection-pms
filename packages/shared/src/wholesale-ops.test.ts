import { describe, expect, it } from 'vitest';
import { focEligible, focWithinLimit, rebateAmount, rebateTier, replicaLagStatus, residenceStatus, spareShortfall, warrantyActive, warrantyRespondBy } from './wholesale-ops';

describe('Phase 105-108', () => {
  it('trạng thái khai báo lưu trú', () => {
    expect(residenceStatus({})).toBe('PENDING');
    expect(residenceStatus({ exportedAt: new Date() })).toBe('EXPORTED');
    expect(residenceStatus({ exportedAt: new Date(), declaredAt: new Date() })).toBe('SUBMITTED_ASM');
  });
  it('FOC 1/15, tối đa', () => {
    expect(focEligible(14, 15)).toBe(0);
    expect(focEligible(15, 15)).toBe(1);
    expect(focEligible(45, 15, 2)).toBe(2);
    expect(focEligible(45, null)).toBe(0);
    // 16 phòng-đêm, cho 1 miễn phí => còn 15 trả tiền => được 1
    expect(focWithinLimit(16, 0, 1, 15)).toBe(true);
    // 15 phòng-đêm, cho 1 => còn 14 => không đủ
    expect(focWithinLimit(15, 0, 1, 15)).toBe(false);
    expect(focWithinLimit(32, 1, 1, 15)).toBe(true);
    expect(focWithinLimit(32, 1, 1, 15, 1)).toBe(false);
  });
  it('bậc thưởng sản lượng', () => {
    const tiers = [{ minRoomNights: 500, rebateBp: 200 }, { minRoomNights: 200, rebateBp: 100 }];
    expect(rebateTier(tiers, 150)).toMatchObject({ bp: 0, toNext: 50 });
    expect(rebateTier(tiers, 250)).toMatchObject({ bp: 100, toNext: 250 });
    expect(rebateTier(tiers, 600)).toMatchObject({ bp: 200, toNext: null });
    expect(rebateAmount(1_000_000n, 150)).toBe(15_000n);
  });
  it('phụ tùng, bảo hành, RPO', () => {
    expect(spareShortfall(0, 1)).toBe(1);
    expect(spareShortfall(2, 1)).toBe(0);
    expect(warrantyActive('2027-01-10', new Date('2027-01-10T15:00:00Z'))).toBe(true);
    expect(warrantyActive('2027-01-10', new Date('2027-01-10T17:30:00Z'))).toBe(false);
    expect(warrantyRespondBy(new Date('2027-01-01T00:00:00Z'), 4)?.toISOString()).toBe('2027-01-01T04:00:00.000Z');
    expect(replicaLagStatus(30)).toBe('OK');
    expect(replicaLagStatus(200)).toBe('WARN');
    expect(replicaLagStatus(400)).toBe('BREACH');
    expect(replicaLagStatus(null)).toBe('UNKNOWN');
  });
});
