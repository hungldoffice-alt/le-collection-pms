import type { Page } from '@playwright/test';
import { expect, json, test } from './fixtures';

/**
 * Quản lý tài khoản (chủ dự án duyệt 26/12/2026): người giữ quyền quản lý tài khoản ở một cơ sở chỉ thấy lựa chọn mình cấp được,
 * tài khoản đặc quyền mở ra để xem kèm lý do, và không có nút sửa chức danh dùng chung.
 */
const PASSWORD = 'TaiKhoan@E2E-2026';

async function signIn(page: Page, username: string) {
  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('button', { name: /^đăng nhập/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 });
}

test.describe('Quản lý tài khoản tại một cơ sở', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('Trưởng CNTT cấp được lễ tân, chỉ xem được tài khoản đặc quyền', async ({ page, api, playwright }) => {
    const pos = Object.fromEntries((await json<{ id: string; code: string }[]>(await api.get('positions'), 200)).map((p) => [p.code, p.id]));
    const tag = Date.now().toString(36);
    const mk = async (username: string, code: string, propertyId: string | null) =>
      json(await api.post('users', { data: { username, fullName: `E2E ${username}`, password: PASSWORD, positions: [{ positionId: pos[code], propertyId }] } }), 201);
    const itm = `e2e.itm.${tag}`;
    const ktt = `e2e.ktt.${tag}`;
    await mk(itm, 'ITM', 'LE_BOUTIQUE');
    await mk(ktt, 'KTT', null);
    const anon = await playwright.request.newContext({ baseURL: (await import('../env')).API.replace(/\/?$/, '/') });
    const { accessToken } = await json<{ accessToken: string }>(await anon.post('auth/login', { data: { username: itm, password: PASSWORD } }));
    await anon.post('auth/me/release', { headers: { Authorization: `Bearer ${accessToken}` }, data: { id: '9999-99-99-99' } });
    await anon.dispose();

    await signIn(page, itm);
    await page.goto('/admin/users');
    await expect(page.getByText('Bạn cấp và sửa được tài khoản nhân viên thông thường')).toBeVisible();

    await page.getByRole('button', { name: 'Cấp tài khoản' }).click();
    const dlg = page.getByRole('dialog');
    const chucDanh = dlg.getByLabel('Chức danh');
    await expect(chucDanh.locator('option', { hasText: '(GSA)' })).toHaveCount(1);
    await expect(chucDanh.locator('option', { hasText: '(KTT)' })).toHaveCount(0);
    await expect(dlg.getByLabel('Cơ sở').locator('option')).toHaveCount(1); // chỉ cơ sở của mình, không có "Toàn chuỗi"
    await dlg.getByLabel('Tên đăng nhập').fill(`e2e.gsa.${tag}`);
    await dlg.getByLabel('Họ tên').fill('Lễ tân E2E');
    await dlg.getByLabel(/Mật khẩu ban đầu/).fill(PASSWORD);
    await chucDanh.selectOption(pos.GSA);
    await dlg.getByRole('button', { name: 'Tạo tài khoản' }).click();
    await expect(dlg).toBeHidden();

    await page.goto(`/admin/users?q=${ktt}`);
    await page.getByRole('row', { name: new RegExp(ktt.replace(/\./g, '\\.')) }).getByRole('button', { name: 'Xem' }).click();
    await expect(page.getByRole('dialog')).toContainText('nhờ quản trị toàn hệ thống');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Đặt lại' })).toHaveCount(0);

    await page.goto('/admin/positions');
    await expect(page.getByText('Chỉ quản trị toàn hệ thống được thêm hoặc sửa chức danh')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Thêm chức danh' })).toHaveCount(0);
  });
});
