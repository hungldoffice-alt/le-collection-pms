import { describe, expect, it } from 'vitest';
import { parseStatementMoney as p } from './statement-money';

describe('Số tiền trên sao kê ngân hàng', () => {
  it('phần thập phân không bị nhân 100', () => {
    for (const v of ['2.500.000', '2,500,000', '2,500,000.00', '2.500.000,00', '2500000', '2500000.0', '2500000.00', ' 2 500 000 VND', '+2,500,000.00']) expect(p(v), v).toBe(2_500_000n);
  });
  it('số âm, ô trống, số nhỏ, làm tròn', () => {
    expect(p('-500,000.00')).toBe(-500_000n);
    expect(p('(500.000)')).toBe(-500_000n);
    expect(p('')).toBe(0n);
    expect(p('-')).toBe(0n);
    expect(p('0.00')).toBe(0n);
    expect(p('500')).toBe(500n);
    expect(p('5.500')).toBe(5_500n);
    expect(p('1,234.567')).toBe(1_235n);
  });
  it('không đọc được thì báo, không đoán', () => {
    expect(p('abc')).toBeNull();
    expect(p('2.5tr')).toBeNull();
    expect(p('1234567890123456')).toBeNull();
  });
});
