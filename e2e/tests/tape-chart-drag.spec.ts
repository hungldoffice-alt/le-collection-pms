import { addDays, businessDate, expect, json, rooms, test } from './fixtures';
import { P } from '../env';

type Res = { id: string; code: string; rooms: { id: string; roomId: string }[] };

/** Lịch phòng: giữ thanh đặt phòng, kéo sang dòng phòng khác, thả và xác nhận thì đổi phòng (chuột và cảm ứng). */
test.describe('Lịch phòng: kéo thả đổi phòng', () => {
  test('chuột: kéo thanh sang phòng khác rồi xác nhận', async ({ page, api }) => {
    const bd = await businessDate(api);
    const [a, b] = await rooms(api);
    const ci = addDays(bd, 9);
    const r = await json<Res>(await api.post('reservations', { data: { propertyId: P, guest: { fullName: 'Khách Kéo Chuột' }, checkIn: ci, checkOut: addDays(ci, 2), mealPlan: 'BB', rooms: [{ roomId: a.id }] } }), 201);

    await page.goto(`/tape-chart?property=${P}&from=${addDays(bd, -1)}&days=14`);
    const bar = page.locator(`a[data-drag="res"][data-res="${r.id}"]`);
    await expect(bar).toBeVisible();
    const from = (await bar.boundingBox())!;
    const to = (await page.locator(`tr[data-room="${b.id}"] th`).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, to.y + to.height / 2, { steps: 8 });
    await expect(page.locator(`tr[data-room="${b.id}"]`)).toHaveAttribute('data-drop', 'ok');
    await page.mouse.up();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(`Phòng ${a.number} → ${b.number}`);
    await dialog.getByRole('button', { name: 'Đổi phòng' }).click();
    await expect(page.locator(`tr[data-room="${b.id}"] a[data-res="${r.id}"]`)).toBeVisible();
    const ov = await json<{ rooms: { roomId: string }[] }>(await api.get(`reservations/${r.id}/overview`), 200);
    expect(ov.rooms[0].roomId).toBe(b.id);
    expect(page.url()).toContain('/tape-chart'); // thả xong không mở trang đặt phòng
  });

  test('cảm ứng: giữ nửa giây rồi kéo', async ({ browser, api }) => {
    const bd = await businessDate(api);
    const [a, b] = await rooms(api);
    const ci = addDays(bd, 11);
    const r = await json<Res>(await api.post('reservations', { data: { propertyId: P, guest: { fullName: 'Khách Kéo Chạm' }, checkIn: ci, checkOut: addDays(ci, 1), mealPlan: 'BB', rooms: [{ roomId: b.id }] } }), 201);

    const ctx = await browser.newContext({ storageState: '.auth/admin.json', hasTouch: true, isMobile: true, viewport: { width: 820, height: 1180 }, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' });
    const page = await ctx.newPage();
    await page.goto(`/tape-chart?property=${P}&from=${addDays(bd, -1)}&days=14`);
    const bar = page.locator(`a[data-drag="res"][data-res="${r.id}"]`);
    await bar.scrollIntoViewIfNeeded();
    const from = (await bar.boundingBox())!;
    const to = (await page.locator(`tr[data-room="${a.id}"] th`).boundingBox())!;
    const cdp = await ctx.newCDPSession(page);
    const pt = (x: number, y: number) => [{ x, y, id: 1 }];
    const x = from.x + from.width / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x, from.y + from.height / 2) });
    await page.waitForTimeout(700);
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x, from.y + from.height / 2 + ((to.y + to.height / 2 - from.y - from.height / 2) * i) / 6) });
    await expect(page.locator(`tr[data-room="${a.id}"]`)).toHaveAttribute('data-drop', 'ok');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(`Phòng ${b.number} → ${a.number}`);
    await dialog.getByRole('button', { name: 'Đổi phòng' }).click();
    await expect(page.locator(`tr[data-room="${a.id}"] a[data-res="${r.id}"]`)).toBeVisible();
    expect(page.url()).toContain('/tape-chart');
    await ctx.close();
  });
});
