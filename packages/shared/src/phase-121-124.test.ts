import { describe, expect, it } from 'vitest';
import { balanceAssign, hkQueueCompare, hkTaskType } from './hk-credit';
import { cashNotDeductible, maskCccd } from './local-purchase';
import { isNightHour, roomSeverity, utilitySpike } from './occupancy-integrity';
import { evaluateRule, renderAutomationMessage, validateRuleDef } from './automation';

describe('Phase 121: điểm công và chia việc', () => {
  it('loại việc theo trạng thái phòng', () => {
    expect(hkTaskType({ dirty: true, departure: true, occupied: false, villa: false, deepCleanDue: false })).toBe('CHECKOUT_DIRTY');
    expect(hkTaskType({ dirty: true, departure: true, occupied: false, villa: true, deepCleanDue: false })).toBe('VILLA_TURNOVER');
    expect(hkTaskType({ dirty: true, departure: false, occupied: true, villa: false, deepCleanDue: false })).toBe('STAY_OVER');
    expect(hkTaskType({ dirty: false, departure: false, occupied: false, villa: false, deepCleanDue: true })).toBe('DEEP_CLEAN');
    expect(hkTaskType({ dirty: false, departure: false, occupied: true, villa: false, deepCleanDue: true })).toBeNull();
    expect(hkTaskType({ dirty: false, departure: false, occupied: false, villa: false, deepCleanDue: false })).toBeNull();
  });
  it('chia đều trong ±10% khi chia được, kết quả cố định', () => {
    const rooms = [
      ...Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, credits: 100, priority: 2 })),
      ...Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, credits: 50, priority: 3 })),
      { id: 'd1', credits: 200, priority: 5 },
      { id: 'v1', credits: 150, priority: 1 },
    ];
    const att = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const r = balanceAssign(rooms, att);
    expect(Object.keys(r.assignments)).toHaveLength(rooms.length);
    expect(r.loads.a + r.loads.b + r.loads.c).toBe(1250);
    expect(r.withinCorridor).toBe(true);
    expect(r.spreadPct).toBeLessThanOrEqual(10);
    expect(balanceAssign(rooms, att)).toEqual(r);
  });
  it('điểm đã giữ (phòng đang dọn) được tính', () => {
    const r = balanceAssign([{ id: 'x', credits: 100, priority: 2 }, { id: 'y', credits: 100, priority: 2 }], [{ id: 'a', base: 200 }, { id: 'b' }]);
    expect(r.assignments).toEqual({ x: 'b', y: 'b' });
    expect(r.spreadPct).toBe(0);
  });
  it('không chia được đều thì báo ngoài khoảng', () => {
    const r = balanceAssign([{ id: 'x', credits: 200, priority: 2 }], [{ id: 'a' }, { id: 'b' }]);
    expect(r.withinCorridor).toBe(false);
  });
  it('thứ tự dọn: lễ tân báo gấp, VIP / nhận sớm, rồi giờ đến', () => {
    const base = { priority: 1, vip: false, earlyCheckIn: false, eta: null as string | null, number: '101' };
    const list = [
      { ...base, number: '101', eta: '18:00' },
      { ...base, number: '102', eta: '11:00' },
      { ...base, number: '103', vip: true, eta: '20:00' },
      { ...base, number: '104' },
      { ...base, number: '105', earlyCheckIn: true },
      { ...base, number: '106', rush: true, eta: '22:00' },
      { ...base, number: '201', priority: 3, vip: true },
    ].sort(hkQueueCompare);
    expect(list.map((x) => x.number)).toEqual(['106', '103', '105', '102', '101', '104', '201']);
  });
});

describe('Phase 122: mua không hoá đơn', () => {
  it('trả tiền mặt cùng người bán cùng ngày từ 5 triệu thì không được trừ', () => {
    expect(cashNotDeductible('CASH', 4_999_999n)).toBe(false);
    expect(cashNotDeductible('CASH', 5_000_000n)).toBe(true);
    expect(cashNotDeductible('BANK', 50_000_000n)).toBe(false);
  });
  it('che căn cước', () => expect(maskCccd('079188001234')).toBe('••••••••1234'));
});

describe('Phase 123: dấu hiệu ở chui', () => {
  it('khung đêm theo giờ Việt Nam', () => {
    expect(isNightHour(new Date('2026-12-12T16:30:00Z'))).toBe(true); // 23:30
    expect(isNightHour(new Date('2026-12-12T22:59:00Z'))).toBe(true); // 05:59
    expect(isNightHour(new Date('2026-12-12T23:00:00Z'))).toBe(false); // 06:00
    expect(isNightHour(new Date('2026-12-12T08:00:00Z'))).toBe(false); // 15:00
  });
  it('điện nước tăng bất thường', () => {
    expect(utilitySpike(3, 2, 50)).toBe(false);
    expect(utilitySpike(3.1, 2, 50)).toBe(true);
    expect(utilitySpike(0.5, 0, 50)).toBe(false);
    expect(utilitySpike(5, 0, 50)).toBe(true);
  });
  it('mức độ theo dấu hiệu', () => {
    expect(roomSeverity([])).toBeNull();
    expect(roomSeverity(['HK_DIRTY_VACANT'])).toBe('MEDIUM');
    expect(roomSeverity(['HK_DIRTY_VACANT', 'UTILITY_SPIKE'])).toBe('CRITICAL');
    expect(roomSeverity(['LOCK_GUEST'])).toBe('CRITICAL');
  });
});

describe('Phase 124: quy tắc tự động', () => {
  const ok = { trigger: 'RESERVATION_CREATED', match: 'ALL', conditions: [{ field: 'guestVip', op: 'in', value: ['VIP2', 'VIP3'] }, { field: 'nights', op: 'gte', value: 3 }], actions: [{ kind: 'NOTIFY', params: { department: 'HK', message: 'Khách VIP {code} đến lúc {eta}' } }, { kind: 'HK_PRIORITY' }] };
  it('quy tắc hợp lệ', () => expect(validateRuleDef(ok)).toEqual([]));
  it('chặn hành động ngoài danh sách (tiền, giá), trường lạ, tham số lạ, biến lạ', () => {
    expect(validateRuleDef({ ...ok, actions: [{ kind: 'POST_CHARGE', params: { amount: 1000000 } }] }).join()).toMatch(/không nằm trong danh sách/);
    expect(validateRuleDef({ ...ok, actions: [{ kind: 'APPLY_DISCOUNT' }] }).join()).toMatch(/không nằm trong danh sách/);
    expect(validateRuleDef({ ...ok, conditions: [{ field: 'folioBalance', op: 'gt', value: 1 }] }).join()).toMatch(/không dùng được/);
    expect(validateRuleDef({ ...ok, conditions: [{ field: 'nights', op: 'contains', value: 1 }] }).join()).toMatch(/phép/);
    expect(validateRuleDef({ ...ok, actions: [{ kind: 'NOTIFY', params: { department: 'HK', message: 'Xin chào {password}', amount: 5 } }] }).join()).toMatch(/tham số không cho phép.*biến không có|biến không có/s);
    expect(validateRuleDef({ ...ok, trigger: 'PAYMENT_RECEIVED', conditions: [], actions: [{ kind: 'HK_PRIORITY' }] }).join()).toMatch(/không dùng với sự kiện/);
    expect(validateRuleDef({ ...ok, actions: [] }).join()).toMatch(/1 đến 5/);
    expect(validateRuleDef({ ...ok, conditions: [{ field: 'guestVip', op: 'eq', value: 'VIP9' }] }).join()).toMatch(/một trong/);
  });
  it('đánh giá điều kiện', () => {
    expect(evaluateRule(ok, { guestVip: 'VIP3', nights: 3 })).toBe(true);
    expect(evaluateRule(ok, { guestVip: 'VIP1', nights: 5 })).toBe(false);
    expect(evaluateRule({ ...ok, match: 'ANY' }, { guestVip: 'VIP1', nights: 5 })).toBe(true);
    expect(evaluateRule({ trigger: 'RESERVATION_CREATED', conditions: [] }, {})).toBe(true);
    expect(evaluateRule({ trigger: 'RESERVATION_CREATED', conditions: [{ field: 'guestTags', op: 'contains', value: 'honeymoon' }] }, { guestTags: ['Honeymoon'] })).toBe(true);
    expect(evaluateRule({ trigger: 'RESERVATION_CREATED', conditions: [{ field: 'eta', op: 'lt', value: '12:00' }] }, { eta: null })).toBe(false);
    expect(evaluateRule({ trigger: 'RESERVATION_CREATED', conditions: [{ field: 'eta', op: 'lt', value: '12:00' }] }, { eta: '10:30' })).toBe(true);
    expect(evaluateRule({ trigger: 'RESERVATION_CREATED', conditions: [{ field: 'guestVip', op: 'eq', value: '' }] }, { guestVip: null })).toBe(true);
  });
  it('điền biến vào nội dung', () => expect(renderAutomationMessage('Khách VIP {code} đến lúc {eta}', { code: 'R1', eta: null })).toBe('Khách VIP R1 đến lúc'));
});
