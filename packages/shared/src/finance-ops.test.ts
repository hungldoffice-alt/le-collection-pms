import { describe, expect, it } from 'vitest';
import { agingBucket, daysPastDue, dunningStage, entryToPairs, kpiScore, mapAccount, metricScore, shouldCreditHold } from './finance-ops';

describe('Phase 89 tuổi nợ, mốc nhắc', () => {
  it('nhóm tuổi nợ', () => {
    expect(daysPastDue('2027-01-01', '2027-01-31')).toBe(30);
    expect([0, 1, 30, 31, 60, 61, 90, 91].map(agingBucket)).toEqual(['current', 'd0_30', 'd0_30', 'd31_60', 'd31_60', 'd61_90', 'd61_90', 'd90_plus']);
  });
  it('mốc nhắc', () => {
    expect([-5, -3, 0, 1, 14, 15, 40].map(dunningStage)).toEqual([null, 'T_MINUS_3', 'T_MINUS_3', 'T_PLUS_1', 'T_PLUS_1', 'T_PLUS_15', 'T_PLUS_15']);
    expect(shouldCreditHold(30)).toBe(false);
    expect(shouldCreditHold(31)).toBe(true);
  });
});

describe('Phase 91 chứng từ ghi sổ', () => {
  it('tách chứng từ nhiều dòng thành cặp Nợ/Có cân', () => {
    const pairs = entryToPairs([
      { accountCode: '131', debit: 1_155_000n, credit: 0n },
      { accountCode: '5113', debit: 0n, credit: 1_000_000n, usaliDept: 'ROOMS' },
      { accountCode: '3388', debit: 0n, credit: 50_000n },
      { accountCode: '33311', debit: 0n, credit: 105_000n },
    ]);
    expect(pairs).toHaveLength(3);
    expect(pairs.reduce((a, p) => a + p.amount, 0n)).toBe(1_155_000n);
    expect(pairs[0]).toMatchObject({ debitAccount: '131', creditAccount: '5113', amount: 1_000_000n, usaliDept: 'ROOMS' });
  });
  it('chứng từ lệch bị từ chối', () => {
    expect(() => entryToPairs([{ accountCode: '111', debit: 10n, credit: 0n }, { accountCode: '511', debit: 0n, credit: 9n }])).toThrow(/lệch/);
  });
  it('ánh xạ tài khoản ưu tiên phần mềm + bộ phận', () => {
    const map = [
      { target: 'ALL', accountCode: '5113', usaliDept: '', exportCode: '5113' },
      { target: 'ALL', accountCode: '5113', usaliDept: 'SPA', exportCode: '51132' },
      { target: 'MISA', accountCode: '5113', usaliDept: 'ROOMS', exportCode: '51131' },
    ];
    expect(mapAccount(map, 'MISA', '5113', 'ROOMS')).toBe('51131');
    expect(mapAccount(map, 'FAST', '5113', 'ROOMS')).toBe('5113');
    expect(mapAccount(map, 'FAST', '5113', 'SPA')).toBe('51132');
    expect(mapAccount(map, 'MISA', '131', null)).toBe('131');
  });
});

describe('Phase 92 KPI', () => {
  it('điểm chỉ tiêu và tổng có trọng số', () => {
    expect(metricScore(50, 100)).toBe(50);
    expect(metricScore(120, 100)).toBe(100);
    expect(metricScore(30, 60, false)).toBe(100);
    expect(metricScore(120, 60, false)).toBe(50);
    const r = kpiScore([
      { key: 'a', label: 'A', value: 100, target: 100, weight: 1, unit: '%' },
      { key: 'b', label: 'B', value: 50, target: 100, weight: 1, unit: '%' },
      { key: 'c', label: 'C', value: null, target: 100, weight: 5, unit: '%' },
    ]);
    expect(r.score).toBe(75);
  });
});
