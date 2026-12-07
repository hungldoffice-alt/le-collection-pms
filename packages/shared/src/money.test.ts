import { describe, expect, it } from 'vitest';
import { allocate, divRound, splitExclusive, splitInclusive, formatVnd } from './money';

describe('divRound', () => {
  it('làm tròn nửa lên, kể cả số âm', () => {
    expect(divRound(5n, 2n)).toBe(3n);
    expect(divRound(-5n, 2n)).toBe(-3n);
    expect(divRound(4n, 3n)).toBe(1n);
  });
});

describe('splitInclusive', () => {
  const r = { serviceChargeBp: 500, vatBp: 800 };
  it('tổng các phần luôn bằng giá khách trả', () => {
    for (const g of [1n, 99n, 1_000_000n, 1_234_567n, 2_590_000n, 999_999_999n]) {
      const s = splitInclusive(g, r);
      expect(s.net + s.serviceCharge + s.vat).toBe(g);
      expect(s.net >= 0n && s.serviceCharge >= 0n && s.vat >= 0n).toBe(true);
    }
  });
  it('1.134.000 đã gồm 5% phí và 8% VAT = 1.000.000 + 50.000 + 84.000', () => {
    expect(splitInclusive(1_134_000n, r)).toEqual({ net: 1_000_000n, serviceCharge: 50_000n, vat: 84_000n, gross: 1_134_000n });
  });
  it('VAT 10%', () => {
    expect(splitInclusive(1_155_000n, { serviceChargeBp: 500, vatBp: 1000 })).toEqual({ net: 1_000_000n, serviceCharge: 50_000n, vat: 105_000n, gross: 1_155_000n });
  });
  it('khoản âm (rebate) tách đối xứng', () => {
    const s = splitInclusive(-1_134_000n, r);
    expect(s).toEqual({ net: -1_000_000n, serviceCharge: -50_000n, vat: -84_000n, gross: -1_134_000n });
  });
  it('từ chối tỷ lệ không hợp lệ', () => {
    expect(() => splitInclusive(1n, { serviceChargeBp: 5.5, vatBp: 800 })).toThrow();
  });
});

describe('splitExclusive', () => {
  it('đi xuôi khớp với tách ngược', () => {
    const r = { serviceChargeBp: 500, vatBp: 800 };
    const s = splitExclusive(1_000_000n, r);
    expect(s.gross).toBe(1_134_000n);
    expect(splitInclusive(s.gross, r)).toEqual(s);
  });
});

describe('allocate', () => {
  it('tổng đúng bằng quỹ, chia theo trọng số', () => {
    const parts = allocate(10_000_001n, [3n, 3n, 4n]);
    expect(parts.reduce((a, b) => a + b, 0n)).toBe(10_000_001n);
    expect(parts).toEqual([3_000_000n, 3_000_000n, 4_000_001n]);
  });
  it('trọng số bằng 0 hết thì không chia', () => {
    expect(allocate(100n, [0n, 0n])).toEqual([0n, 0n]);
  });
});

it('formatVnd', () => {
  expect(formatVnd(1_250_000n)).toBe('1.250.000 ₫');
  expect(formatVnd(-5n)).toBe('-5 ₫');
});
