import { describe, expect, it } from 'vitest';
import { containsPan, isPan, luhn, redactDeep, redactPan } from './pan';

describe('PCI: che số thẻ', () => {
  it('Luhn và đầu số thẻ', () => {
    expect(luhn('4111111111111111')).toBe(true);
    expect(isPan('4111111111111111')).toBe(true); // Visa thử
    expect(isPan('5555555555554444')).toBe(true); // Mastercard thử
    expect(isPan('378282246310005')).toBe(true); // Amex thử
    expect(isPan('3530111333300000')).toBe(true); // JCB thử
    expect(isPan('4111111111111112')).toBe(false); // sai Luhn
    expect(isPan('1234567890123452')).toBe(false); // không phải đầu số thẻ
  });
  it('che trong văn bản, giữ số giao dịch thường', () => {
    expect(redactPan('Khách đọc số thẻ 4111 1111 1111 1111 hạn 12/28')).toBe('Khách đọc số thẻ •••• 1111 hạn 12/28');
    expect(redactPan('Mã GD FT24123456789012, TK 0011223344')).toBe('Mã GD FT24123456789012, TK 0011223344');
    expect(containsPan('5555-5555-5555-4444')).toBe(true);
    expect(containsPan('SĐT 0901234567')).toBe(false);
  });
  it('làm sạch đệ quy: bỏ CVV, che trường số thẻ, không đụng số tài khoản', () => {
    const r = redactDeep({ method: 'CARD', cardNumber: '4111-1111-1111-1111', cvv: '123', note: 'pan 4111111111111111', nested: [{ CVC2: '999', x: 'ok' }], bankAccountNo: '4111111111111111' });
    expect(r.value).toEqual({ method: 'CARD', cardNumber: '•••• 1111', note: 'pan •••• 1111', nested: [{ x: 'ok' }], bankAccountNo: '4111111111111111' });
    expect(r.changed).toBe(4);
  });
});
