import { chromium, request, type FullConfig } from '@playwright/test';
import * as fs from 'node:fs';
import { ADMIN_PASSWORD, ADMIN_USER, API, WEB } from './env';

/** Đăng nhập một lần bằng giao diện, lưu cookie cho mọi luồng; tắt hộp "Có gì mới" để không che màn hình */
export default async function globalSetup(config: FullConfig) {
  if (!ADMIN_PASSWORD) throw new Error('Đặt E2E_ADMIN_PASSWORD (mật khẩu admin của CSDL thử, = SEED_ADMIN_PASSWORD khi seed)');
  const api = await request.newContext({ baseURL: API.replace(/\/?$/, '/') });
  const login = await api.post('auth/login', { data: { username: ADMIN_USER, password: ADMIN_PASSWORD } });
  if (!login.ok()) throw new Error(`Đăng nhập API lỗi ${login.status()}: ${await login.text()}`);
  const { accessToken } = await login.json();
  await api.post('auth/me/release', { data: { id: '9999-99-99-99' }, headers: { Authorization: `Bearer ${accessToken}` } });
  await api.dispose();

  const exe = config.projects[0]?.use?.launchOptions?.executablePath;
  const browser = await chromium.launch(exe ? { executablePath: exe } : undefined);
  const page = await browser.newPage({ locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' });
  await page.goto(`${WEB}/login`);
  await page.getByLabel('Tên đăng nhập').fill(ADMIN_USER);
  await page.getByLabel('Mật khẩu').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /đăng nhập/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
  fs.mkdirSync('.auth', { recursive: true });
  await page.context().storageState({ path: '.auth/admin.json' });
  await browser.close();
}
