import { expect, json, test } from './fixtures';
import { P } from '../env';

/**
 * Rà UX 21/12 (đợt 2): trang chi tiết với mã sai báo "Không tìm thấy" (không còn lỗi quyền 500), trang khách mở bằng mã sai
 * có logo + hotline bấm gọi, /invoices và /payroll mở được với admin, màn hình bếp không lỗi hydrate React #418.
 */
const BAD = '00000000-0000-4000-8000-000000000000';

test.describe('Trang chi tiết mã sai', () => {
  for (const path of [`/mice/${BAD}`, `/mice/${BAD}/beo`, `/sales/contracts/${BAD}`, `/inventory/docs/${BAD}`, `/guests/${BAD}`, `/hr/employees/${BAD}`]) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: /Không tìm thấy/ })).toBeVisible();
    });
  }
});

test.describe('Trang khách mã sai: logo + hotline', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  for (const path of ['/stay/ma-sai', '/checkin/ma-sai', '/survey/ma-sai', '/upgrade/ma-sai', '/pay/ma-sai', '/invoice/ma-sai']) {
    test(path, async ({ page }) => {
      await page.goto(path);
      const box = page.locator('[data-guest-not-found]');
      await expect(box.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(box.locator('img').first()).toBeVisible();
      await expect(box.locator('a[href="tel:+84792932666"]')).toBeVisible();
    });
  }
});

test('/invoices và /payroll mở được với admin (không về trang đăng nhập)', async ({ page }) => {
  for (const [path, h] of [['/invoices', /Hoá đơn điện tử/], ['/payroll', /Bảng lương/]] as const) {
    await page.goto(path);
    expect(new URL(page.url()).pathname).toBe(path);
    await expect(page.getByRole('heading', { level: 1, name: h })).toBeVisible();
  }
});

test('Màn hình bếp không lỗi hydrate (#418)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/kitchen');
  await expect(page.getByRole('heading', { level: 1, name: /Màn hình bếp/ })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(errors.filter((e) => /418|hydrat/i.test(e))).toEqual([]);
});

test('Đổi ngày liên tiếp trên cùng màn hình: lần nào cũng chuyển (26/12)', async ({ page }) => {
  // app/loading.tsx từng làm chuyển trang cùng đường dẫn bị treo dù máy chủ đã trả dữ liệu: đừng thêm lại nếu test này đỏ
  await page.goto('/tape-chart?property=LE_BOUTIQUE');
  for (let i = 0; i < 6; i++) {
    const link = page.locator('main a[href*="days="]').nth(i % 2);
    const before = page.url();
    await link.click();
    await expect.poll(() => page.url(), { timeout: 5_000 }).not.toBe(before);
  }
});

test.describe('Menu mới (21/12 đợt 3)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test('thanh bên: nhóm Hằng ngày / Báo cáo / Thiết lập, Công cụ mở rộng, ô tìm trang không dấu', async ({ page }) => {
    await page.goto('/accounting');
    const side = page.getByRole('complementary', { name: 'Phân hệ' });
    await expect(side.getByRole('button', { name: /Hằng ngày/ })).toBeVisible();
    await expect(side.getByRole('button', { name: /Báo cáo/ })).toBeVisible();
    await expect(side.getByRole('button', { name: /Thiết lập/ })).toBeVisible();
    await expect(side.getByRole('button', { name: /Công cụ mở rộng/ })).toBeVisible();
    await side.getByRole('textbox', { name: 'Tìm trang' }).fill('doi soat ngan hang');
    await expect(side.getByRole('list', { name: 'Kết quả tìm trang' }).getByRole('link', { name: /Đối soát ngân hàng/ })).toBeVisible();
  });
  test('tên cơ sở không bị cắt trên điện thoại 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/reservations?property=LE_JARDIN');
    const btn = page.getByRole('button', { name: 'Chọn cơ sở làm việc' });
    await expect(btn).toContainText('Villa Jardin');
    const cut = await btn.locator('span').nth(1).evaluate((e) => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight + 1);
    expect(cut).toBe(false);
  });
});

test.describe('Điện thoại cảm ứng 390px (21/12 đợt 5)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('chip lọc, nút quay lại cao ≥ 44px; không tràn ngang', async ({ page }) => {
    for (const path of ['/accounting/statutory-calendar', '/revenue/yield', '/hk']) {
      await page.goto(path);
      const r = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth - innerWidth,
        low: [...document.querySelectorAll<HTMLElement>('main a.rounded-full, main a.rounded-md.border, main a.text-muted-foreground.inline-flex')]
          .map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0 && b.height < 43.5).length,
      }));
      expect(r.over, `${path} tràn ngang`).toBeLessThanOrEqual(0);
      expect(r.low, `${path} còn nút thấp dưới 44px`).toBe(0);
    }
  });
});

test('Sổ kiểm thực: không mục nào chọn sẵn; chưa bấm đủ từng mục thì chưa lưu (26/12)', async ({ page, api }) => {
  type Log = { step: string; passed: boolean; items: { item: string; ok: boolean; note: string | null }[] };
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const logs = async () => (await json<{ logs: Log[] }>(await api.get(`properties/${P}/food-safety?date=${today}`), 200)).logs;
  const before = (await logs()).length;
  await page.goto(`/haccp?property=${P}`);
  const meal = page.locator('section', { has: page.getByRole('heading', { name: 'Bữa sáng' }) });
  await meal.getByRole('button', { name: 'Ghi bước 1' }).click();
  await expect(meal.getByRole('radio')).toHaveCount(8);
  await expect(meal.getByRole('radio', { checked: true })).toHaveCount(0);
  const save = meal.getByRole('button', { name: 'Lưu (không sửa được sau khi lưu)' });
  await save.click();
  await expect(meal.getByRole('alert')).toContainText('Còn thiếu: kết quả của 4 mục chưa chọn');
  expect((await logs()).length).toBe(before);
  // ba mục đạt, một mục không đạt chưa ghi cách xử lý: vẫn chưa lưu
  const groups = meal.getByRole('radiogroup');
  for (const k of [0, 1, 2]) await groups.nth(k).getByRole('radio', { name: 'Đạt', exact: true }).click();
  await groups.nth(3).getByRole('radio', { name: 'Không đạt' }).click();
  await save.click();
  await expect(meal.getByRole('alert')).toContainText('Còn thiếu: cách xử lý của mục không đạt');
  expect((await logs()).length).toBe(before);
  // kiểm lại thấy đạt: đủ bốn mục thì lưu được, sổ ghi đúng từng mục người kiểm đã bấm
  await groups.nth(3).getByRole('radio', { name: 'Đạt', exact: true }).click();
  await save.click();
  await expect.poll(async () => (await logs()).length).toBe(before + 1);
  const last = (await logs()).at(-1)!;
  expect(last).toMatchObject({ step: 'RECEIVING', passed: true });
  expect(last.items.map((i) => i.ok)).toEqual([true, true, true, true]);
  // mở lại để ghi lần kiểm khác: form trống, không giữ kết quả lần trước
  await meal.getByRole('button', { name: 'Ghi bước 1' }).click();
  await expect(meal.getByRole('radio')).toHaveCount(8);
  await expect(meal.getByRole('radio', { checked: true })).toHaveCount(0);
});
