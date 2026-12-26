import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Chính sách chọn cơ sở (chủ dự án duyệt 26/12/2026): cơ sở đang chọn chỉ đổi khi người dùng chủ động (ô chọn ở thanh trên, bấm thẻ / liên kết
 * của cơ sở khác, mở liên kết đến một cơ sở mình được vào). Không đổi vì Next tự tải trước liên kết, vì tải lại trang, hay vì tab khác.
 * Trước khi sửa, mục (2) đỏ: middleware ghi cookie lc_property cho cả yêu cầu tải trước.
 */
const selected = async (page: Page) => (await page.context().cookies()).find((c) => c.name === 'lc_property')?.value;

async function choose(page: Page, name: string, id: string) {
  await page.goto('/');
  await page.locator('header button').filter({ hasText: /cơ sở|^Le |Villa/ }).first().click();
  await page.getByText(name).last().click();
  await expect.poll(() => selected(page)).toBe(id);
}

test.describe('Cơ sở đang chọn không tự đổi', () => {
  test('(1) chọn Le Garden, mở lại trang chủ hai lần, vào Quầy lễ tân: vẫn là Le Garden', async ({ page }) => {
    await choose(page, 'Le Garden', 'LE_GARDEN');
    for (let i = 0; i < 2; i++) {
      await page.reload();
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(2500); // chờ các yêu cầu tải trước của trang chủ chạy xong
      expect(await selected(page)).toBe('LE_GARDEN');
    }
    await page.goto('/front-desk');
    await expect(page).toHaveURL(/property=LE_GARDEN/);
  });

  test('(2) yêu cầu tải trước và yêu cầu nền có ?property= của cơ sở khác không ghi lại cơ sở đang chọn', async ({ page }) => {
    await choose(page, 'Le Garden', 'LE_GARDEN');
    for (const headers of [{ 'next-router-prefetch': '1', rsc: '1' }, { rsc: '1' }, {}] as Record<string, string>[]) {
      const r = await page.request.get('/dashboard?property=LE_BOUTIQUE', { headers });
      expect(r.headers()['set-cookie'] ?? '').not.toContain('lc_property=');
    }
    expect(await selected(page)).toBe('LE_GARDEN');
  });

  test('(3) chủ động mở trang của cơ sở khác thì cơ sở đang chọn đổi theo; cơ sở không có thật thì không', async ({ page }) => {
    await choose(page, 'Le Garden', 'LE_GARDEN');
    await page.goto('/dashboard?property=LE_BOUTIQUE');
    await expect.poll(() => selected(page)).toBe('LE_BOUTIQUE');
    await page.goto('/accounting?property=KHONG_CO_THAT');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500);
    expect(await selected(page)).not.toBe('KHONG_CO_THAT');
  });

  test('(4) tab khác đổi cơ sở: tải lại tab này không đổi cơ sở của trang, không đổi lựa chọn chung, có dải nhắc', async ({ page, context }) => {
    await choose(page, 'Le Garden', 'LE_GARDEN');
    await page.goto('/accounting?property=LE_GARDEN');
    // tab thứ hai chủ động chuyển sang Le Boutique
    const tab2 = await context.newPage();
    await tab2.goto('/accounting?property=LE_BOUTIQUE');
    await expect.poll(() => selected(tab2)).toBe('LE_BOUTIQUE');
    // quay lại tab đầu: tải lại, trang vẫn ở Le Garden và lựa chọn chung vẫn là Le Boutique
    await page.bringToFront();
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveURL(/property=LE_GARDEN/);
    const notice = page.getByTestId('property-notice');
    await expect(notice).toContainText('Le Garden');
    await expect(notice).toContainText('Le Boutique');
    expect(await selected(page)).toBe('LE_BOUTIQUE');
    // người dùng chọn tiếp tục ở Le Garden: lúc này mới đổi lựa chọn chung
    await notice.getByRole('button', { name: /Tiếp tục ở/ }).click();
    await expect.poll(() => selected(page)).toBe('LE_GARDEN');
    await expect(notice).toBeHidden();
    await tab2.close();
  });

  test('(5) chuyển cơ sở liên tục bằng thanh trên: địa chỉ trang và lựa chọn đã nhớ luôn khớp nhau', async ({ page }) => {
    await choose(page, 'Le Garden', 'LE_GARDEN');
    await page.goto('/front-desk');
    await expect(page).toHaveURL(/property=LE_GARDEN/);
    for (const [name, id] of [['Le Boutique Hotel', 'LE_BOUTIQUE'], ['Le Garden', 'LE_GARDEN'], ['Le Lodge', 'LE_LODGE'], ['Le Garden', 'LE_GARDEN']]) {
      await page.getByRole('button', { name: 'Chọn cơ sở làm việc' }).click();
      await page.getByRole('menuitem', { name: new RegExp(`^${name}`) }).click();
      await expect(page).toHaveURL(new RegExp(`property=${id}`));
      await expect.poll(() => selected(page)).toBe(id);
    }
  });
});
