import { addDays, businessDate, expect, json, rooms, test } from './fixtures';

/** Kính lúp trên Lịch phòng (23/12): tìm khách không dấu, tìm số phòng, không thấy thì có đường sang danh sách Đặt phòng. */
const G = 'LE_GARDEN';

test('Lịch phòng: kính lúp tìm khách, số phòng ngay trên lịch', async ({ page, api }) => {
  const from = addDays(await businessDate(api, G), 40);
  const list = (await rooms(api, G)).slice(0, 2);
  const book = async (roomId: string, fullName: string) => {
    const r = await api.post('reservations', { data: { propertyId: G, guest: { fullName }, checkIn: addDays(from, 1), checkOut: addDays(from, 3), channel: 'DIRECT', adults: 2, mealPlan: 'BB', rooms: [{ roomId, ratePerNight: '1500000' }] } });
    return (await json<{ id: string }>(r, 201)).id;
  };
  const a = await book(list[0].id, 'Đỗ Quang Lịch');
  const b = await book(list[1].id, 'PETROVA ANNA');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/tape-chart?property=${G}&from=${from}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Tìm trên lịch phòng' }).click();
  const find = page.getByRole('search').filter({ has: page.getByRole('textbox', { name: /số phòng/ }) });
  const box = find.getByRole('textbox');
  await box.fill('do quang lich');
  await expect(find.getByRole('status')).toHaveText('1/1');
  await expect(page.locator(`table a[href="/reservations/${a}"]`)).toHaveAttribute('data-found', 'current');
  await expect(page.locator(`table a[href="/reservations/${a}"]`)).toBeInViewport();
  await expect(page.locator(`table a[href="/reservations/${b}"]`)).not.toHaveAttribute('data-found');

  await box.fill(list[1].number);
  await expect(page.locator(`tr[data-room="${list[1].id}"] th`)).toHaveAttribute('data-found', 'current');

  await box.fill('khong co khach nay');
  await expect(find.getByRole('status')).toHaveText('Không thấy');
  await expect(find.getByRole('link', { name: /Tìm mọi đặt phòng/ })).toHaveAttribute('href', /q=khong/);

  await box.press('Escape');
  await expect(find).toHaveCount(0);
  await expect(page.locator('[data-found]')).toHaveCount(0);
  for (const id of [a, b]) await json(await api.post(`reservations/${id}/cancel`, { data: { reason: 'dọn dữ liệu thử', feeAmount: '0' } }), 201);
});
