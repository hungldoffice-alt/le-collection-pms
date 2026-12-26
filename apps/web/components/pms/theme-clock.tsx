'use client';
import { useEffect, useState } from 'react';
import { Moon, Sun, SunMoon } from 'lucide-react';
import { DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu';
import { msToNextThemeSwitch, resolveTheme, THEME_COLOR, THEME_COOKIE, themePref, themeScheduleText, type ThemeMode, type ThemePref } from '@lc/shared';

/**
 * Giao diện sáng và tối tự đổi theo giờ Việt Nam (27/12/2026). Máy chủ đã gắn lớp `dark` lên <html> theo giờ lúc dựng trang
 * (app/layout.tsx); thành phần này giữ cho trang đang mở đổi đúng mốc mà không cần tải lại, và áp ngay khi người dùng ghim Luôn sáng / Luôn tối.
 * Giờ tính theo máy chủ (độ lệch = giờ máy chủ lúc dựng trang trừ giờ máy lúc trang chạy), nên máy đặt sai giờ hay sai múi giờ vẫn đổi đúng lúc.
 */
const THEME_EVENT = 'lc:theme';
let skew = 0;

const readPref = (): ThemePref => themePref(document.cookie.match(new RegExp(`(?:^|; )${THEME_COOKIE}=([^;]*)`))?.[1]);

function apply(): ThemeMode {
  const pref = readPref();
  const mode = resolveTheme(pref, Date.now() + skew);
  const root = document.documentElement;
  if (root.classList.contains('dark') !== (mode === 'dark')) root.classList.toggle('dark', mode === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[mode]);
  return mode;
}

/** Ghim hoặc bỏ ghim trên máy này (cookie một năm; tự động thì xoá cookie), áp ngay ở mọi thẻ đang hiện */
export function setThemePref(pref: ThemePref) {
  document.cookie = pref === 'auto' ? `${THEME_COOKIE}=; path=/; max-age=0; samesite=lax` : `${THEME_COOKIE}=${pref}; path=/; max-age=31536000; samesite=lax`;
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function ThemeClock({ serverNow }: { serverNow: number }) {
  useEffect(() => {
    skew = serverNow - Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      apply();
      clearTimeout(timer);
      // Hẹn tới đúng mốc đổi kế tiếp (thêm nửa giây cho chắc đã qua mốc). Trình duyệt hay hoãn đồng hồ của thẻ nền, nên khi thẻ hiện lại cũng tính lại.
      timer = setTimeout(tick, msToNextThemeSwitch(Date.now() + skew) + 500);
    };
    const onShow = () => { if (document.visibilityState === 'visible') tick(); };
    // Next dựng lại thẻ meta theme-color mỗi lần trang nhận dữ liệu mới từ máy chủ (chuyển trang, màn hình bếp tự làm mới 15 giây một lần).
    // Dữ liệu dựng ngay trước mốc đổi, hoặc trước khi máy vừa ghim chế độ khác, mang màu cũ: đặt lại theo chế độ đang hiện.
    const head = new MutationObserver(() => { apply(); });
    head.observe(document.head, { childList: true });
    tick();
    window.addEventListener(THEME_EVENT, tick);
    window.addEventListener('pageshow', onShow);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearTimeout(timer);
      head.disconnect();
      window.removeEventListener(THEME_EVENT, tick);
      window.removeEventListener('pageshow', onShow);
      document.removeEventListener('visibilitychange', onShow);
    };
    // serverNow chỉ dùng một lần lúc trang chạy: lần dựng lại sau của máy chủ không làm lệch đồng hồ đã tính
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/** Mục chọn giao diện trong menu tài khoản: tự động theo giờ Việt Nam (mặc định), luôn sáng, luôn tối. Lựa chọn lưu theo máy. */
export function ThemeMenu({ initial }: { initial: ThemePref }) {
  const [pref, setPref] = useState<ThemePref>(initial);
  useEffect(() => {
    const sync = () => setPref(readPref());
    sync();
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  }, []);
  return (
    <>
      <DropdownMenuLabel id="lc-theme-label">Giao diện trên máy này</DropdownMenuLabel>
      <DropdownMenuRadioGroup aria-labelledby="lc-theme-label" value={pref} onValueChange={(v) => { const p = themePref(v); setPref(p); setThemePref(p); }}>
        <DropdownMenuRadioItem value="auto">
          <SunMoon className="text-muted-foreground" />
          <span>
            Tự động theo giờ
            <span className="block text-xs text-muted-foreground">{themeScheduleText()}</span>
          </span>
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="light">
          <Sun className="text-muted-foreground" />
          Luôn sáng
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="dark">
          <Moon className="text-muted-foreground" />
          Luôn tối
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </>
  );
}
