import { expect, test } from './fixtures';
import { P, WEB } from '../env';

/**
 * Giao diện sáng và tối theo giờ Việt Nam (27/12): sáng từ 06:00, tối từ 18:00 (UTC+7, không giờ mùa hè), tính theo giờ máy chủ.
 * Máy có thể ghim Luôn sáng / Luôn tối ở menu tài khoản (cookie lc_theme). Bản in, trang gửi khách và vùng giấy của bản in xem
 * trên màn hình luôn sáng.
 */
const LIGHT_FROM = 6 * 60, DARK_FROM = 18 * 60;
const vnMinute = (now: number) => (Math.floor(now / 60_000) + 7 * 60) % 1440;
const darkAt = (now: number) => { const m = vnMinute(now); return m < LIGHT_FROM || m >= DARK_FROM; };
/** Số mili giây tới mốc đổi kế tiếp (06:00 hoặc 18:00 giờ Việt Nam) */
const msToSwitch = (now: number) => {
  const m = vnMinute(now);
  const next = m < LIGHT_FROM ? LIGHT_FROM : m < DARK_FROM ? DARK_FROM : LIGHT_FROM + 1440;
  return (next - m) * 60_000 - (now % 60_000);
};
const pin = (value: 'light' | 'dark') => ({ name: 'lc_theme', value, url: WEB });
const isDark = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.classList.contains('dark'));
/** Độ sáng 0–255 của một màu rgb()/rgba() do trình duyệt trả về */
const luma = (rgb: string) => { const [r, g, b] = (rgb.match(/[\d.]+/g) ?? []).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const colors = (page: import('@playwright/test').Page, selector = 'body') => page.locator(selector).first().evaluate((e) => { const s = getComputedStyle(e); return { bg: s.backgroundColor, fg: s.color }; });

test.describe('Giao diện sáng và tối theo giờ Việt Nam (27/12)', () => {
  test('ghim Luôn tối: máy chủ dựng sẵn trang tối, nền sẫm chữ sáng, thanh trình duyệt cùng màu nền', async ({ page, context }) => {
    await context.addCookies([pin('dark')]);
    const res = await page.goto('/dashboard');
    // Lớp dark có ngay trong HTML máy chủ trả về: trang không chớp sáng rồi mới tối
    expect(await res!.text()).toMatch(/<html[^>]*class="[^"]*\bdark\b/);
    expect(await isDark(page)).toBe(true);
    const c = await colors(page);
    expect(luma(c.bg), `nền ${c.bg}`).toBeLessThan(50);
    expect(luma(c.fg), `chữ ${c.fg}`).toBeGreaterThan(200);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#111919');
    // Thanh trên cùng không còn nền trắng gõ cứng
    const header = await colors(page, '[data-lc-header]');
    expect(luma(header.bg), `thanh trên ${header.bg}`).toBeLessThan(60);
  });

  test('ghim Luôn sáng: trang sáng dù đang là buổi tối', async ({ page, context }) => {
    await context.addCookies([pin('light')]);
    const res = await page.goto('/dashboard');
    expect(await res!.text()).not.toMatch(/<html[^>]*class="[^"]*\bdark\b/);
    expect(await isDark(page)).toBe(false);
    const c = await colors(page);
    expect(luma(c.bg), `nền ${c.bg}`).toBeGreaterThan(230);
    expect(luma(c.fg), `chữ ${c.fg}`).toBeLessThan(60);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#FAF9F6');
  });

  test('tự động trên màn hình bếp treo cả ngày: theo giờ Việt Nam của máy chủ dù máy đặt sai giờ, tự đổi khi qua mốc 06:00 và 18:00, màu thanh trình duyệt đi theo', async ({ page }) => {
    // Màn hình bếp là nơi một trang đang mở thật sự đi qua mốc đổi: nó không tự đăng xuất khi bỏ không (các trang khác đăng xuất sau 30 phút)
    // và tự lấy dữ liệu mới từ máy chủ 15 giây một lần.
    // Đồng hồ của máy (trình duyệt) đặt sai hẳn, rơi vào buổi ngược với giờ thật: đang tối thì máy chỉ 12:00 trưa, đang sáng thì máy chỉ 00:00
    // (ngày 01/01/2020, giờ Việt Nam). Giao diện vẫn phải theo giờ thật của máy chủ.
    await page.clock.install({ time: new Date(darkAt(Date.now()) ? '2020-01-01T05:00:00Z' : '2020-01-01T17:00:00Z') });
    await page.goto('/kitchen', { waitUntil: 'networkidle' });
    // Một mốc thời gian cho cả hai phép tính, để chạy sát 06:00 hay 18:00 cũng không lệch nhau
    const now = Date.now();
    const start = darkAt(now), wait = msToSwitch(now);
    const color = (dark: boolean) => (dark ? '#111919' : '#FAF9F6');
    const meta = page.locator('meta[name="theme-color"]');
    await expect.poll(() => isDark(page), { message: 'sáng hay tối lúc mở trang phải theo giờ Việt Nam của máy chủ, không theo đồng hồ của máy' }).toBe(start);
    await expect(meta).toHaveAttribute('content', color(start));
    // Chưa tới mốc: giữ nguyên
    if (wait > 120_000) { await page.clock.fastForward(wait - 60_000); expect(await isDark(page)).toBe(start); await page.clock.fastForward(62_000); } else await page.clock.fastForward(wait + 2_000);
    await expect.poll(() => isDark(page), { message: 'qua mốc thì trang đang mở tự đổi, không cần tải lại' }).toBe(!start);
    await expect(meta).toHaveAttribute('content', color(!start));
    // Sau mốc trang lại lấy dữ liệu mới: Next dựng lại thẻ màu thanh trình duyệt theo giờ của máy chủ lúc dựng dữ liệu (trong bài này máy chủ
    // vẫn ở buổi cũ vì chỉ đồng hồ trình duyệt được tua; ngoài thực tế là dữ liệu dựng ngay trước mốc). Thẻ mới phải theo chế độ đang hiện.
    await meta.evaluate((m) => m.setAttribute('data-truoc-khi-lam-moi', ''));
    await page.clock.fastForward(16_000);
    await expect.poll(() => page.evaluate(() => { const m = document.querySelector('meta[name="theme-color"]'); return m && !m.hasAttribute('data-truoc-khi-lam-moi') ? m.getAttribute('content') : 'chưa dựng lại'; }), { message: 'thẻ màu thanh trình duyệt sau khi trang lấy dữ liệu mới' }).toBe(color(!start));
    expect(await isDark(page)).toBe(!start);
    // 12 giờ sau lại đổi về
    await page.clock.fastForward(12 * 3_600_000);
    await expect.poll(() => isDark(page)).toBe(start);
    await expect(meta).toHaveAttribute('content', color(start));
  });

  test('menu tài khoản: chọn Luôn tối, Luôn sáng, Tự động theo giờ có hiệu lực ngay và được nhớ trên máy', async ({ page, context }) => {
    await page.goto('/dashboard', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Tài khoản' }).click();
    const item = (name: RegExp) => page.getByRole('menuitemradio', { name });
    await expect(item(/Tự động theo giờ/)).toHaveAttribute('aria-checked', 'true');
    // Giờ đổi ghi ngay trong lựa chọn, người dùng không phải đoán
    await expect(item(/Tự động theo giờ/)).toContainText('sáng từ 06:00, tối từ 18:00, giờ Việt Nam');

    await item(/Luôn tối/).click();
    await expect.poll(() => isDark(page)).toBe(true);
    await expect(item(/Luôn tối/)).toHaveAttribute('aria-checked', 'true');
    expect((await context.cookies()).find((c) => c.name === 'lc_theme')?.value).toBe('dark');

    await item(/Luôn sáng/).click();
    await expect.poll(() => isDark(page)).toBe(false);
    expect((await context.cookies()).find((c) => c.name === 'lc_theme')?.value).toBe('light');
    // Tải lại vẫn sáng: lựa chọn được nhớ
    await page.reload();
    expect(await isDark(page)).toBe(false);

    await page.getByRole('button', { name: 'Tài khoản' }).click();
    await item(/Tự động theo giờ/).click();
    await expect.poll(async () => (await context.cookies()).some((c) => c.name === 'lc_theme')).toBe(false);
    await expect.poll(() => isDark(page)).toBe(darkAt(Date.now()));
  });

  test('bản in luôn sáng dù trang đang tối; tờ giấy của bản in xem trên màn hình vẫn là giấy trắng chữ sẫm', async ({ page, context }) => {
    await context.addCookies([pin('dark')]);
    await page.goto(`/business-interruption/print?p=${P}`, { waitUntil: 'networkidle' });
    expect(await isDark(page)).toBe(true);
    const paper = await colors(page, '.lc-print-doc');
    expect(luma(paper.bg), `tờ giấy ${paper.bg}`).toBeGreaterThan(240);
    expect(luma(paper.fg), `chữ trên giấy ${paper.fg}`).toBeLessThan(60);
    // Khi in: cả trang dùng bộ màu sáng
    await page.emulateMedia({ media: 'print' });
    const printed = await colors(page);
    expect(luma(printed.fg), `chữ khi in ${printed.fg}`).toBeLessThan(60);
    expect(luma(printed.bg), `nền khi in ${printed.bg}`).toBeGreaterThan(230);
  });

  test.describe('trang gửi khách', () => {
    test.use({ storageState: { cookies: [], origins: [] } });
    test('không đổi theo giờ và không theo lựa chọn ghim của máy: luôn sáng', async ({ page, context }) => {
      await context.addCookies([pin('dark')]);
      await page.goto('/stay/ma-sai');
      expect(await isDark(page)).toBe(false);
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#FAF9F6');
    });
  });
});
