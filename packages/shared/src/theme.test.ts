import { describe, expect, it } from 'vitest';
import { msToNextThemeSwitch, resolveTheme, themeAt, themePref, themeScheduleText, vnMinuteOfDay } from './theme';

const at = (iso: string) => new Date(iso); // giờ UTC; giờ Việt Nam = UTC + 7

describe('Giao diện sáng và tối theo giờ Việt Nam', () => {
  it('phút trong ngày tính theo giờ Việt Nam, không theo múi giờ của máy', () => {
    expect(vnMinuteOfDay(at('2026-12-26T17:00:00Z'))).toBe(0); // 00:00 ngày 27/12 giờ VN
    expect(vnMinuteOfDay(at('2026-12-26T23:00:00Z'))).toBe(6 * 60); // 06:00
    expect(vnMinuteOfDay(at('2026-12-27T10:59:59Z'))).toBe(17 * 60 + 59);
    expect(vnMinuteOfDay(at('2026-12-27T16:59:59.999Z'))).toBe(23 * 60 + 59);
    expect(vnMinuteOfDay(at('1969-12-31T16:59:00Z'))).toBe(23 * 60 + 59); // trước mốc 1970 vẫn ra số dương
  });

  it('sáng từ 06:00 đến trước 18:00, tối từ 18:00 đến trước 06:00', () => {
    expect(themeAt(at('2026-12-26T22:59:59Z'))).toBe('dark'); // 05:59:59
    expect(themeAt(at('2026-12-26T23:00:00Z'))).toBe('light'); // 06:00:00
    expect(themeAt(at('2026-12-27T05:00:00Z'))).toBe('light'); // 12:00
    expect(themeAt(at('2026-12-27T10:59:59Z'))).toBe('light'); // 17:59:59
    expect(themeAt(at('2026-12-27T11:00:00Z'))).toBe('dark'); // 18:00:00
    expect(themeAt(at('2026-12-27T17:00:00Z'))).toBe('dark'); // 00:00
    expect(themeAt(at('2026-12-27T17:23:00Z').getTime())).toBe('dark'); // nhận cả số mili giây
  });

  it('máy ghim Luôn sáng hoặc Luôn tối thì không theo giờ; cookie lạ coi như tự động', () => {
    const night = at('2026-12-27T15:00:00Z'), noon = at('2026-12-27T05:00:00Z');
    expect(themePref('light')).toBe('light');
    expect(themePref('dark')).toBe('dark');
    expect(themePref('auto')).toBe('auto');
    expect(themePref(undefined)).toBe('auto');
    expect(themePref('DARK')).toBe('auto');
    expect(themePref('<script>')).toBe('auto');
    expect(resolveTheme('auto', night)).toBe('dark');
    expect(resolveTheme('auto', noon)).toBe('light');
    expect(resolveTheme('light', night)).toBe('light');
    expect(resolveTheme('dark', noon)).toBe('dark');
  });

  it('thời gian tới lần đổi kế tiếp luôn dương và rơi đúng mốc', () => {
    expect(msToNextThemeSwitch(at('2026-12-27T10:59:50Z'))).toBe(10_000); // 17:59:50 → 18:00
    expect(msToNextThemeSwitch(at('2026-12-27T11:00:00Z'))).toBe(12 * 3600_000); // đúng 18:00 → 06:00 hôm sau
    expect(msToNextThemeSwitch(at('2026-12-26T22:59:59.500Z'))).toBe(500); // 05:59:59,5 → 06:00
    expect(msToNextThemeSwitch(at('2026-12-26T23:00:00Z'))).toBe(12 * 3600_000); // đúng 06:00 → 18:00
    expect(msToNextThemeSwitch(at('2026-12-26T17:30:00Z'))).toBe(5.5 * 3600_000); // 00:30 → 06:00
    // đi qua từng mốc thì chế độ đổi đúng một lần
    let t = at('2026-12-27T03:17:00Z').getTime(); // 10:17
    const seen: string[] = [themeAt(t)];
    for (let i = 0; i < 4; i++) { const before = themeAt(t); t += msToNextThemeSwitch(t); expect(themeAt(t - 1)).toBe(before); expect(themeAt(t)).not.toBe(before); seen.push(themeAt(t)); }
    expect(seen).toEqual(['light', 'dark', 'light', 'dark', 'light']);
  });

  it('câu mô tả lịch đổi ghi giờ dạng HH:MM', () => {
    expect(themeScheduleText()).toBe('sáng từ 06:00, tối từ 18:00, giờ Việt Nam');
  });
});
