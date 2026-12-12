import { describe, expect, it } from 'vitest';
import { sensitivityMatrix, simulateFeasibility } from './feasibility';

const base = { rooms: 20, adr: 1_000_000, occupancy: 0.7, rampMonths: 0, otherRevenuePct: 0, directCostPct: 0.2, commissionPct: 0, fixedMonthly: 160_000_000, capex: 1_000_000_000, months: 36, daysPerMonth: 30 };

describe('simulateFeasibility', () => {
  it('hoà vốn, GOP ổn định, thu hồi vốn', () => {
    const r = simulateFeasibility(base);
    // đóng góp / phòng-đêm 800.000; công suất hoà vốn = 160tr / (20 × 30 × 800.000) = 1/3
    expect(r.breakEvenOccupancy).toBeCloseTo(0.3333, 4);
    expect(r.stabilizedMonthlyGop).toBe(20 * 30 * 0.7 * 800_000 - 160_000_000);
    expect(r.months[0].cumulative).toBe(-1_000_000_000 + 176_000_000);
    expect(r.paybackMonth).toBe(6);
  });
  it('tăng dần công suất làm chậm thu hồi; biên âm thì không hoà vốn', () => {
    expect(simulateFeasibility({ ...base, rampMonths: 6 }).paybackMonth).toBeGreaterThan(6);
    const bad = simulateFeasibility({ ...base, directCostPct: 1, commissionPct: 0.2 });
    expect(bad.breakEvenOccupancy).toBeNull();
    expect(bad.paybackMonth).toBeNull();
  });
  it('ma trận độ nhạy', () => {
    const m = sensitivityMatrix(base, [0.9, 1], [0.5, 0.7]);
    expect(m).toHaveLength(2);
    expect(m[1].cells[1].monthlyGop).toBe(simulateFeasibility(base).stabilizedMonthlyGop);
    expect(m[0].cells[0].monthlyGop).toBeLessThan(m[1].cells[1].monthlyGop);
  });
});
