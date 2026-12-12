import { describe, expect, it } from 'vitest';
import { bufferFor, contractNightly, dynamicReorder, perGuestNight } from './reorder';

const win = (occ: number[], bp = 10000) => occ.map((o, k) => ({ date: `2027-01-0${k + 1}`, occRooms: o, bufferBp: bp }));

describe('dynamicReorder', () => {
  it('dùng định mức × phòng có khách đã đặt', () => {
    const r = dynamicReorder({ onHand: 10, onOrder: 0, par: 2, avgDailyIssue: 99, window: win([5, 6, 4]), cycleDays: 0, staticLevel: null });
    expect(r.basis).toBe('PAR_OTB');
    expect(r.reorderPoint).toBe(30);
    expect(r.belowPoint).toBe(true);
    expect(r.suggestedQty).toBe(20);
  });
  it('mùa mưa nhân đệm, hàng đang về được trừ', () => {
    const r = dynamicReorder({ onHand: 10, onOrder: 25, par: 2, avgDailyIssue: 0, window: win([5, 5], 15000), cycleDays: 1, staticLevel: null });
    expect(r.reorderPoint).toBe(30);
    expect(r.belowPoint).toBe(false);
    expect(r.suggestedQty).toBe(0);
    expect(r.peakBufferBp).toBe(15000);
  });
  it('không có định mức thì theo bình quân lịch sử, không thấp hơn ngưỡng tay', () => {
    const r = dynamicReorder({ onHand: 0, onOrder: 0, par: null, avgDailyIssue: 1, window: win([0, 0, 0]), cycleDays: 2, staticLevel: 8 });
    expect(r.basis).toBe('HISTORY');
    expect(r.reorderPoint).toBe(8);
    expect(r.suggestedQty).toBe(10);
  });
});

describe('bufferFor / contractNightly / perGuestNight', () => {
  it('lấy hệ số lớn nhất', () => {
    expect(bufferFor('2027-08-10', [{ startDate: '2027-07-01', endDate: '2027-09-30', multiplierBp: 13000 }, { startDate: '2027-08-01', endDate: '2027-08-15', multiplierBp: 15000 }])).toBe(15000);
    expect(bufferFor('2027-12-01', [{ startDate: '2027-07-01', endDate: '2027-09-30', multiplierBp: 13000 }])).toBe(10000);
  });
  it('giá mùa thay giá phẳng', () => {
    const n = contractNightly(['2027-01-31', '2027-02-01'], 1000n, [{ startDate: '2027-02-01', endDate: '2027-02-28', rate: 1500n }]);
    expect(n.map((x) => x.rate)).toEqual([1000n, 1500n]);
    expect(n[1].season).toBe(true);
  });
  it('mỗi đêm khách', () => {
    expect(perGuestNight(10, 4)).toBe(2.5);
    expect(perGuestNight(10, 0)).toBeNull();
  });
});
