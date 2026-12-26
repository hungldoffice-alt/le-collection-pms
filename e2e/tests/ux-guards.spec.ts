import { addDays, businessDate, expect, json, test } from './fixtures';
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

/**
 * Giao diện còn sót sau PR trả nhà cung cấp (26/12).
 * Trước đó: nút và link đặt ở đầu trang (PageHeader `actions`) bị ẩn dưới 640px, đo được 27 trên 40 trang có nút không thấy được trên
 * điện thoại; thẻ Sổ cái rộng 489px và thẻ Thuế GTGT rộng 398px trên màn hình 390px; thẻ Mua vào ở màn hình 1280px phải cuộn
 * ngang trong bảng mới thấy cột thanh toán vì hai form nhập nằm cạnh bảng.
 */
test.describe('Nút đầu trang trên điện thoại, thẻ Kế toán, thẻ Mua vào (26/12)', () => {
  test('Kế toán, thẻ Mua vào ở màn hình 1280px: bảng không phải cuộn ngang; nhập hoá đơn và thêm nhà cung cấp trong ngăn bên', async ({ page, api }) => {
    const stamp = Date.now().toString(36).toUpperCase();
    const bd = await businessDate(api);
    const s = await json<{ id: string; code: string }>(await api.post('accounting/suppliers', { data: { code: `E2E-MV-${stamp}`, name: `Mua vào thử ${stamp}`, paymentTermDays: 7 } }), 201);
    await json(await api.post('accounting/purchase-invoices', { data: { supplierId: s.id, propertyId: P, serial: '1C26TMV', invoiceNo: '0001', invoiceDate: bd, description: 'Hàng thử bảng Mua vào', expenseAccount: '6422', net: '6000000', vatRateBp: 1000 } }), 201);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/accounting?tab=purchases&from=${addDays(bd, -40)}&to=${addDays(bd, 1)}`);
    const table = page.locator('main table').first();
    // dòng của lần chạy này: tên nhà cung cấp có mã lần chạy (bảng hiện tên, không hiện mã nhà cung cấp)
    await expect(table.locator('tr').filter({ hasText: stamp })).toHaveCount(1);
    // bảng nằm gọn trong khung của nó: cột thanh toán và nút Huỷ thấy được mà không phải cuộn ngang
    expect(await table.evaluate((t) => t.scrollWidth - t.parentElement!.clientWidth), 'bảng hoá đơn còn phải cuộn ngang').toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'trang tràn ngang').toBeLessThanOrEqual(1280);
    // form không bày sẵn trên trang nữa
    await expect(page.getByRole('button', { name: 'Ghi sổ hoá đơn' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Nhập hoá đơn' }).click();
    const sheet = page.getByRole('dialog', { name: 'Nhập hoá đơn mua vào' });
    await sheet.getByRole('combobox', { name: 'Nhà cung cấp' }).selectOption(s.id);
    await sheet.getByLabel('Ký hiệu').fill('1C26TMV');
    await sheet.getByLabel('Số HĐ').fill('0002');
    await sheet.getByLabel('Nội dung mua hàng').fill('Hàng thử nhập trong ngăn bên');
    await sheet.getByLabel('Tiền hàng (chưa thuế)').fill('1000000');
    await sheet.getByRole('button', { name: 'Ghi sổ hoá đơn' }).click();
    await expect(sheet.getByText(/Đã ghi hoá đơn, tổng 1\.080\.000/)).toBeVisible();
    // ghi xong ngăn vẫn mở để nhập hoá đơn kế tiếp, nhà cung cấp và ký hiệu được giữ lại
    await expect(sheet.getByRole('combobox', { name: 'Nhà cung cấp' })).toHaveValue(s.id);
    await expect(sheet.getByLabel('Ký hiệu')).toHaveValue('1C26TMV');
    await expect(sheet.getByLabel('Số HĐ')).toHaveValue('');
    await sheet.getByRole('button', { name: 'Đóng' }).click();
    await expect(sheet).toBeHidden();
    await expect(table.locator('tr').filter({ hasText: '1C26TMV/0002' }).filter({ hasText: stamp })).toHaveCount(1);
    // thêm nhà cung cấp: lưu xong ngăn tự đóng, nhà cung cấp mới có trong bảng
    await page.getByRole('button', { name: 'Thêm nhà cung cấp' }).click();
    const add = page.getByRole('dialog', { name: 'Thêm nhà cung cấp' });
    await add.getByLabel('Mã', { exact: true }).fill(`E2E-MW-${stamp}`);
    await add.getByLabel('Tên', { exact: true }).fill(`Nhà cung cấp thêm trong ngăn ${stamp}`);
    await add.getByRole('button', { name: 'Lưu', exact: true }).click();
    await expect(add).toBeHidden();
    await expect(page.locator('main').getByText(`E2E-MW-${stamp}`, { exact: true })).toBeVisible();
  });

  test.describe('điện thoại cảm ứng 390px', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const width = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.scrollWidth);

    test('nút và link ở đầu trang thấy được trên điện thoại, cao đủ 44px, trang không tràn ngang', async ({ page }) => {
      const cases: [path: string, role: 'button' | 'link', name: string][] = [
        ['/admin/users', 'button', 'Cấp tài khoản'],
        ['/admin/positions', 'button', 'Thêm chức danh'],
        [`/assets?property=${P}`, 'button', 'Ghi tăng tài sản'],
        [`/liability?property=${P}`, 'button', 'Lập hồ sơ sự cố'],
        [`/inventory?property=${P}`, 'button', 'Chuyển kho'],
        [`/inventory?property=${P}`, 'button', 'Kiểm kê'],
        ['/accounting/working-capital', 'link', '24 tháng'],
        ['/accounting/statutory-calendar', 'button', 'Sinh kỳ mới và nhắc hạn ngay'],
        ['/guests', 'link', 'Hồ sơ trùng'],
        [`/transfers?property=${P}`, 'link', 'Đội xe, nhiên liệu'],
      ];
      let at = '';
      for (const [path, role, name] of cases) {
        if (path !== at) await page.goto((at = path));
        const el = page.locator('main').getByRole(role, { name, exact: true }).filter({ visible: true });
        await expect(el, `${path}: không thấy "${name}"`).toHaveCount(1);
        expect((await el.boundingBox())!.height, `${path}: "${name}" thấp hơn 44px`).toBeGreaterThanOrEqual(43.5);
        expect(await width(page), `${path} tràn ngang`).toBeLessThanOrEqual(390);
      }
    });

    test('trang đã có nút riêng cho điện thoại không hiện thêm bản ở đầu trang', async ({ page }) => {
      // Quầy lễ tân: ba nút nằm ở thanh dưới đáy màn hình, bản ở đầu trang chỉ dành cho màn hình rộng
      await page.goto(`/front-desk?property=${P}`);
      const main = page.locator('main');
      await expect(main.getByRole('link', { name: 'Đặt phòng', exact: true }).filter({ visible: true })).toHaveCount(1);
      await expect(main.getByRole('link', { name: 'Đặt phòng mới', exact: true }).filter({ visible: true })).toHaveCount(0);
      // Kho: Xuất dùng, Nhập kho ở thanh dưới đáy; Chuyển kho, Kiểm kê dưới hàng thẻ. Mỗi nút đúng một bản thấy được
      await page.goto(`/inventory?property=${P}`);
      for (const name of ['Nhập kho', 'Xuất dùng', 'Chuyển kho', 'Kiểm kê']) await expect(main.getByRole('button', { name, exact: true }).filter({ visible: true }), name).toHaveCount(1);
    });

    test('Kế toán: thẻ Sổ cái và thẻ Thuế GTGT không tràn ngang; thẻ Công nợ, hai nút đổi cách xem cao đủ 44px', async ({ page }) => {
      await page.goto('/accounting?tab=ledger&account=331');
      const pick = page.getByRole('combobox', { name: 'Tài khoản' });
      await expect(pick).toBeVisible();
      // ô chọn tài khoản từng rộng 473px theo tên tài khoản dài nhất
      expect((await pick.boundingBox())!.width, 'ô chọn tài khoản rộng hơn màn hình').toBeLessThanOrEqual(390);
      expect(await width(page), 'thẻ Sổ cái tràn ngang').toBeLessThanOrEqual(390);
      await page.goto('/accounting?tab=vat');
      await expect(page.getByRole('link', { name: 'CSV nhập HTKK' })).toBeVisible();
      expect(await width(page), 'thẻ Thuế GTGT tràn ngang').toBeLessThanOrEqual(390);
      // thẻ Công nợ: Tổng hợp, Tuổi nợ từng là hai chữ cao 19px đứng cạnh hàng chip tài khoản
      await page.goto('/accounting?tab=partners&account=331');
      for (const name of ['Tổng hợp', 'Tuổi nợ']) {
        const el = page.locator('main').getByRole('link', { name, exact: true });
        await expect(el).toBeVisible();
        expect((await el.boundingBox())!.height, `thẻ Công nợ: "${name}" thấp hơn 44px`).toBeGreaterThanOrEqual(43.5);
      }
      await expect(page.locator('main').getByRole('link', { name: 'Tổng hợp', exact: true })).toHaveAttribute('aria-current', 'page');
      expect(await width(page), 'thẻ Công nợ tràn ngang').toBeLessThanOrEqual(390);
    });
  });
});

test.describe('Màn hình rà nốt khi đã có dữ liệu mẫu (26/12)', () => {
  test.describe('điện thoại cảm ứng 390px', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('Sự kiện: tên dài xuống dòng thứ hai, trang không tràn ngang', async ({ page, api }) => {
      const bd = await businessDate(api);
      const name = `Hội nghị khách hàng thường niên Công ty Cổ phần Dược phẩm Thử Nghiệm ${Date.now().toString(36).toUpperCase()}`;
      const ev = await json<{ id: string }>(await api.post(`properties/${P}/events`, { data: { name, kind: 'CONFERENCE', contactName: 'Nguyễn Thị Hồng Nhung', pax: 120, startDate: addDays(bd, 20), endDate: addDays(bd, 21) } }), 201);
      try {
        await page.goto(`/mice?property=${P}`);
        const title = page.locator('main').getByText(name, { exact: true });
        await expect(title).toBeVisible();
        // Lưới không khai số cột từng nở theo tên sự kiện viết một dòng: trang rộng 796px trên màn hình 390px
        expect(await page.evaluate(() => document.documentElement.scrollWidth), 'trang Sự kiện tràn ngang').toBeLessThanOrEqual(390);
        expect((await title.boundingBox())!.height, 'tên sự kiện vẫn bị cắt ở một dòng').toBeGreaterThan(30);
      } finally {
        // sự kiện mới hỏi (INQUIRY) không huỷ được, chỉ ghi "mất": ra khỏi các cột đang theo
        await api.post(`events/${ev.id}/status`, { data: { status: 'LOST', reason: 'Dọn dữ liệu thử e2e' } });
      }
    });
  });

  test.describe('máy tính bảng 768px', () => {
    test.use({ viewport: { width: 768, height: 1024 } });
    test('Ô số ở đầu trang: ngày và số tiền dài nằm trọn một dòng, không ngắt giữa chừng', async ({ page }) => {
      // Bốn ô một hàng ở 768px, mỗi ô rộng 137px: "26/12/2026" cỡ 27,6px không vừa, từng bị ngắt thành hai dòng ("26/12/20" rồi "26")
      await page.goto(`/package-entitlements?property=${P}`);
      const value = page.locator('main .lc-stat', { hasText: 'Ngày kinh doanh' }).locator('.lc-stat-value');
      await expect(value).toHaveText(/^\d{2}\/\d{2}\/\d{4}$/);
      const m = await value.evaluate((e) => ({ h: e.getBoundingClientRect().height, line: parseFloat(getComputedStyle(e).lineHeight), font: parseFloat(getComputedStyle(e).fontSize), fits: e.scrollWidth <= e.clientWidth }));
      expect(m.h, 'ngày kinh doanh bị ngắt thành nhiều dòng').toBeLessThanOrEqual(m.line + 1);
      expect(m.fits, 'ngày kinh doanh rộng hơn ô').toBe(true);
      expect(m.font, 'cỡ chữ thu quá nhỏ').toBeGreaterThanOrEqual(16);
    });
  });

  test('Quét tem bình chữa cháy: kỳ kiểm ghi ngày dd/mm/yyyy, kim áp suất hỏi một lần, thiếu ảnh thì nút nói rõ', async ({ page, api }) => {
    const stamp = Date.now().toString(36).toUpperCase().slice(-6);
    type Cp = { id: string; qrToken: string };
    const make = async (code: string, requiresPhoto: boolean) =>
      json<Cp>(await api.post(`properties/${P}/inspections/checkpoints`, { data: { code, name: 'Bình chữa cháy thử e2e', kind: 'FIRE_EXTINGUISHER', frequency: 'DAILY', requiresPhoto } }), 201);
    const photo = await make(`E2E-A${stamp}`, true);
    const free = await make(`E2E-B${stamp}`, false);
    const gauge = page.getByRole('checkbox', { name: 'Kim áp suất ở vùng xanh' });
    try {
      // Điểm bắt buộc ảnh: nút vẫn bấm được, bấm thì nói rõ còn thiếu gì và chưa ghi gì
      await page.goto(`/inspections/scan/${photo.qrToken}`);
      await expect(page.getByText(/Kỳ kiểm: ngày \d{2}\/\d{2}\/\d{4}/)).toBeVisible();
      await expect(gauge).toHaveCount(1);
      await page.getByRole('button', { name: 'Ghi kết quả' }).click();
      await expect(page.getByRole('alert').filter({ hasText: 'Điểm này bắt buộc có ảnh' })).toBeVisible();
      expect((await json<{ doneThisPeriod: unknown }>(await api.get(`inspections/scan/${photo.qrToken}`), 200)).doneThisPeriod).toBeNull();

      // Bỏ tick kim áp suất: ghi bất thường, lý do nêu đúng một lần (trước đây vừa "Áp suất bình không đạt" vừa "Không đạt: Kim áp suất…")
      await page.goto(`/inspections/scan/${free.qrToken}`, { waitUntil: 'networkidle' });
      await expect(gauge).toHaveCount(1);
      await expect(async () => {
        await gauge.uncheck();
        await expect(page.getByRole('button', { name: 'Ghi BẤT THƯỜNG' })).toBeVisible({ timeout: 2_000 });
      }).toPass();
      await page.getByRole('button', { name: 'Ghi BẤT THƯỜNG' }).click();
      await expect(page.getByText('Đã ghi: BẤT THƯỜNG, đã báo quản lý')).toBeVisible();
      const logs = await json<{ result: string; readings: unknown; issues: string[] }[]>(await api.get(`properties/${P}/inspections/logs?checkpointId=${free.id}`), 200);
      expect(logs).toHaveLength(1);
      expect(logs[0].result).toBe('ABNORMAL');
      expect(logs[0].readings).toEqual({ pressureOk: false });
      expect(logs[0].issues).toHaveLength(1);
    } finally {
      // dọn: xác nhận cảnh báo vừa sinh, ngừng theo dõi hai điểm thử
      const board = await json<{ alerts: { id: string; checkpointId: string }[] }>(await api.get(`properties/${P}/inspections/board`), 200);
      for (const a of board.alerts) if (a.checkpointId === free.id) await api.post(`properties/${P}/inspections/alerts/${a.id}/ack`, { data: { note: 'Dọn dữ liệu thử e2e' } });
      for (const c of [photo, free]) await api.patch(`properties/${P}/inspections/checkpoints/${c.id}`, { data: { isActive: false } });
    }
  });
});

/**
 * 27/12: chỗ nào trước ghi mã cơ sở (LE_GARDEN) nay ghi tên ngắn (Le Garden) qua `propertyShort`; ba câu do máy chủ viết
 * (cảnh báo tờ khai thuế, từ chối khoá sổ tháng, dòng sao kê công nợ) cũng ghi tên. Mã chỉ còn ở Hệ thống → Công ty, cơ sở.
 */
test.describe('Tên cơ sở thay cho mã cơ sở (27/12)', () => {
  const CODE = /\bLE_(BOUTIQUE|GARDEN|HARMONY|JARDIN|LODGE)\b/;
  const SHORT: Record<string, string> = { LE_BOUTIQUE: 'Le Boutique', LE_GARDEN: 'Le Garden', LE_HARMONY: 'Le Harmony', LE_JARDIN: 'Villa Jardin', LE_LODGE: 'Le Lodge' };
  const name = SHORT[P] ?? P;

  test('Kế toán: cảnh báo tờ khai thuế, dòng lọc báo cáo tài chính, ô chọn cơ sở khi trả nhà cung cấp, dự báo tiền', async ({ page }) => {
    // Kỳ chưa tới nên cơ sở nào cũng chưa chạy kiểm toán đêm hết kỳ: câu do máy chủ viết, trước là "LE_LODGE … (đang ở 2026-12-27)"
    await page.goto('/accounting?tab=vat&period=2099-12', { waitUntil: 'networkidle' });
    const blockers = page.locator('main p', { hasText: 'Chưa chốt được:' });
    await expect.soft(blockers.filter({ hasText: new RegExp(`^Chưa chốt được: ${name} chưa chạy Night Audit hết kỳ \\(đang ở ngày \\d{2}/\\d{2}/\\d{4}\\)$`) })).toHaveCount(1);
    for (const t of await blockers.allTextContents()) expect.soft(t).not.toMatch(CODE);

    await page.goto(`/accounting?tab=fs&property=${P}`, { waitUntil: 'networkidle' });
    await expect.soft(page.getByText(`Đang lọc theo cơ sở ${name}: báo cáo quản trị nội bộ`)).toBeVisible();

    // Thẻ Công nợ: ô chọn cơ sở của phần trả nhà cung cấp liệt kê tên, không liệt kê mã
    await page.goto('/accounting?tab=partners', { waitUntil: 'networkidle' });
    const options = await page.locator('main select', { has: page.locator('option', { hasText: 'Văn phòng công ty (mọi cơ sở)' }) }).first().locator('option').allTextContents();
    expect.soft(options).toContain(name);
    for (const t of options) expect.soft(t).not.toMatch(CODE);

    // Dự báo tiền: dòng pháp nhân kể tên các cơ sở, cột cơ sở của từng khoản cũng là tên
    await page.goto('/accounting/cash-forecast', { waitUntil: 'networkidle' });
    await expect.soft(page.locator('main')).not.toContainText(CODE);
  });
});

/**
 * Kiểm toán giao diện 27/12: menu thả ở thanh trên (chọn cơ sở, Tạo mới, tài khoản). Trên màn hình cảm ứng mục trong menu chỉ cao 34px
 * (quy tắc 44px bỏ sót thẻ a, div có role menuitem); điện thoại xoay ngang thì menu cao hơn màn hình, mục cuối bị che và không cuộn tới được;
 * trên máy 320px menu rộng hơn màn hình. Nay mục cao 44px, menu không vượt màn hình và cuộn được bên trong.
 */
test.describe('Menu thả trên màn hình cảm ứng (27/12)', () => {
  const MENUS = ['Chọn cơ sở làm việc', 'Tạo mới', 'Tài khoản'];
  const open = async (page: import('@playwright/test').Page, name: string) => {
    await page.getByRole('banner').getByRole('button', { name, exact: true }).click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    return menu;
  };
  const close = async (page: import('@playwright/test').Page) => {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  };

  test.describe('điện thoại 390px', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    test('mọi mục trong menu cao đủ 44px để chạm', async ({ page }) => {
      await page.goto('/dashboard', { waitUntil: 'networkidle' });
      for (const name of MENUS) {
        const menu = await open(page, name);
        // Menu mở có hiệu ứng phóng nhẹ: đo lại tới khi đứng yên
        await expect.poll(() => menu.locator('[role^="menuitem"]').evaluateAll((els) => Math.min(...els.map((e) => Math.round(e.getBoundingClientRect().height)))), { message: `${name}: mục thấp nhất` }).toBeGreaterThanOrEqual(44);
        await close(page);
      }
    });
  });

  test.describe('điện thoại xoay ngang 844×390', () => {
    test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    test('menu dài hơn màn hình: nằm trọn trong màn hình, cuộn tới được mục cuối', async ({ page }) => {
      await page.goto('/dashboard', { waitUntil: 'networkidle' });
      for (const name of ['Tạo mới', 'Tài khoản']) {
        const menu = await open(page, name);
        await expect.poll(() => menu.evaluate((m) => Math.round(m.getBoundingClientRect().bottom) <= window.innerHeight), { message: `${name}: đáy menu trong màn hình` }).toBe(true);
        const last = menu.locator('[role^="menuitem"]').last();
        await last.scrollIntoViewIfNeeded();
        await expect(last, `${name}: mục cuối`).toBeInViewport({ ratio: 0.99 });
        await close(page);
      }
    });
  });

  test.describe('điện thoại nhỏ 320px', () => {
    test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
    test('menu không rộng hơn màn hình', async ({ page }) => {
      await page.goto('/dashboard', { waitUntil: 'networkidle' });
      for (const name of MENUS) {
        const menu = await open(page, name);
        await expect.poll(() => menu.evaluate((m) => { const r = m.getBoundingClientRect(); return r.left >= -0.5 && r.right <= window.innerWidth + 0.5; }), { message: `${name}: hai mép menu trong màn hình` }).toBe(true);
        await close(page);
      }
    });
  });
});
