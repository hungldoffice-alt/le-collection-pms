import { DEFAULT_TOU, parseWindows, type TouConfig } from '@lc/shared';

/**
 * Phase 103: khung giá điện theo giờ. Mặc định theo Quyết định 963/QĐ-BCT (2026): cao điểm 17:30-22:30 thứ Hai đến thứ Bảy,
 * thấp điểm 00:00-06:00 mọi ngày, còn lại bình thường. Điện lực áp dụng khung mới khi cài lại công tơ, nên cho phép đặt lại:
 * TOU_PEAK_WINDOWS="17:30-22:30", TOU_OFFPEAK_WINDOWS="00:00-06:00", TOU_PEAK_DAYS="1,2,3,4,5,6" (0 = Chủ nhật).
 */
export function touConfig(): TouConfig {
  const days = (process.env.TOU_PEAK_DAYS ?? '').split(',').map((x) => x.trim()).filter(Boolean).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6);
  return {
    peak: process.env.TOU_PEAK_WINDOWS ? parseWindows(process.env.TOU_PEAK_WINDOWS) : DEFAULT_TOU.peak,
    offPeak: process.env.TOU_OFFPEAK_WINDOWS ? parseWindows(process.env.TOU_OFFPEAK_WINDOWS) : DEFAULT_TOU.offPeak,
    peakDays: days.length ? days : DEFAULT_TOU.peakDays,
  };
}
