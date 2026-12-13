import { describe, expect, it } from 'vitest';
import {
  actingActive, actingWindowError, burnVelocityReason, earnVelocityReason, heatGrid, keyRoleCoverage, likelihoodFromCount, LOYALTY_VELOCITY_DEFAULT,
  promoConcentration, promoRuleLimited, recallLineClosed, recallRecipients, riskLevel, riskScore, sameIdentity, treatmentIssues,
} from './index';

describe('Phase 157: chống lạm dụng khuyến mãi, điểm thưởng', () => {
  it('đối chiếu danh tính theo số giấy tờ hoặc số điện thoại', () => {
    expect(sameIdentity({ phoneE164: '+84901234567', idNumberNorm: null }, { phoneE164: '+84901234567', idNumberNorm: '001' })).toEqual(['PHONE']);
    expect(sameIdentity({ phoneE164: '+84901', idNumberNorm: '079201000001' }, { phoneE164: '+84902', idNumberNorm: '079201000001' })).toEqual(['ID']);
    expect(sameIdentity({ phoneE164: null, idNumberNorm: null }, { phoneE164: null, idNumberNorm: null })).toEqual([]);
    expect(promoRuleLimited('FIRST_STAY')).toBe(true);
    expect(promoRuleLimited('UNLIMITED')).toBe(false);
  });
  it('tỷ lệ giảm giá tay trong ca: lớn hơn 5% và đủ số bill mới cảnh báo', () => {
    expect(promoConcentration({ settled: 40, discounted: 2, thresholdPct: 5, minSettled: 20 })).toEqual({ ratioPct: 5, breach: false });
    expect(promoConcentration({ settled: 40, discounted: 3, thresholdPct: 5, minSettled: 20 })).toEqual({ ratioPct: 7.5, breach: true });
    expect(promoConcentration({ settled: 10, discounted: 3, thresholdPct: 5, minSettled: 20 }).breach).toBe(false);
    expect(promoConcentration({ settled: 0, discounted: 0, thresholdPct: 5, minSettled: 20 })).toEqual({ ratioPct: null, breach: false });
  });
  it('trần tích / dùng điểm mỗi ngày', () => {
    const c = LOYALTY_VELOCITY_DEFAULT;
    expect(earnVelocityReason({ count: 0, points: 0n }, 1000n, c)).toBeNull();
    expect(earnVelocityReason({ count: 5, points: 100n }, 10n, c)).toMatch(/5 lần/);
    expect(earnVelocityReason({ count: 1, points: 19_500n }, 600n, c)).toMatch(/vượt trần 20000/);
    expect(burnVelocityReason({ count: 3, value: 0n }, 1n, c)).toMatch(/3 lần/);
    expect(burnVelocityReason({ count: 1, value: 4_000_000n }, 1_000_001n, c)).toMatch(/vượt trần/);
    expect(burnVelocityReason({ count: 1, value: 4_000_000n }, 1_000_000n, c)).toBeNull();
    expect(earnVelocityReason({ count: 99, points: 10n ** 9n }, 1n, { ...c, earnMaxFolios: 0, earnMaxPoints: 0n })).toBeNull();
  });
});

describe('Phase 158: truy xuất lô nước, thu hồi', () => {
  it('nhật ký xử lý nước: RO, UV, ozone', () => {
    expect(treatmentIssues({ roFeedTds: 300, roPermeateTds: 12, uvOk: true, uvLampHours: 2000, ozonePpm: 0.3 })).toEqual([]);
    const i = treatmentIssues({ roFeedTds: 300, roPermeateTds: 60, uvOk: false, uvLampHours: 9500, ozonePpm: 0.6 });
    expect(i).toHaveLength(5);
    expect(i[1]).toMatch(/80% muối/);
  });
  it('gom nơi nhận của lô để lập danh sách thu hồi', () => {
    const r = recallRecipients([
      { accountId: 'a', label: 'Le Garden', counterpartyPropertyId: 'G', customerName: null, moveDate: '2026-12-02', qty: 10 },
      { accountId: 'b', label: 'Quán X', counterpartyPropertyId: null, customerName: 'quán x', moveDate: '2026-12-01', qty: 30 },
      { accountId: 'a', label: 'Le Garden', counterpartyPropertyId: 'G', customerName: null, moveDate: '2026-12-01', qty: 5 },
    ]);
    expect(r.map((x) => [x.accountId, x.deliveredQty, x.firstDeliveredOn, x.lastDeliveredOn, x.deliveries])).toEqual([['b', 30, '2026-12-01', '2026-12-01', 1], ['a', 15, '2026-12-01', '2026-12-02', 2]]);
    expect(recallLineClosed('RETRIEVED')).toBe(true);
    expect(recallLineClosed('NOTIFIED')).toBe(false);
  });
});

describe('Phase 159: người dự phòng vị trí then chốt, quyền thay', () => {
  it('phủ người dự phòng', () => {
    expect(keyRoleCoverage([], '2026-12-13').flag).toBe('NO_PRIMARY');
    expect(keyRoleCoverage([{ kind: 'PRIMARY', employeeId: 'e1', active: true, validUntil: null }], '2026-12-13').flag).toBe('ZERO_BACKUP_COVERAGE');
    // dự phòng chính là người chính, hoặc chứng nhận hết hạn, hoặc đã nghỉ: không tính
    expect(keyRoleCoverage([
      { kind: 'PRIMARY', employeeId: 'e1', active: true, validUntil: null },
      { kind: 'BACKUP', employeeId: 'e1', active: true, validUntil: null },
      { kind: 'BACKUP', employeeId: 'e2', active: true, validUntil: '2026-12-12' },
      { kind: 'BACKUP', employeeId: 'e3', active: false, validUntil: null },
    ], '2026-12-13').flag).toBe('ZERO_BACKUP_COVERAGE');
    expect(keyRoleCoverage([
      { kind: 'PRIMARY', employeeId: 'e1', active: true, validUntil: null },
      { kind: 'BACKUP', employeeId: 'e2', active: true, validUntil: '2026-12-13' },
    ], '2026-12-13')).toEqual({ primaries: 1, backups: 1, flag: 'OK' });
  });
  it('khung thời gian quyền thay', () => {
    const now = new Date('2026-12-13T03:00:00Z');
    expect(actingWindowError(now, new Date('2026-12-20T03:00:00Z'), now)).toBeNull();
    expect(actingWindowError(now, new Date('2027-01-20T03:00:00Z'), now)).toMatch(/tối đa 30 ngày/);
    expect(actingWindowError(new Date('2026-12-10T00:00:00Z'), new Date('2026-12-20T00:00:00Z'), now)).toMatch(/lùi/);
    expect(actingWindowError(now, now, now)).toMatch(/sau thời điểm bắt đầu/);
    const d = { startsAt: now, endsAt: new Date('2026-12-14T03:00:00Z'), revokedAt: null };
    expect(actingActive(d, new Date('2026-12-13T12:00:00Z'))).toBe(true);
    expect(actingActive(d, new Date('2026-12-14T03:00:00Z'))).toBe(false);
    expect(actingActive({ ...d, revokedAt: now }, new Date('2026-12-13T12:00:00Z'))).toBe(false);
  });
});

describe('Phase 160: bản đồ nhiệt rủi ro', () => {
  it('điểm, mức, lưới', () => {
    expect(riskScore(5, 5)).toBe(25);
    expect(riskScore(9, 0)).toBe(5);
    expect([riskLevel(4), riskLevel(5), riskLevel(12), riskLevel(20)]).toEqual(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
    expect([0, 1, 2, 4, 8, 15, 99].map((n) => likelihoodFromCount(n))).toEqual([0, 1, 2, 3, 4, 5, 5]);
    const g = heatGrid([{ likelihood: 1, impact: 5 }, { likelihood: 1, impact: 5 }, { likelihood: 4, impact: 2 }, { likelihood: 0, impact: 3 }]);
    expect(g[4][0]).toBe(2);
    expect(g[1][3]).toBe(1);
    expect(g.flat().reduce((a, b) => a + b, 0)).toBe(3);
  });
});
