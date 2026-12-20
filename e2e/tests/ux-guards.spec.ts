import { expect, test } from './fixtures';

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
