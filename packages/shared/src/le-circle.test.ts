import { describe, expect, it } from 'vitest';
import { leCircleConfig, leCircleDiscount, leCircleNext, leCircleTier } from './le-circle';

const cfg = leCircleConfig({});

describe('Le Circle', () => {
  it('mặc định 5/10/15%, không cộng dồn', () => {
    expect(cfg.discountBp).toEqual({ SILVER: 500, GOLD: 1000, PLATINUM: 1500 });
    expect(cfg.stack).toBe(false);
    expect(cfg.windowMonths).toBe(24);
  });
  it('xếp hạng theo lần lưu trú hoặc số đêm', () => {
    expect(leCircleTier({ stays: 0, nights: 0 }, cfg)).toBeNull();
    expect(leCircleTier({ stays: 1, nights: 2 }, cfg)).toBe('SILVER');
    expect(leCircleTier({ stays: 2, nights: 10 }, cfg)).toBe('GOLD');
    expect(leCircleTier({ stays: 4, nights: 5 }, cfg)).toBe('GOLD');
    expect(leCircleTier({ stays: 3, nights: 30 }, cfg)).toBe('PLATINUM');
  });
  it('tắt bằng LE_CIRCLE_ENABLED=off; giá trị env sai dùng mặc định', () => {
    expect(leCircleTier({ stays: 5, nights: 50 }, leCircleConfig({ LE_CIRCLE_ENABLED: 'off' }))).toBeNull();
    expect(leCircleConfig({ LE_CIRCLE_GOLD_BP: 'abc', LE_CIRCLE_GOLD_NIGHTS: '-3' }).discountBp.GOLD).toBe(1000);
    expect(leCircleConfig({ LE_CIRCLE_GOLD_NIGHTS: '-3' }).thresholds.GOLD.nights).toBe(10);
  });
  it('tiền giảm: số nguyên VND, lấy mức có lợi hơn khi không cộng dồn', () => {
    expect(leCircleDiscount(3_290_000n, 'GOLD', cfg)).toBe(329_000n);
    expect(leCircleDiscount(1_450_001n, 'SILVER', cfg)).toBe(72_500n);
    expect(leCircleDiscount(1_000_000n, 'GOLD', cfg, 150_000n)).toBe(0n);
    expect(leCircleDiscount(1_000_000n, 'PLATINUM', cfg, 100_000n)).toBe(50_000n);
    expect(leCircleDiscount(1_000_000n, 'PLATINUM', leCircleConfig({ LE_CIRCLE_STACK: 'on' }), 100_000n)).toBe(150_000n);
    expect(leCircleDiscount(1_000_000n, null, cfg)).toBe(0n);
  });
  it('còn thiếu bao nhiêu để lên hạng', () => {
    expect(leCircleNext({ stays: 1, nights: 3 }, cfg)).toEqual({ tier: 'GOLD', staysLeft: 3, nightsLeft: 7 });
    expect(leCircleNext({ stays: 0, nights: 0 }, cfg)?.tier).toBe('SILVER');
    expect(leCircleNext({ stays: 9, nights: 40 }, cfg)).toBeNull();
  });
});
