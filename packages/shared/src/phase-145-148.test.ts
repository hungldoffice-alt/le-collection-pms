import { describe, expect, it } from 'vitest';
import { fmtCountdown, isMaintenanceSafeWrite, maintenancePhase, secondsUntil } from './maintenance-window';
import { evaluateExposure, exceedsLimit } from './credit-exposure';
import { specStatusOf, validSpecAttributes, BRAND_SPEC_CODE_RE } from './brand-spec';
import { contributionRow, cporOf, prorate, segmentOf } from './segment-margin';

describe('Phase 145: cửa sổ bảo trì', () => {
  const t0 = new Date('2026-12-20T15:00:00Z');
  const w = { startsAt: t0, endsAt: new Date('2026-12-20T16:00:00Z') };
  it('trạng thái theo thời điểm, báo trước 30 phút', () => {
    expect(maintenancePhase(w, new Date('2026-12-20T14:00:00Z'))).toBe('SCHEDULED');
    expect(maintenancePhase(w, new Date('2026-12-20T14:30:00Z'))).toBe('COUNTDOWN');
    expect(maintenancePhase(w, new Date('2026-12-20T15:00:00Z'))).toBe('ACTIVE');
    expect(maintenancePhase(w, new Date('2026-12-20T16:00:00Z'))).toBe('ENDED');
    expect(maintenancePhase({ ...w, endedAt: new Date('2026-12-20T15:20:00Z') }, new Date('2026-12-20T15:30:00Z'))).toBe('ENDED');
    expect(maintenancePhase({ ...w, cancelledAt: new Date() }, new Date('2026-12-20T15:10:00Z'))).toBe('CANCELLED');
  });
  it('đếm ngược và thao tác ghi được phép', () => {
    expect(secondsUntil(t0, new Date('2026-12-20T14:59:30.200Z'))).toBe(30);
    expect(secondsUntil(t0, new Date('2026-12-20T15:10:00Z'))).toBe(0);
    expect(fmtCountdown(1799)).toBe('29:59');
    expect(fmtCountdown(3725)).toBe('1:02:05');
    expect(isMaintenanceSafeWrite('/api/auth/login')).toBe(true);
    expect(isMaintenanceSafeWrite('/api/system/maintenance/abc/end')).toBe(true);
    expect(isMaintenanceSafeWrite('/api/reservations')).toBe(false);
    expect(isMaintenanceSafeWrite('/api/auth/users')).toBe(false);
  });
});

describe('Phase 146: dư nợ tín dụng tổng', () => {
  it('cộng ba phần (bỏ phần âm), trạng thái theo hạn mức', () => {
    const p = { ar: 30_000_000n, inHouse: 5_000_000n, future: 10_000_000n };
    expect(evaluateExposure(p, null)).toMatchObject({ total: 45_000_000n, status: 'NO_LIMIT', usedBp: null });
    expect(evaluateExposure(p, 100_000_000n)).toMatchObject({ status: 'OK', usedBp: 4500, available: 55_000_000n });
    expect(evaluateExposure(p, 50_000_000n)).toMatchObject({ status: 'WARN', usedBp: 9000 });
    expect(evaluateExposure(p, 40_000_000n)).toMatchObject({ status: 'OVER', available: -5_000_000n });
    // đối tác nộp trước 2 triệu (phiếu thu chưa cấn) bù cho đặt phòng sắp tới
    expect(evaluateExposure({ ar: -2_000_000n, inHouse: 0n, future: 1_000_000n }, 0n)).toMatchObject({ total: 0n, status: 'OK' });
    expect(evaluateExposure({ ar: -2_000_000n, inHouse: 1_500_000n, future: 3_000_000n }, 2_000_000n)).toMatchObject({ total: 2_500_000n, status: 'OVER' });
    expect(evaluateExposure({ ar: 0n, inHouse: 0n, future: 1n }, 0n)).toMatchObject({ status: 'OVER', usedBp: 100000 });
    expect(exceedsLimit(50n, 50n)).toBe(false);
    expect(exceedsLimit(51n, 50n)).toBe(true);
    expect(exceedsLimit(51n, null)).toBe(false);
  });
});

describe('Phase 147: quy chuẩn thương hiệu', () => {
  it('trạng thái mặt hàng và kiểm tra thuộc tính, mã', () => {
    const active = new Set(['LIN-SHEET-K-T300']);
    expect(specStatusOf({ brandSpecCode: 'LIN-SHEET-K-T300', specCategory: 'LINEN' }, active)).toBe('ON_SPEC');
    expect(specStatusOf({ brandSpecCode: 'LIN-OLD', specCategory: null }, active)).toBe('OFF_SPEC');
    expect(specStatusOf({ brandSpecCode: null, specCategory: 'LINEN' }, active)).toBe('OFF_SPEC');
    expect(specStatusOf({ brandSpecCode: null, specCategory: null }, active)).toBe('NOT_GOVERNED');
    expect(validSpecAttributes([{ key: 'Mật độ sợi', value: 'T300' }, { key: 'Kích thước', value: '240 x 260 cm' }])).toBe(true);
    expect(validSpecAttributes([{ key: 'a', value: '1' }, { key: 'A', value: '2' }])).toBe(false);
    expect(validSpecAttributes([{ key: 'a', value: '' }])).toBe(false);
    expect(validSpecAttributes('x')).toBe(false);
    expect(BRAND_SPEC_CODE_RE.test('LIN-SHEET-K-T300')).toBe(true);
    expect(BRAND_SPEC_CODE_RE.test('lin sheet')).toBe(false);
  });
});

describe('Phase 148: lợi nhuận góp theo phân khúc', () => {
  const base = { channel: 'DIRECT', sourceKind: null, agentKind: null, agentName: null, segment: null, nights: 2, eventId: null, longStayNights: 14 };
  it('xếp phân khúc', () => {
    expect(segmentOf(base)).toBe('DIRECT');
    expect(segmentOf({ ...base, nights: 20, agentKind: 'OTA' })).toBe('LONG_STAY');
    expect(segmentOf({ ...base, eventId: 'e1' })).toBe('MICE_GROUP');
    expect(segmentOf({ ...base, segment: 'Đoàn du lịch' })).toBe('MICE_GROUP');
    expect(segmentOf({ ...base, agentKind: 'OTA', agentName: 'Agoda' })).toBe('OTA_RETAIL');
    expect(segmentOf({ ...base, channel: 'Booking.com', sourceKind: 'OTA' })).toBe('OTA_RETAIL');
    expect(segmentOf({ ...base, agentKind: 'CORPORATE' })).toBe('CORPORATE');
    expect(segmentOf({ ...base, segment: 'Corporate' })).toBe('CORPORATE');
    expect(segmentOf({ ...base, agentKind: 'TO' })).toBe('WHOLESALE');
    expect(segmentOf({ ...base, segment: 'Wholesale' })).toBe('WHOLESALE');
  });
  it('chia theo đêm và lợi nhuận góp', () => {
    expect(prorate(1_000_000n, 1, 3)).toBe(333_333n);
    expect(prorate(1_000_000n, 3, 3)).toBe(1_000_000n);
    expect(prorate(1_000_000n, 0, 3)).toBe(0n);
    expect(cporOf(1_000_000n, 3)).toBe(333_333n);
    expect(cporOf(1_000_000n, 0)).toBe(0n);
    const r = contributionRow({ segment: 'OTA_RETAIL', bookings: 2, roomNights: 4, compNights: 1, netRevenue: 6_000_000n, promo: 600_000n, commission: 1_080_000n }, 150_000n);
    expect(r).toMatchObject({ gross: 6_600_000n, variableCost: 600_000n, compCost: 150_000n, contribution: 4_320_000n, adr: 2_000_000n, contributionPerNight: 1_080_000n, marginBp: 6545 });
  });
});
