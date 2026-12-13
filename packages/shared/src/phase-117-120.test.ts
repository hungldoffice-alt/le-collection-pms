import { describe, expect, it } from 'vitest';
import { closureViolations, commissionTier, occupancyPct, shouldLift, throttleDecisions } from './channel-ops';
import { channelKindOf, guaranteeOf, noShowCushion, noShowRisk } from './noshow-risk';
import { capaSeverity, qaScore } from './qa-ops';
import { hoursBetween, surgeCost } from './disruption-ops';

describe('Phase 117: đóng kênh hoa hồng cao', () => {
  const channels = [
    { name: 'Booking.com', kind: 'OTA', commissionBp: 1800 },
    { name: 'Agoda', kind: 'OTA', commissionBp: 1500 },
    { name: 'Traveloka', kind: 'OTA', commissionBp: 1200 },
    { name: 'Expedia', kind: 'OTA', commissionBp: null },
    { name: 'DIRECT', kind: 'DIRECT', commissionBp: 0 },
    { name: 'TA', kind: 'AGENT', commissionBp: 2000, isActive: false },
  ];
  const close = { id: 'r1', occupancyPct: 82, minCommissionBp: 1500, action: 'CLOSE' as const, minStay: null };
  const minStay = { id: 'r2', occupancyPct: 75, minCommissionBp: 1000, action: 'MIN_STAY' as const, minStay: 3 };

  it('bậc hoa hồng, công suất', () => {
    expect([commissionTier(null), commissionTier(0), commissionTier(800), commissionTier(1000), commissionTier(1500)]).toEqual(['DIRECT', 'DIRECT', 'LOW', 'MEDIUM', 'HIGH']);
    expect(occupancyPct(41, 50)).toBe(82);
    expect(occupancyPct(1, 0)).toBe(0);
  });

  it('dưới ngưỡng không đóng; từ 82% đóng kênh từ 15%; kênh trực tiếp, chưa khai, ngừng dùng không bao giờ đóng', () => {
    expect(throttleDecisions([close], channels, 81)).toEqual([]);
    const d = throttleDecisions([close], channels, 82);
    expect(d.map((x) => x.channel)).toEqual(['Agoda', 'Booking.com']);
    expect(d[0]).toMatchObject({ action: 'CLOSE', ruleId: 'r1', thresholdPct: 82, commissionBp: 1500 });
  });

  it('nhiều quy tắc: ngừng bán thắng hạn chế số đêm', () => {
    const d = throttleDecisions([close, minStay], channels, 90);
    expect(d.find((x) => x.channel === 'Booking.com')).toMatchObject({ action: 'CLOSE', ruleId: 'r1' });
    expect(d.find((x) => x.channel === 'Traveloka')).toMatchObject({ action: 'MIN_STAY', minStay: 3, ruleId: 'r2' });
    expect(throttleDecisions([close, minStay], channels, 78).map((x) => [x.channel, x.action])).toEqual([['Agoda', 'MIN_STAY'], ['Booking.com', 'MIN_STAY'], ['Traveloka', 'MIN_STAY']]);
  });

  it('mở lại có khoảng đệm; đặt phòng vi phạm', () => {
    expect(shouldLift(80, 82, 3)).toBe(false);
    expect(shouldLift(78, 82, 3)).toBe(true);
    const cs = [{ stayDate: '2027-01-01', action: 'MIN_STAY' as const, minStay: 3 }, { stayDate: '2027-01-02', action: 'CLOSE' as const, minStay: null }];
    expect(closureViolations(cs, 2).length).toBe(2);
    expect(closureViolations(cs.slice(0, 1), 3)).toEqual([]);
  });
});

describe('Phase 118: rủi ro không đến', () => {
  it('OTA chưa bảo đảm, đặt trước 30 ngày = cao; xác nhận lại hạ bậc', () => {
    const r = noShowRisk({ guarantee: 'NONE', channelKind: 'OTA', leadDays: 30, priorNoShows: 0, reconfirmed: false });
    expect(r).toMatchObject({ score: 65, tier: 'HIGH' });
    expect(noShowRisk({ guarantee: 'NONE', channelKind: 'OTA', leadDays: 30, priorNoShows: 0, reconfirmed: true })).toMatchObject({ score: 35, tier: 'MEDIUM' });
  });
  it('trả trước qua OTA = vừa; đặt trực tiếp có cọc = thấp; lịch sử không đến cộng điểm có trần', () => {
    expect(noShowRisk({ guarantee: 'PREPAID', channelKind: 'OTA', leadDays: 30, priorNoShows: 0, reconfirmed: false })).toMatchObject({ score: 30, tier: 'MEDIUM' });
    expect(noShowRisk({ guarantee: 'DEPOSIT', channelKind: 'DIRECT', leadDays: 30, priorNoShows: 0, reconfirmed: false })).toMatchObject({ score: 20, tier: 'LOW' });
    expect(noShowRisk({ guarantee: 'DEPOSIT', channelKind: 'DIRECT', leadDays: 1, priorNoShows: 5, reconfirmed: false }).score).toBe(50);
  });
  it('bảo đảm thanh toán, loại kênh', () => {
    expect(guaranteeOf({ otaCollect: true, paid: 0n, roomTotal: 1n, agentCredit: false })).toBe('PREPAID');
    expect(guaranteeOf({ otaCollect: false, paid: 2_000_000n, roomTotal: 2_000_000n, agentCredit: false })).toBe('PREPAID');
    expect(guaranteeOf({ otaCollect: false, paid: 500_000n, roomTotal: 2_000_000n, agentCredit: true })).toBe('DEPOSIT');
    expect(guaranteeOf({ otaCollect: false, paid: 0n, roomTotal: 2_000_000n, agentCredit: true })).toBe('CREDIT');
    expect(guaranteeOf({ otaCollect: false, paid: 0n, roomTotal: 0n, agentCredit: false })).toBe('NONE');
    expect([channelKindOf('WEB', null), channelKindOf('Booking.com', 'OTA'), channelKindOf('DIRECT', null), channelKindOf('TA', 'AGENT'), channelKindOf('GROUP', 'OTHER')]).toEqual(['WEB', 'OTA', 'DIRECT', 'AGENT', 'OTHER']);
  });
  it('số phòng dự kiến không đến làm tròn xuống', () => {
    expect(noShowCushion([{ tier: 'HIGH', rooms: 3 }, { tier: 'MEDIUM', rooms: 2 }, { tier: 'LOW', rooms: 10 }])).toEqual({ expected: 1.3, cushion: 1 });
    expect(noShowCushion([{ tier: 'HIGH', rooms: 2 }])).toEqual({ expected: 0.6, cushion: 0 });
  });
});

describe('Phase 119: kiểm định thương hiệu', () => {
  it('điểm có trọng số theo khu, bỏ tiêu chí không áp dụng', () => {
    const r = qaScore([
      { zone: 'LOBBY', weight: 3, score: 100 },
      { zone: 'LOBBY', weight: 1, score: 60 },
      { zone: 'SPA', weight: 2, score: 80 },
      { zone: 'SPA', weight: 2, score: null, notApplicable: true },
    ]);
    expect(r.score).toBe(86.7);
    expect(r.zones).toEqual([{ zone: 'LOBBY', weight: 4, score: 90 }, { zone: 'SPA', weight: 2, score: 80 }]);
    expect(qaScore([{ zone: 'SPA', weight: 1, score: null, notApplicable: true }]).score).toBeNull();
  });
  it('mức độ CAPA', () => {
    expect([capaSeverity(85), capaSeverity(84), capaSeverity(69), capaSeverity(49)]).toEqual([null, 'MINOR', 'MAJOR', 'CRITICAL']);
  });
});

describe('Phase 120: gián đoạn kinh doanh', () => {
  it('số giờ, chi phí vượt', () => {
    expect(hoursBetween('2027-01-01T00:00:00Z', '2027-01-01T06:30:00Z')).toBe(6.5);
    expect(hoursBetween('2027-01-01T00:00:00Z', null)).toBeNull();
    expect(surgeCost(5_000_000n, 28_000_000n, 28, 3)).toEqual({ baseline: 3_000_000n, surge: 2_000_000n });
    expect(surgeCost(1_000_000n, 28_000_000n, 28, 3).surge).toBe(0n);
  });
});
