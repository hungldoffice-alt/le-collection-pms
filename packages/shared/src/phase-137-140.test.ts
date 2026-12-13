import { describe, expect, it } from 'vitest';
import { effectiveLimits, HAZ_CODE_RE, hazStatus, QCVN14_2025_TABLE2, wwExceedances, wwHasLabReadings } from './environment';
import { DEFAULT_DEPT_WEIGHT_BP, scPoints, splitPool, verifiedMinutes } from './tip-pool';
import { excessQty, nearExpiryQty, proposeTransfers } from './rebalance';
import { breachKey, classifyChannel, evaluateMix } from './channel-mix';
import { CONFIRM_RULES, MONEY_REASON_ACTIONS } from './confirm';
import { MEDIA_PRIVATE, MEDIA_SEALED } from './media';
import { PERMISSIONS, POSITION_TEMPLATES, roleDefaultPerms } from './permissions';

describe('Phase 137: nước thải và chất thải nguy hại', () => {
  it('QCVN 14:2025 bảng 2 cột B là mặc định, giấy phép chặt hơn thì ghi đè', () => {
    const b = effectiveLimits('QCVN14_2025', null, {});
    expect(b).toEqual(QCVN14_2025_TABLE2.B);
    expect(b.bod5).toBe(35);
    expect(effectiveLimits('QCVN14_2025', 'A', { cod: 50 }).cod).toBe(50);
    expect(effectiveLimits('QCVN14_2025', 'A', { cod: 50 }).bod5).toBe(30);
    const c = effectiveLimits('CUSTOM', null, { bod5: 20 });
    expect(c.bod5).toBe(20);
    expect(c.cod).toBeNull();
  });
  it('phát hiện vượt chuẩn theo từng chỉ tiêu, pH ngoài khoảng và lưu lượng vượt công suất', () => {
    const lim = QCVN14_2025_TABLE2.B;
    expect(wwExceedances({ dischargeM3: 80, effluentPh: 7.2, bod5: 30, cod: 90, coliform: 5000 }, lim, 100)).toEqual([]);
    const ex = wwExceedances({ dischargeM3: 120, effluentPh: 4.5, bod5: 36, nh4: 8.1, coliform: 9000 }, lim, 100);
    expect(ex.map((e) => e.parameter)).toEqual(['effluentPh', 'bod5', 'nh4', 'coliform', 'flow']);
    expect(wwExceedances({ dischargeM3: 120, effluentPh: 9.5 }, lim, null).map((e) => e.parameter)).toEqual(['effluentPh']);
  });
  it('có số phân tích phòng thí nghiệm thì mới bắt số phiếu', () => {
    expect(wwHasLabReadings({ dischargeM3: 50, effluentPh: 7 })).toBe(false);
    expect(wwHasLabReadings({ dischargeM3: 50, bod5: 12 })).toBe(true);
  });
  it('CTNH lưu tối đa 1 năm, báo trước 30 ngày; chứng từ phải về trong 6 tháng', () => {
    expect(hazStatus({ storedFrom: '2026-01-10', transferDate: null, returnedCopyAt: null }, '2026-06-01').code).toBe('STORED_OK');
    const w = hazStatus({ storedFrom: '2026-01-10', transferDate: null, returnedCopyAt: null }, '2026-12-20');
    expect(w.code).toBe('STORED_WARN');
    expect(w.daysLeft).toBe(21);
    expect(hazStatus({ storedFrom: '2025-11-01', transferDate: null, returnedCopyAt: null }, '2026-12-13').code).toBe('STORED_OVERDUE');
    expect(hazStatus({ storedFrom: '2026-01-10', transferDate: '2026-03-01', returnedCopyAt: null }, '2026-06-01').code).toBe('COPY_PENDING');
    expect(hazStatus({ storedFrom: '2026-01-10', transferDate: '2026-03-01', returnedCopyAt: null }, '2026-09-15').code).toBe('COPY_OVERDUE');
    expect(hazStatus({ storedFrom: '2026-01-10', transferDate: '2026-03-01', returnedCopyAt: '2026-04-01' }, '2026-12-13').code).toBe('TRANSFERRED');
  });
  it('mã CTNH dạng 6 số cách nhau', () => {
    expect(HAZ_CODE_RE.test('16 01 06')).toBe(true);
    expect(HAZ_CODE_RE.test('160106')).toBe(false);
  });
  it('ảnh, biên bản môi trường là tệp riêng tư, niêm phong', () => {
    expect(MEDIA_PRIVATE).toContain('ENVIRONMENT');
    expect(MEDIA_SEALED).toContain('ENVIRONMENT');
    expect(MEDIA_SEALED).toContain('INCIDENT');
  });
});

describe('Phase 138: quỹ tip và chia theo giờ công đã chấm', () => {
  it('chỉ tính ngày có mặt; chấm tay không có phút thì lấy số công × 480', () => {
    const v = verifiedMinutes([
      { status: 'PRESENT', workedMinutes: 500, workDays: 1 },
      { status: 'PRESENT', workedMinutes: 0, workDays: 0.5 },
      { status: 'ABSENT', workedMinutes: 0, workDays: 0 },
      { status: 'LEAVE', workedMinutes: 0, workDays: 1 },
    ]);
    expect(v).toEqual({ minutes: 740, absentDays: 1, presentDays: 2 });
  });
  it('điểm theo ngày công giữ như cũ; theo giờ công nhân tỉ trọng bộ phận', () => {
    const e = { employeeId: 'a', coefBp: 12000, deptWeightBp: 15000, workMinutes: 9600, workDaysTenths: 200n, kpiBp: 10000 };
    expect(scPoints(e, 'DAYS')).toBe(12000n * 200n * 10000n);
    expect(scPoints(e, 'HOURS')).toBe(12000n * 15000n * 9600n * 10000n);
    expect(DEFAULT_DEPT_WEIGHT_BP).toBe(10000);
  });
  it('tip đích danh trả thẳng, còn lại vào quỹ chung; tổng khớp tới từng đồng', () => {
    const r = splitPool([{ employeeId: 'a', points: 3n }, { employeeId: 'b', points: 1n }], 1_000_001n, [
      { amount: 200_000n, employeeId: 'a' },
      { amount: 100_001n, employeeId: null },
      { amount: 50_000n, employeeId: 'khong-co-trong-ky' },
    ]);
    expect(r.tipCollected).toBe(350_001n);
    expect(r.tipPool).toBe(150_001n);
    expect(r.tipDirect).toBe(200_000n);
    expect(r.rows.reduce((a, x) => a + x.amount, 0n)).toBe(1_000_001n);
    expect(r.rows.reduce((a, x) => a + x.tipAmount, 0n)).toBe(350_001n);
    expect(r.rows[0].tipDirect).toBe(200_000n);
    expect(r.rows[1].tipDirect).toBe(0n);
  });
  it('không ai có điểm thì không chia', () => {
    const r = splitPool([{ employeeId: 'a', points: 0n }], 500n, [{ amount: 100n, employeeId: null }]);
    expect(r.totalPoints).toBe(0n);
    expect(r.rows[0].amount).toBe(0n);
  });
});

describe('Phase 139: điều chuyển kho giữa các cơ sở cùng cụm', () => {
  it('tồn dư = tồn − 1,5 × điểm đặt hàng', () => {
    expect(excessQty(100, 40)).toBe(40);
    expect(excessQty(50, 40)).toBe(0);
    expect(excessQty(10, 0)).toBe(10);
  });
  it('lô sắp hết hạn: phần không dùng kịp trước hạn', () => {
    expect(nearExpiryQty([{ remaining: 30, daysToExpiry: 10 }], 1)).toBe(20);
    expect(nearExpiryQty([{ remaining: 30, daysToExpiry: 10 }, { remaining: 10, daysToExpiry: 20 }], 1)).toBe(20);
    expect(nearExpiryQty([{ remaining: 30, daysToExpiry: 60 }], 0)).toBe(0);
    expect(nearExpiryQty([{ remaining: 30, daysToExpiry: 0 }], 0)).toBe(0);
  });
  it('đề xuất lấy lô sắp hết hạn trước, rồi tồn dư lớn nhất', () => {
    const p = proposeTransfers(25, [
      { propertyId: 'P1', warehouseId: 'W1', excess: 30, nearExpiry: 0, earliestExpiry: null },
      { propertyId: 'P2', warehouseId: 'W2', excess: 5, nearExpiry: 8, earliestExpiry: '2027-01-05' },
    ]);
    expect(p).toEqual([
      { fromPropertyId: 'P2', fromWarehouseId: 'W2', qty: 8, reason: 'NEAR_EXPIRY', earliestExpiry: '2027-01-05' },
      { fromPropertyId: 'P1', fromWarehouseId: 'W1', qty: 17, reason: 'EXCESS', earliestExpiry: null },
    ]);
    expect(proposeTransfers(0, [{ propertyId: 'P1', warehouseId: 'W1', excess: 30, nearExpiry: 0, earliestExpiry: null }])).toEqual([]);
  });
});

describe('Phase 140: tỉ trọng doanh thu theo kênh', () => {
  it('xếp nhóm: đại lý OTA / doanh nghiệp theo hồ sơ đại lý, còn lại theo loại nguồn đặt', () => {
    expect(classifyChannel({ channel: 'Agoda', sourceKind: 'OTA', agentKind: null, agentName: null })).toEqual({ group: 'OTA', channel: 'Agoda' });
    expect(classifyChannel({ channel: 'DIRECT', sourceKind: null, agentKind: 'CORPORATE', agentName: 'Công ty A' })).toEqual({ group: 'CORPORATE', channel: 'Công ty A' });
    expect(classifyChannel({ channel: 'DIRECT', sourceKind: null, agentKind: null, agentName: null }).group).toBe('DIRECT');
    expect(classifyChannel({ channel: 'Walk-in', sourceKind: 'WALK_IN', agentKind: null, agentName: null }).group).toBe('DIRECT');
    expect(classifyChannel({ channel: 'Lạ', sourceKind: null, agentKind: null, agentName: null }).group).toBe('OTHER');
    // nguồn CORPORATE (loại AGENT trong danh mục) và phân khúc Corporate tính là doanh nghiệp; OTA vẫn là OTA
    expect(classifyChannel({ channel: 'CORPORATE', sourceKind: 'AGENT', agentKind: null, agentName: null }).group).toBe('CORPORATE');
    expect(classifyChannel({ channel: 'TA', sourceKind: 'AGENT', agentKind: null, agentName: null, segment: 'Corporate group' }).group).toBe('CORPORATE');
    expect(classifyChannel({ channel: 'Agoda', sourceKind: 'OTA', agentKind: null, agentName: null, segment: 'Corporate' }).group).toBe('OTA');
    expect(classifyChannel({ channel: 'TA', sourceKind: 'AGENT', agentKind: null, agentName: null }).group).toBe('AGENT');
  });
  it('một OTA vượt 40% và trực tiếp dưới 25% thì báo', () => {
    const r = evaluateMix([
      { channel: 'Booking.com', group: 'OTA', revenue: 45_000_000n, roomNights: 30 },
      { channel: 'Agoda', group: 'OTA', revenue: 35_000_000n, roomNights: 20 },
      { channel: 'Trực tiếp', group: 'DIRECT', revenue: 20_000_000n, roomNights: 10 },
    ]);
    expect(r.evaluated).toBe(true);
    expect(r.topOta).toEqual({ channel: 'Booking.com', bp: 4500 });
    expect(r.directBp).toBe(2000);
    expect(r.breaches.map((b) => b.kind)).toEqual(['OTA_CONCENTRATION', 'DIRECT_LOW']);
  });
  it('đúng ngưỡng không báo; ít đêm phòng thì không xét', () => {
    const ok = evaluateMix([
      { channel: 'Booking.com', group: 'OTA', revenue: 40n, roomNights: 20 },
      { channel: 'Corp', group: 'CORPORATE', revenue: 25n, roomNights: 10 },
      { channel: 'TA', group: 'AGENT', revenue: 35n, roomNights: 10 },
    ]);
    expect(ok.breaches).toEqual([]);
    const thin = evaluateMix([{ channel: 'Booking.com', group: 'OTA', revenue: 100n, roomNights: 5 }]);
    expect(thin.evaluated).toBe(false);
    expect(thin.breaches).toEqual([]);
    expect(evaluateMix([{ channel: 'Booking.com', group: 'OTA', revenue: 100n, roomNights: 5 }], { minRoomNights: 1 }).breaches.length).toBe(2);
  });
  it('khoá cảnh báo theo cửa sổ + loại + kênh', () => {
    expect(breachKey('TRAILING_30', 'OTA_CONCENTRATION', 'Agoda')).toBe('TRAILING_30:OTA_CONCENTRATION:Agoda');
    expect(breachKey('FORWARD_60', 'DIRECT_LOW', null)).toBe('FORWARD_60:DIRECT_LOW:-');
  });
});

describe('Phase 137–140: quyền và xác nhận', () => {
  const codes = PERMISSIONS.map((p) => p.code);
  it('có quyền mới, gắn đúng chức danh mẫu', () => {
    for (const c of ['HK.ENV', 'HR.TIP', 'IV.REBALANCE']) expect(codes).toContain(c);
    expect(roleDefaultPerms('MANAGER')).toEqual(expect.arrayContaining(['HK.ENV', 'HR.TIP', 'IV.REBALANCE']));
    expect(roleDefaultPerms('STOREKEEPER')).toContain('IV.REBALANCE');
    expect(roleDefaultPerms('ACCOUNTANT')).toEqual(expect.arrayContaining(['HR.TIP', 'IV.REBALANCE']));
    expect(roleDefaultPerms('HOUSEKEEPING')).not.toContain('HK.ENV');
    const tpl = (code: string) => POSITION_TEMPLATES.find((t) => t.code === code)?.perms ?? [];
    expect(tpl('ENG')).toContain('HK.ENV');
    expect(tpl('STORE')).toContain('IV.REBALANCE');
    expect(tpl('PAYROLL')).toContain('HR.TIP');
  });
  it('huỷ tip và mua dù có hàng điều chuyển phải ghi lý do', () => {
    for (const a of ['env.exceedance_resolve', 'env.haz_transfer', 'iv.transfer_accept', 'rm.mix_ack', 'hr.tip_void', 'pc.buy_despite_transfer', 'env.haz_void']) expect(CONFIRM_RULES[a as keyof typeof CONFIRM_RULES]).toBeTruthy();
    expect(MONEY_REASON_ACTIONS).toEqual(expect.arrayContaining(['hr.tip_void', 'pc.buy_despite_transfer', 'env.haz_void']));
  });
});
