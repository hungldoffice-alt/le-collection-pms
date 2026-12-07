import { describe, expect, it } from 'vitest';
import { buildVietQr, crc16, findPaymentRef, newPaymentRef, sanitizeMemo, BANK_BINS } from './vietqr';

describe('VietQR', () => {
  it('CRC-16/CCITT-FALSE đúng giá trị chuẩn', () => {
    expect(crc16('123456789')).toBe('29B1');
  });

  it('dựng chuỗi EMVCo đúng cấu trúc TLV và CRC', () => {
    const s = buildVietQr({ bankBin: BANK_BINS.MB, accountNo: '0123456789', amount: 1_500_000n, memo: 'LCAB23CDEF' });
    expect(s.startsWith('000201010212')).toBe(true);
    expect(s).toContain('38540010A00000072701240006970422011001234567890208QRIBFTTA');
    expect(s).toContain('5303704540715000005802VN');
    expect(s).toContain('62140810LCAB23CDEF');
    expect(s.slice(-8, -4)).toBe('6304');
    expect(crc16(s.slice(0, -4))).toBe(s.slice(-4));
  });

  it('không có số tiền thì là QR tĩnh', () => {
    expect(buildVietQr({ bankBin: '970422', accountNo: '0123456789' }).slice(0, 12)).toBe('000201010211');
  });

  it('bỏ dấu nội dung chuyển khoản', () => {
    expect(sanitizeMemo('Thanh toán phòng 101 - Lê Đức')).toBe('Thanh toan phong 101 Le Duc');
  });

  it('tìm mã thanh toán trong nội dung ngân hàng gửi về', () => {
    const ref = newPaymentRef();
    expect(ref).toMatch(/^LC[2-9A-HJ-NP-Z]{8}$/);
    expect(findPaymentRef(`MBVCB.123456.${ref.toLowerCase()}.CT tu 0123 NGUYEN VAN A`)).toBe(ref);
    expect(findPaymentRef(`IBFT ${ref.slice(0, 5)} ${ref.slice(5)} chuyen tien`)).toBe(ref);
    expect(findPaymentRef('chuyen tien an trua')).toBeNull();
  });
});
