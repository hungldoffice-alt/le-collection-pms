import { describe, expect, it } from 'vitest';
import { deductibilityOnCreate, deductibilityOnPay, einvoiceSla, isDigitalAsset, lineVatConsistent, taxCategoryOf, taxPackUnexplained } from './tax-ops';

describe('Phase 93 nhóm thuế, hạn gửi trong ngày', () => {
  it('xếp nhóm theo bộ phận', () => {
    expect(['ROOM', 'SPA', 'FB_FOOD', 'FB_ALCOHOL', 'LAUNDRY', 'MINIBAR'].map(taxCategoryOf)).toEqual(['ROOM_SERVICES', 'SPA_WELLNESS', 'FNB_STANDARD', 'ALCOHOL_EXCISE', 'OTHER_SERVICES', 'FNB_STANDARD']);
  });
  it('thuế dòng phải khớp thuế suất của dòng', () => {
    expect(lineVatConsistent(1_000_000n, 800, 80_000n)).toBe(true);
    expect(lineVatConsistent(1_000_000n, 800, 80_002n, 2)).toBe(true);
    expect(lineVatConsistent(1_000_000n, 800, 90_000n, 3)).toBe(false); // trộn 8% và 10% thành một dòng
    expect(lineVatConsistent(500_000n, 0, 0n)).toBe(true);
    expect(lineVatConsistent(-100_000n, 1000, -10_000n)).toBe(true);
  });
  it('quá hạn trong ngày', () => {
    const at = new Date('2027-01-10T03:00:00Z'); // 10:00 giờ VN
    expect(einvoiceSla({ status: 'PENDING', createdAt: at }, new Date('2027-01-10T03:30:00Z'), 60)).toBe('OK');
    expect(einvoiceSla({ status: 'PENDING', createdAt: at }, new Date('2027-01-10T04:30:00Z'), 60)).toBe('LATE');
    expect(einvoiceSla({ status: 'PENDING', createdAt: at }, new Date('2027-01-10T17:30:00Z'), 60)).toBe('MISSED_DAY'); // 00:30 ngày 11 giờ VN
    expect(einvoiceSla({ status: 'FAILED', createdAt: at }, new Date('2027-01-10T04:00:00Z'))).toBe('FAILED');
    expect(einvoiceSla({ status: 'ISSUED', createdAt: at, issuedAt: new Date('2027-01-10T05:00:00Z') }, new Date())).toBe('OK');
  });
});

describe('Phase 95, 96', () => {
  it('tài sản số', () => {
    expect(isDigitalAsset('SSL_CERT')).toBe(true);
    expect(isDigitalAsset('FIRE_SAFETY')).toBe(false);
  });
  it('ngưỡng 5 triệu, chứng từ không dùng tiền mặt', () => {
    expect(deductibilityOnCreate(4_999_999n)).toBe('NOT_REQUIRED');
    expect(deductibilityOnCreate(5_000_000n)).toBe('PENDING_PAYMENT');
    expect(deductibilityOnPay(6_000_000n, 'CASH', null)).toBe('NON_DEDUCTIBLE_TAX_ADJUSTMENT');
    expect(deductibilityOnPay(6_000_000n, 'BANK', '')).toBeNull();
    expect(deductibilityOnPay(6_000_000n, 'BANK', 'FT2701100001')).toBe('DEDUCTIBLE');
    expect(deductibilityOnPay(1_000_000n, 'CASH', null)).toBe('NOT_REQUIRED');
  });
  it('đối chiếu thuế năm không còn chênh lệch', () => {
    const b = { earned: 1000n, invoiced: 900n, notYetInvoiced: 200n, priorYearRevenueInvoiced: 150n, nextYearRevenueInvoiced: 0n, earnedOnPriorInvoices: 50n, invoiceFolioDifference: 0n, unlinkedInvoices: 0n };
    expect(taxPackUnexplained(b)).toBe(0n);
    expect(taxPackUnexplained({ ...b, earned: 1010n })).toBe(10n);
  });
});
