import { describe, expect, it } from 'vitest';
import { commitCalc, commitPeriods, isoWeekday } from './allotment-commit';

const cell = (night: string, rooms: number, picked: number, rate: bigint) => ({ night, roomTypeId: 't', rooms, picked, rate });

describe('commitCalc', () => {
  const cells = [cell('2027-07-01', 10, 4, 1_000_000n), cell('2027-07-02', 10, 12, 2_000_000n)];

  it('mua đứt: trả từng đêm không dùng, đêm dùng vượt không bù cho đêm thiếu', () => {
    const r = commitCalc({ kind: 'HARD', commitBp: null, penaltyBp: 10000 }, cells);
    expect(r).toMatchObject({ contracted: 20, picked: 16, guaranteed: 20, shortfall: 6, amount: 6_000_000n });
    expect(commitCalc({ kind: 'HARD', commitBp: null, penaltyBp: 5000 }, cells).amount).toBe(3_000_000n);
  });

  it('cam kết: tính gộp cả kỳ theo giá bình quân của quỹ', () => {
    expect(commitCalc({ kind: 'COMMIT', commitBp: 8000, penaltyBp: 10000 }, cells)).toMatchObject({ guaranteed: 16, shortfall: 0, amount: 0n });
    const r = commitCalc({ kind: 'COMMIT', commitBp: 9000, penaltyBp: 10000 }, cells);
    expect(r).toMatchObject({ guaranteed: 18, shortfall: 2, avgRate: 1_500_000n, amount: 3_000_000n, usedBp: 8000 });
    expect(commitCalc({ kind: 'COMMIT', commitBp: 8500, penaltyBp: 10000 }, [cell('2027-07-01', 3, 0, 100n)]).guaranteed).toBe(3); // làm tròn lên
  });

  it('giữ mềm và kỳ không có quỹ phòng: không thu gì', () => {
    expect(commitCalc({ kind: 'SOFT', commitBp: null, penaltyBp: 10000 }, cells)).toMatchObject({ shortfall: 0, amount: 0n });
    expect(commitCalc({ kind: 'COMMIT', commitBp: 8000, penaltyBp: 10000 }, [])).toMatchObject({ contracted: 0, amount: 0n, usedBp: 0 });
  });
});

describe('commitPeriods', () => {
  it('từng tháng, tháng đầu và cuối cắt theo hạn hợp đồng, qua năm mới', () => {
    expect(commitPeriods('HARD', 'MONTH', '2026-11-15', '2027-01-10')).toEqual([
      { period: '2026-11', from: '2026-11-15', to: '2026-11-30' },
      { period: '2026-12', from: '2026-12-01', to: '2026-12-31' },
      { period: '2027-01', from: '2027-01-01', to: '2027-01-10' },
    ]);
  });
  it('cả hợp đồng chỉ áp cho cam kết; giữ mềm không có kỳ chốt', () => {
    expect(commitPeriods('COMMIT', 'CONTRACT', '2027-01-01', '2027-12-31')).toHaveLength(1);
    expect(commitPeriods('HARD', 'CONTRACT', '2027-01-01', '2027-12-31')).toHaveLength(12);
    expect(commitPeriods('SOFT', 'MONTH', '2027-01-01', '2027-12-31')).toEqual([]);
  });
});

it('isoWeekday: thứ Hai là 1, Chủ nhật là 7', () => {
  expect([isoWeekday('2026-12-21'), isoWeekday('2026-12-27')]).toEqual([1, 7]);
});
