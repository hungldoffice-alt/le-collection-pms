import { describe, expect, it } from 'vitest';
import { averageRateIndex, ariStatus, classifyRun, diffPaths, laborDeviationPct, parseWindows, recommendHeadcount, tariffWindowAt } from './margin-ops';

describe('margin-ops', () => {
  it('nhân sự theo khối lượng việc', () => {
    const r = recommendHeadcount({ departures: 20, stayovers: 30, arrivals: 25, spaTreatments: 9, inHouseGuests: 80, eventGuests: 40 });
    expect(r).toEqual({ HK: 4, FO: 3, SPA: 3, FB: 5 }); // (900+600)/450=3.33→4; 45/30→2 nhưng tối thiểu 3
    expect(laborDeviationPct(3, 4)).toBe(-25);
    expect(laborDeviationPct(0, 0)).toBeNull();
  });
  it('ARI và hành lang giá', () => {
    expect(averageRateIndex(1_200_000n, [1_000_000n, 1_400_000n])).toBe(100);
    expect(averageRateIndex(900_000n, [1_200_000n])).toBe(75);
    expect(ariStatus(75)).toBe('BELOW');
    expect(averageRateIndex(null, [1n])).toBeNull();
  });
  it('khung giá điện giờ Việt Nam', () => {
    const vn = (s: string) => new Date(`${s}+07:00`);
    expect(tariffWindowAt(vn('2026-12-14T18:00:00'))).toBe('PEAK'); // thứ Hai
    expect(tariffWindowAt(vn('2026-12-13T18:00:00'))).toBe('STANDARD'); // Chủ nhật không có cao điểm
    expect(tariffWindowAt(vn('2026-12-14T03:00:00'))).toBe('OFF_PEAK');
    const r = classifyRun(vn('2026-12-14T16:30:00'), vn('2026-12-14T18:00:00'));
    expect(r).toMatchObject({ window: 'PEAK', minutes: { STANDARD: 60, PEAK: 30 } });
    expect(classifyRun(vn('2026-12-14T01:00:00'), vn('2026-12-14T03:00:00')).window).toBe('OFF_PEAK');
    expect(parseWindows('09:30-11:30, 17:00-20:00')).toEqual([[570, 690], [1020, 1200]]);
    expect(() => parseWindows('9h-11h')).toThrow();
  });
  it('so sánh kết quả hai bộ tính', () => {
    expect(diffPaths([{ night: 'a', rate: 1n }], [{ night: 'a', rate: 1n }])).toEqual([]);
    expect(diffPaths({ total: 10n, lines: [1, 2] }, { total: 11n, lines: [1] })).toEqual(['lines.length', 'total']);
  });
});
