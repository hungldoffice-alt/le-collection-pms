/**
 * Giao diện sáng và tối tự đổi theo giờ Việt Nam (27/12/2026): ban ngày nền sáng, từ chiều tối nền tối, không theo
 * cài đặt sáng/tối của từng máy và không theo múi giờ của máy. Giờ đổi là hai hằng số dưới đây; đổi giờ thì sửa ở đây, máy chủ và trình
 * duyệt cùng dùng. Từng máy có thể ghim Luôn sáng hoặc Luôn tối ở menu tài khoản (cookie `lc_theme`), mặc định là tự động.
 * Việt Nam (UTC+7) không đổi giờ mùa hè nên cộng thẳng 7 giờ, không cần dữ liệu múi giờ.
 */
export type ThemeMode = 'light' | 'dark';
export type ThemePref = 'auto' | ThemeMode;

export const THEME_COOKIE = 'lc_theme';
/** Sáng từ 06:00 (phút trong ngày, giờ Việt Nam) */
export const THEME_LIGHT_FROM_MIN = 6 * 60;
/** Tối từ 18:00 (phút trong ngày, giờ Việt Nam) */
export const THEME_DARK_FROM_MIN = 18 * 60;
/** Màu thanh trình duyệt trên điện thoại: bản sáng giữ giá trị đang dùng, bản tối trùng nền trang (--background trong globals.css) */
export const THEME_COLOR: Record<ThemeMode, string> = { light: '#FAF9F6', dark: '#111919' };

const VN_OFFSET_MS = 7 * 3600_000;
const DAY_MS = 86_400_000;
const ms = (now: Date | number) => (typeof now === 'number' ? now : now.getTime());
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Phút trong ngày theo giờ Việt Nam (0–1439) */
export function vnMinuteOfDay(now: Date | number = Date.now()): number {
  return Math.floor((((ms(now) + VN_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS / 60_000);
}

/** Chế độ theo giờ Việt Nam tại thời điểm `now` */
export function themeAt(now: Date | number = Date.now()): ThemeMode {
  const m = vnMinuteOfDay(now);
  return m >= THEME_LIGHT_FROM_MIN && m < THEME_DARK_FROM_MIN ? 'light' : 'dark';
}

/** Đọc lựa chọn của máy từ cookie; giá trị lạ hoặc không có = tự động */
export const themePref = (raw?: string | null): ThemePref => (raw === 'light' || raw === 'dark' ? raw : 'auto');

/** Chế độ đang áp dụng: ghim thì theo ghim, tự động thì theo giờ Việt Nam */
export const resolveTheme = (pref: ThemePref, now: Date | number = Date.now()): ThemeMode => (pref === 'auto' ? themeAt(now) : pref);

/** Số mili giây từ `now` tới lần đổi sáng/tối kế tiếp (luôn lớn hơn 0) */
export function msToNextThemeSwitch(now: Date | number = Date.now()): number {
  const vn = ms(now) + VN_OFFSET_MS;
  const dayStart = Math.floor(vn / DAY_MS) * DAY_MS;
  const next = [THEME_LIGHT_FROM_MIN, THEME_DARK_FROM_MIN, THEME_LIGHT_FROM_MIN + 1440].map((m) => dayStart + m * 60_000).find((t) => t > vn)!;
  return next - vn;
}

/** Câu mô tả lịch đổi cho menu và trang hướng dẫn: "sáng từ 06:00, tối từ 18:00, giờ Việt Nam" */
export const themeScheduleText = () => `sáng từ ${hhmm(THEME_LIGHT_FROM_MIN)}, tối từ ${hhmm(THEME_DARK_FROM_MIN)}, giờ Việt Nam`;
