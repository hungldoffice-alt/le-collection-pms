import { describe, expect, it } from 'vitest';
import { applyPromotions, promoStackingError } from './promo';

const P = (code: string, o: Partial<{ kind: 'PERCENT' | 'AMOUNT'; valueBp: number; amount: bigint; stackable: boolean; priority: number }> = {}) => ({ code, kind: 'PERCENT' as const, valueBp: 0, amount: 0n, stackable: true, priority: 100, ...o });

describe('promo stacking', () => {
  it('blocks a non-stackable code combined with another', () => {
    expect(promoStackingError([P('EARLY', { stackable: false }), P('MEMBER')])).toMatch(/EARLY không dùng chung/);
    expect(promoStackingError([P('EARLY', { stackable: false })])).toBeNull();
    expect(promoStackingError([P('A'), P('A')])).toMatch(/hai lần/);
    expect(() => applyPromotions(1_000_000n, [P('X', { stackable: false, valueBp: 1000 }), P('Y', { valueBp: 1000 })])).toThrow(RangeError);
  });
  it('applies stackable codes in priority order on the running rate', () => {
    const r = applyPromotions(1_000_000n, [P('B', { kind: 'AMOUNT', amount: 100_000n, priority: 20 }), P('A', { valueBp: 1000, priority: 10 })]);
    expect(r.rate).toBe(800_000n); // 1.000.000 -10% = 900.000, -100.000 = 800.000
    expect(r.applied).toEqual([{ code: 'A', discount: 100_000n }, { code: 'B', discount: 100_000n }]);
  });
  it('never goes below the room-type floor', () => {
    const r = applyPromotions(1_000_000n, [P('A', { valueBp: 3000 }), P('B', { valueBp: 3000 })], 700_000n);
    expect(r.rate).toBe(700_000n);
    expect(r.floorApplied).toBe(true);
    expect(r.applied.reduce((a, x) => a + x.discount, 0n)).toBe(300_000n);
    // giá gốc đã dưới sàn: không giảm thêm
    expect(applyPromotions(600_000n, [P('A', { valueBp: 1000 })], 700_000n).rate).toBe(600_000n);
    // không có sàn: giảm hết cỡ nhưng không âm
    expect(applyPromotions(100_000n, [P('A', { kind: 'AMOUNT', amount: 500_000n })]).rate).toBe(0n);
  });
});
