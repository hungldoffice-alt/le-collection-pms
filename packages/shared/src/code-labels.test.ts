import { describe, expect, it } from 'vitest';
import { codeLabel } from './code-labels';

describe('codeLabel', () => {
  it('mã chuẩn ra tiếng Việt, tên tự đặt giữ nguyên', () => {
    expect(codeLabel('DIRECT')).toBe('Trực tiếp');
    expect(codeLabel('Corporate')).toBe('Doanh nghiệp');
    expect(codeLabel('Walk-in')).toBe('Khách vãng lai');
    expect(codeLabel('Booking.com')).toBe('Booking.com');
    expect(codeLabel(null)).toBe('');
  });
});
