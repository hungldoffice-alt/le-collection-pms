import { request, type Page } from '@playwright/test';
import { visibleModules } from '../../apps/web/lib/modules';
import { API } from '../env';
import { expect, json, test } from './fixtures';

/**
 * Chính sách menu (chủ dự án duyệt 26/12/2026): menu chỉ hiện trang tài khoản mở được. Trước khi sửa, 44 trên 52 chức danh có mục menu
 * mở ra câu "không có quyền" hoặc trang lỗi (726 mục), vì menu hỏi "vai trò HOẶC quyền" còn trang và máy chủ hỏi chặt hơn.
 * Bài này lấy bốn chức danh mẫu đại diện bốn kiểu lệch đã gặp, mở từng mục menu của họ và đòi không mục nào là đường cụt:
 * lễ tân (vai trò rộng, quyền hẹp), kế toán công nợ ở một cơ sở (trang cấp chuỗi), quản lý spa (cơ sở không có phòng), người chỉ xem.
 * Quyền trên máy chủ không đổi: bài chỉ đọc /auth/me rồi so menu với trang thật.
 */
const SAMPLES: { code: string; property: string | null }[] = [
  { code: 'GSA', property: 'LE_BOUTIQUE' },
  { code: 'AP', property: 'LE_BOUTIQUE' },
  { code: 'SPA-MGR', property: 'LE_HARMONY' },
  { code: 'BOD-VIEW', property: null },
];
const PASSWORD = 'Menu@E2E-2026-xk';
/** Câu của trang khi tài khoản không dùng được trang đó */
const DEAD = /chưa được cấp quyền|không có quyền|Không đủ quyền|chưa được phép|mới xem được|Phần này dành cho|chưa được gán|Chưa có cơ sở nào bạn được giao|Màn hình này chỉ dùng cho cơ sở có|Không mở được trang|Application error/i;

const mainText = async (page: Page) => {
  await page.waitForFunction(() => !/Đang tải trang/.test((document.querySelector('main') ?? document.body).innerText), null, { timeout: 15_000 }).catch(() => {});
  return page.evaluate(() => (document.querySelector('main') ?? document.body).innerText);
};

async function signIn(page: Page, username: string) {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('button', { name: /^đăng nhập/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 });
}

test.describe('Menu chỉ hiện trang mở được', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(600_000);

  for (const s of SAMPLES) {
    test(`${s.code}: mọi mục menu đều mở ra trang dùng được`, async ({ page, api }) => {
      const positions = await json<any>(await api.get('positions'), 200);
      const pos = (positions.items ?? positions).find((p: { code: string }) => p.code === s.code);
      expect(pos, `chức danh mẫu ${s.code}`).toBeTruthy();
      const username = `e2e.menu.${s.code.toLowerCase()}`;
      const made = await api.post('users', { data: { username, fullName: `E2E menu ${s.code}`, password: PASSWORD, positions: [{ positionId: pos.id, propertyId: s.property }] } });
      expect([200, 201, 409]).toContain(made.status());

      const anon = await request.newContext({ baseURL: API.replace(/\/?$/, '/') });
      const { accessToken } = await json<{ accessToken: string }>(await anon.post('auth/login', { data: { username, password: PASSWORD } }));
      const auth = { Authorization: `Bearer ${accessToken}` };
      await anon.post('auth/me/release', { headers: auth, data: { id: '9999-99-99-99' } }); // tắt hộp "Có gì mới" để không che trang
      const me = await json<any>(await anon.get('auth/me', { headers: auth }), 200);
      const props = await json<{ id: string; kind: string }[]>(await anon.get('properties', { headers: auth }), 200);
      await anon.dispose();

      // Dựng menu đúng như khung ứng dụng dựng (apps/web/app/layout.tsx)
      const chain = me.roles.some((r: { propertyId: string | null }) => r.propertyId === null);
      const sites = (chain ? props : props.filter((p) => me.roles.some((r: { propertyId: string | null }) => r.propertyId === p.id))).map((p) => ({ id: p.id, kind: p.kind }));
      const pid = chain ? null : sites[0]?.id ?? null;
      const hrefs = [...new Set(visibleModules({ roles: me.roles, perms: me.perms, pid, sites }).flatMap((m) => m.items.map((i) => i.href)))];
      expect(hrefs.length, 'tài khoản phải còn menu để làm việc').toBeGreaterThan(3);

      await signIn(page, username);
      const dead: string[] = [];
      for (const href of hrefs) {
        const r = await page.goto(href, { waitUntil: 'load' });
        const text = await mainText(page);
        const hit = text.match(DEAD);
        if ((r?.status() ?? 0) >= 400 || hit) dead.push(`${href}: ${hit?.[0] ?? r?.status()}`);
      }
      expect(dead, 'mục menu mở ra trang không dùng được').toEqual([]);
    });
  }

  test('Mở thẳng trang không được dùng: câu báo tiếng Việt, không có mã quyền, không phải trang lỗi', async ({ page }) => {
    await signIn(page, 'e2e.menu.gsa'); // tạo ở bài trên
    for (const href of ['/accounting/cash-forecast', '/accounting/tax-audit', '/accounting/match', '/website']) {
      await page.goto(href);
      const box = page.getByTestId('no-access');
      await expect(box, href).toBeVisible();
      const text = await box.innerText();
      expect(text, href).toContain('Tài khoản của bạn chưa được cấp quyền');
      expect(text, href).not.toMatch(/\b[A-Z]{2,}\.[A-Z_.]{3,}/); // không lộ mã quyền kỹ thuật cho nhân viên
    }
  });
});
