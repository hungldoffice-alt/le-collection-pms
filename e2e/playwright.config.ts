import { defineConfig, devices } from '@playwright/test';

/**
 * Phase 88: E2E chạy trên API + web đã build và đang chạy (xem README.md). Không tự khởi động máy chủ để CI và máy dev
 * dùng chung một cách: E2E_WEB_URL / E2E_API_URL trỏ tới bản đang chạy, CSDL phải là CSDL thử (seed mới), KHÔNG chạy trên máy thật.
 * Chạy tuần tự (1 worker): các luồng dùng chung một cơ sở và luồng cuối chạy kiểm toán đêm, đổi ngày kinh doanh.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : 'list',
  globalSetup: require.resolve('./global-setup'),
  use: {
    baseURL: process.env.E2E_WEB_URL ?? 'http://localhost:3000',
    storageState: '.auth/admin.json',
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : undefined,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
