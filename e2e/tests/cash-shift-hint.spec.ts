import { addDays, businessDate, expect, json, test } from './fixtures';

/** Tiền mặt ngoài ca, bước 1 (chủ dự án duyệt 26/12/2026): chưa mở ca thì nhắc cạnh chỗ thu tiền mặt, không chặn; mở ca rồi thì thôi nhắc. */
const P = 'LE_GARDEN';
type Grid = { rooms: { id: string; nights: { state: string }[] }[] };

test('Folio: nhắc mở ca khi chọn tiền mặt, không nhắc với chuyển khoản, hết nhắc sau khi mở ca', async ({ page, api }) => {
  const bd = await businessDate(api, P);
  const from = addDays(bd, 40);
  const g = await json<Grid>(await api.get(`properties/${P}/grid?from=${from}&to=${addDays(from, 1)}`), 200);
  const room = g.rooms.find((r) => r.nights.every((n) => n.state === 'FREE'))!;
  const r = await json<{ id: string }>(await api.post('reservations', { data: { propertyId: P, guest: { fullName: 'Khách Nhắc Mở Ca' }, checkIn: from, checkOut: addDays(from, 1), mealPlan: 'RO', rooms: [{ roomId: room.id, ratePerNight: '1500000' }] } }), 201);
  const open = await api.get(`properties/${P}/shifts/current`);
  const cur = (await open.text()) ? ((await open.json()) as { id?: string; expectedCash: string } | null) : null;
  if (cur?.id) await json(await api.post(`cashier-shifts/${cur.id}/close`, { data: { countedCash: cur.expectedCash } }), 201);

  const hint = page.getByTestId('cash-shift-hint');
  const openFolio = async () => {
    await page.goto(`/reservations/${r.id}`);
    const panel = page.locator('section[id^="folio-"]').first();
    await panel.locator('button[aria-expanded]').first().click();
    const method = panel.getByRole('combobox', { name: 'Hình thức' });
    await expect(method).toBeVisible();
    return method;
  };
  const method = await openFolio();
  await expect(hint).toBeVisible();
  await method.selectOption('BANK_TRANSFER');
  await expect(hint).toHaveCount(0);
  await method.selectOption('CASH');
  await expect(hint).toBeVisible();
  // chỉ nhắc: vẫn thu được
  await page.getByPlaceholder('Số tiền (VND)').fill('100000');
  await expect(page.getByRole('button', { name: 'Ghi thanh toán' })).toBeEnabled();

  const sh = await json<{ id: string }>(await api.post(`properties/${P}/shifts`, { data: { openingFloat: '0' } }), 201);
  await openFolio();
  await page.waitForLoadState('networkidle');
  await expect(hint).toHaveCount(0);
  await json(await api.post(`cashier-shifts/${sh.id}/close`, { data: { countedCash: '0' } }), 201);
  await json(await api.post(`reservations/${r.id}/cancel`, { data: { reason: 'Dọn dữ liệu thử', feeAmount: '0' } }), 201);
});
