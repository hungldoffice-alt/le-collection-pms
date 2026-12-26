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

/**
 * Rà giao diện 26/12, phần còn lại sau đợt 5: ba form thêm mới nằm trong ngăn bên (lịch gửi báo cáo, loại đồ vải, nhật ký trạm
 * nước thải), trang trống có nút làm việc tiếp theo, vùng chạm trên điện thoại cao đủ 44px (kể cả ô trên Lịch phòng).
 */
test.describe('Giao diện còn lại sau đợt 5 (26/12)', () => {
  test('Gửi báo cáo định kỳ: form đặt lịch trong ngăn bên; tới từ một báo cáo thì ngăn mở sẵn', async ({ page, api }) => {
    type S = { id: string; email: string };
    const EMAIL = 'e2e-128@example.com';
    const mine = async () => json<S[]>(await api.get('me/report-schedules'), 200);
    for (const s of await mine()) await api.delete(`me/report-schedules/${s.id}`);
    await page.goto('/reports/schedules');
    // chưa có lịch nào: trang không bày form, khung trống có đúng một nút đặt lịch
    await expect(page.locator('input[name=email]')).toHaveCount(0);
    await expect(page.getByText('Chưa có lịch gửi nào')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Đặt lịch mới' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Đặt lịch mới' }).click();
    const sheet = page.getByRole('dialog', { name: 'Đặt lịch mới' });
    await sheet.locator('input[name=email]').fill(EMAIL);
    await sheet.getByRole('button', { name: 'Đặt lịch gửi' }).click();
    // lưu xong ngăn tự đóng, lịch mới hiện trong danh sách, nút đặt lịch chuyển lên đầu trang
    await expect(sheet).toBeHidden();
    await expect(page.locator('main').getByText(EMAIL)).toBeVisible();
    expect((await mine()).map((s) => s.email)).toContain(EMAIL);
    await expect(page.getByRole('button', { name: 'Đặt lịch mới' })).toHaveCount(1);
    // tới từ một báo cáo (?key=…): ngăn mở sẵn, đã chọn đúng báo cáo đó
    const defs = await json<{ key: string }[]>(await api.get('reports'), 200);
    const key = defs[defs.length - 1].key;
    await page.goto(`/reports/schedules?key=${key}`);
    const open = page.getByRole('dialog', { name: 'Đặt lịch mới' });
    await expect(open).toBeVisible();
    await expect(open.locator('select').first()).toHaveValue(key);
    for (const s of await mine()) if (s.email === EMAIL) await api.delete(`me/report-schedules/${s.id}`);
  });

  test('Giao nhận đồ vải: thêm loại đồ vải trong ngăn bên, còn thiếu ô nào thì nút nói rõ', async ({ page, api }) => {
    const stamp = Date.now().toString(36).toUpperCase();
    const codes = async () => (await json<{ code: string; isActive: boolean }[]>(await api.get('linen-items'), 200)).filter((i) => i.isActive).map((i) => i.code);
    const wasEmpty = (await codes()).length === 0;
    await page.goto(`/hk/linen?property=${P}`);
    // hàng ô nhập ở cuối trang đã bỏ; cả trang chỉ có một nút thêm (trong khung trống khi chưa có danh mục, ở đầu trang khi đã có)
    await expect(page.getByPlaceholder('KHAN-TAM')).toHaveCount(0);
    await expect(page.getByText('Chưa có danh mục đồ vải')).toHaveCount(wasEmpty ? 1 : 0);
    const open = page.getByRole('button', { name: 'Thêm loại đồ vải' });
    await expect(open).toHaveCount(1);
    await open.click();
    const sheet = page.getByRole('dialog', { name: 'Thêm loại đồ vải' });
    const save = sheet.getByRole('button', { name: 'Thêm loại đồ vải' });
    await save.click();
    await expect(sheet.getByRole('alert')).toContainText('Còn thiếu: mã');
    await expect(sheet.getByRole('alert')).toContainText('tên loại đồ vải');
    await sheet.getByPlaceholder('KHAN-TAM').fill(`E2E-${stamp}-1`);
    await sheet.getByPlaceholder('Khăn tắm').fill('Khăn thử E2E một');
    await save.click();
    await expect.poll(codes).toContain(`E2E-${stamp}-1`);
    if (wasEmpty) {
      // loại đầu tiên: khung trống mất, ngăn đóng theo, trang hiện form gửi giặt và nút thêm lên đầu trang
      await expect(sheet).toBeHidden();
      await expect(page.getByText('Chưa có danh mục đồ vải')).toHaveCount(0);
      await expect(open).toHaveCount(1);
      await open.click();
    }
    // nút ở đầu trang: lưu xong ngăn giữ mở, hai ô trống lại để nhập loại kế tiếp
    await expect(sheet.getByPlaceholder('KHAN-TAM')).toHaveValue('');
    await sheet.getByPlaceholder('KHAN-TAM').fill(`E2E-${stamp}-2`);
    await sheet.getByPlaceholder('Khăn tắm').fill('Khăn thử E2E hai');
    await save.click();
    await expect.poll(codes).toContain(`E2E-${stamp}-2`);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByPlaceholder('KHAN-TAM')).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(page.locator('main').getByText('Khăn thử E2E hai').first()).toBeVisible();
  });

  test('Nước thải: form ghi nhật ký chỉ hiện khi bấm nút; ghi xong trang báo trạm đã ghi hôm nay', async ({ page, api }) => {
    const code = `E2E${Date.now().toString(36).toUpperCase().slice(-6)}`;
    await json(await api.post(`properties/${P}/wastewater-plants`, { data: { code, name: 'Trạm thử E2E', kind: 'DOMESTIC', standard: 'QCVN14_2025', column: 'B' } }), 201);
    await page.goto(`/maintenance/environment?property=${P}`);
    const plant = page.locator('table').first().locator('tr', { hasText: code });
    await expect(plant.getByText('Đã ghi', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Lưu lượng xả (m³)')).toHaveCount(0);
    await page.getByRole('button', { name: 'Ghi nhật ký vận hành' }).click();
    const sheet = page.getByRole('dialog', { name: 'Ghi nhật ký vận hành' });
    await sheet.locator('select').first().selectOption({ label: `${code} Trạm thử E2E` });
    await sheet.getByLabel('Lưu lượng xả (m³)').fill('12');
    await sheet.getByRole('button', { name: 'Ghi nhật ký', exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(plant.getByText('Đã ghi', { exact: true })).toHaveCount(1);
  });

  test.describe('điện thoại cảm ứng 390px', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('vùng chạm cao đủ 44px: tab, link đứng riêng, ô trên Lịch phòng', async ({ page }) => {
      for (const path of [`/tape-chart?property=${P}`, '/accounting', '/hse', '/night-audit', '/balances', '/reservations/new']) {
        await page.goto(path);
        await expect(page.locator('main h1').first()).toBeVisible();
        // Cùng quy tắc với lần đo 26/12: mọi link, nút, ô nhập trong nội dung; trừ link giữa câu văn hoặc trong ô bảng, ô nằm trong nhãn,
        // và link phủ cả thẻ (after:inset-0, bấm đâu trên thẻ cũng trúng)
        const low = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main :is(a, button, input:not([type=hidden]), select, summary, [role=tab])')]
          .filter((e) => {
            const b = e.getBoundingClientRect(), s = getComputedStyle(e);
            if (b.width <= 1 || b.height <= 1 || s.visibility === 'hidden' || b.height >= 43.5) return false;
            if (e.tagName === 'A' && s.display === 'inline' && e.closest('p,td')) return false;
            return !e.closest('label') && !e.className.includes('after:inset-0');
          })
          .map((e) => `${e.tagName.toLowerCase()} ${Math.round(e.getBoundingClientRect().height)}px "${(e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 30)}"`));
        expect(low, `${path} còn vùng chạm dưới 44px`).toEqual([]);
        // Trình duyệt điện thoại nới khung trang theo nội dung bị tràn (innerWidth tăng theo), nên so với bề rộng màn hình đã đặt
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} tràn ngang`).toBeLessThanOrEqual(390);
      }
    });

    test('bảng rộng có dữ liệu cuộn trong khung của nó, trang không tràn ngang; ngăn nhập vừa màn hình và còn nút Đóng', async ({ page, api }) => {
      const stamp = Date.now().toString(36).toUpperCase();
      // Một trạm nước thải và một loại đồ vải: hai bảng này từng làm trang rộng 469px và 502px trên màn hình 390px,
      // kéo theo ngăn nhập rộng hơn màn hình và mất nút Đóng
      await json(await api.post(`properties/${P}/wastewater-plants`, { data: { code: `E2P${stamp.slice(-6)}`, name: 'Trạm thử điện thoại', kind: 'DOMESTIC', standard: 'QCVN14_2025', column: 'B' } }), 201);
      await json(await api.post('linen-items', { data: { code: `E2P-${stamp}`, name: 'Khăn thử điện thoại' } }), 201);
      for (const path of [`/maintenance/environment?property=${P}`, `/hk/linen/par?property=${P}`]) {
        await page.goto(path);
        await expect(page.locator('main table').first()).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} tràn ngang`).toBeLessThanOrEqual(390);
      }
      await page.goto(`/maintenance/environment?property=${P}`);
      await page.getByRole('button', { name: 'Ghi nhật ký vận hành' }).click();
      const sheet = page.getByRole('dialog', { name: 'Ghi nhật ký vận hành' });
      await expect(sheet.getByRole('button', { name: 'Đóng' })).toBeInViewport({ ratio: 1 });
      // ngăn trượt vào từ mép phải: chờ hết chuyển động rồi mới so mép phải của ngăn với mép màn hình
      await expect.poll(() => sheet.evaluate((d) => d.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
    });

    test('Buồng phòng chưa được giao phòng nào: khung trống có nút Xem tất cả phòng', async ({ page, api }) => {
      const mine = await json<{ rooms: unknown[] }>(await api.get(`properties/${P}/housekeeping?mine=1`), 200);
      test.skip(mine.rooms.length > 0, 'Tài khoản thử đang được giao phòng nên không có khung trống');
      await page.goto(`/hk?property=${P}`);
      const empty = page.locator('main div.border-dashed:visible', { hasText: 'Hôm nay chưa có phòng nào giao cho bạn' });
      await empty.getByRole('link', { name: 'Xem tất cả phòng' }).click();
      await expect(page).toHaveURL(/[?&]all=1/);
      await expect(page.getByText('Hôm nay chưa có phòng nào giao cho bạn')).toHaveCount(0);
    });
  });
});
