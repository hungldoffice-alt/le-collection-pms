import { describe, expect, it } from 'vitest';
import { buildJournal, journalToMisaCsv } from './journal';

describe('buildJournal', () => {
  const charges = [
    { usaliDept: 'ROOMS', revenueAccount: '5113', net: 2_000_000n, serviceCharge: 100_000n, vat: 168_000n },
    { usaliDept: 'ROOMS', revenueAccount: '5113', net: -200_000n, serviceCharge: -10_000n, vat: -16_800n },
    { usaliDept: 'FB', revenueAccount: '5113', net: 1_000_000n, serviceCharge: 50_000n, vat: 105_000n },
    { usaliDept: 'MINIBAR', revenueAccount: '5111', net: 100_000n, serviceCharge: 5_000n, vat: 8_400n },
  ];
  const payments = [
    { method: 'CASH', amount: 1_000_000n },
    { method: 'VIETQR', amount: 2_000_000n },
    { method: 'CITY_LEDGER', amount: 500_000n },
  ];

  it('gộp theo bộ phận USALI và tài khoản, cân Nợ/Có', () => {
    const j = buildJournal(charges, payments);
    const room = j.find((p) => p.usaliDept === 'ROOMS' && p.creditAccount === '5113');
    expect(room).toMatchObject({ debitAccount: '131', amount: 1_800_000n });
    expect(j.find((p) => p.creditAccount === '5111')).toMatchObject({ amount: 100_000n, usaliDept: 'MINIBAR' });
    expect(j.find((p) => p.usaliDept === 'FB' && p.creditAccount === '33311')?.amount).toBe(105_000n);
    expect(j.find((p) => p.debitAccount === '1121')).toMatchObject({ creditAccount: '131', amount: 2_000_000n });
    expect(j.some((p) => p.description.includes('CITY_LEDGER'))).toBe(false);
    const grossCharges = charges.reduce((a, c) => a + c.net + c.serviceCharge + c.vat, 0n);
    const debit131 = j.filter((p) => p.debitAccount === '131').reduce((a, p) => a + p.amount, 0n);
    expect(debit131).toBe(grossCharges);
  });

  it('số âm thì đảo Nợ/Có, mọi dòng dương, bỏ dòng 0', () => {
    const j = buildJournal([{ usaliDept: 'SPA', revenueAccount: '5113', net: -500_000n, serviceCharge: 0n, vat: -40_000n }], [{ method: 'CASH', amount: -540_000n }]);
    expect(j.every((p) => p.amount > 0n)).toBe(true);
    expect(j).toHaveLength(3);
    expect(j[0]).toMatchObject({ debitAccount: '5113', creditAccount: '131', amount: 500_000n });
    expect(j[2]).toMatchObject({ debitAccount: '131', creditAccount: '1111', amount: 540_000n });
  });

  it('CSV có BOM, ngày dd/MM/yyyy, thoát dấu phẩy', () => {
    const csv = journalToMisaCsv([{ businessDate: '2026-12-08', voucherNo: 'NA-BTQ-20261208', description: 'Doanh thu, phòng', debitAccount: '131', creditAccount: '5113', amount: 1_800_000n, usaliDept: 'ROOMS', propertyId: 'LE_BOUTIQUE' }]);
    expect(csv.startsWith('﻿Ngày hạch toán')).toBe(true);
    expect(csv).toContain('08/12/2026,08/12/2026,NA-BTQ-20261208,"Doanh thu, phòng",131,5113,1800000,ROOMS,LE_BOUTIQUE');
  });
});

describe('buildJournal: thẻ và ví điện tử treo ở 1388', () => {
  it('thẻ ghi 13881, ví ghi 13882, chuyển khoản và VietQR vẫn ghi 1121; hoàn tiền thẻ đảo chiều', () => {
    const j = buildJournal([], [{ method: 'CARD', amount: 500_000n }, { method: 'EWALLET', amount: 200_000n }, { method: 'BANK_TRANSFER', amount: 300_000n }, { method: 'VIETQR', amount: 100_000n }]);
    expect(j.map((p) => [p.debitAccount, p.creditAccount, p.amount])).toEqual([['1121', '131', 300_000n], ['13881', '131', 500_000n], ['13882', '131', 200_000n], ['1121', '131', 100_000n]]);
    expect(buildJournal([], [{ method: 'CARD', amount: -70_000n }])[0]).toMatchObject({ debitAccount: '131', creditAccount: '13881', amount: 70_000n });
  });
});

describe('buildJournal: phiếu quà tặng', () => {
  it('bán phiếu ghi Có 3387, dùng phiếu ghi Nợ 3387', () => {
    const j = buildJournal([{ usaliDept: 'NONOP', revenueAccount: '3387', net: 500_000n, serviceCharge: 0n, vat: 0n }], [{ method: 'CARD', amount: 500_000n }, { method: 'GIFT_VOUCHER', amount: 200_000n }]);
    expect(j.find((p) => p.creditAccount === '3387')).toMatchObject({ debitAccount: '131', amount: 500_000n, description: 'Bán phiếu quà tặng (doanh thu chưa thực hiện)' });
    expect(j.find((p) => p.debitAccount === '3387')).toMatchObject({ creditAccount: '131', amount: 200_000n });
  });
});
