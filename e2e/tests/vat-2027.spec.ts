import { P } from '../env';
import { addDays, businessDate, dmy, expect, json, test } from './fixtures';

/** Hết giảm thuế GTGT ngày 31/12/2026: các ô nhập chọn sẵn thuế suất theo ngày hoá đơn, người nhập vẫn đổi được. */
test.describe('Thuế GTGT chọn sẵn theo ngày: 8% đến 31/12/2026, 10% từ 01/01/2027', () => {
  test('Mua vào và nhận hàng: hoá đơn năm 2027 là 10%, hoá đơn năm 2026 là 8%, không đè mức đã chọn tay', async ({ page, api }) => {
    const stamp = Date.now().toString(36).toUpperCase().slice(-6);
    const s = await json<{ id: string }>(await api.post('accounting/suppliers', { data: { code: `E2E-VAT-${stamp}`, name: `NCC đổi thuế ${stamp}` } }), 201);
    const wh = (await json<{ id: string; propertyId: string }[]>(await api.get('warehouses'), 200)).find((w) => w.propertyId === P)!;
    const item = await json<{ id: string }>(await api.post('stock-items', { data: { code: `VAT-${stamp}`, name: `Gạo ${stamp}`, unit: 'kg', group: 'FOOD', inventoryAccount: '152' } }), 201);
    const po = await json<{ orderNo: string }>(await api.post('purchase-orders', { data: { supplierId: s.id, warehouseId: wh.id, vatRateBp: 800, lines: [{ itemId: item.id, qty: '10', unitPrice: '200000' }] } }), 201);

    await page.clock.setFixedTime(new Date('2027-01-02T03:00:00Z'));
    await page.goto('/accounting?tab=purchases', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Nhập hoá đơn' }).click();
    const sheet = page.getByRole('dialog');
    const rate = sheet.getByLabel('Thuế suất');
    const date = sheet.getByLabel('Ngày HĐ');
    await expect(rate).toHaveValue('1000');
    await date.fill('30/12/2026');
    await date.blur();
    await expect(rate).toHaveValue('800');
    await rate.selectOption('500');
    await date.fill('02/01/2027');
    await date.blur();
    await expect(rate).toHaveValue('500');

    await page.goto(`/inventory?tab=orders&property=${P}`, { waitUntil: 'networkidle' });
    await page.locator('main div.rounded-lg').filter({ hasText: po.orderNo }).getByRole('button', { name: 'Nhận hàng' }).click();
    const box = page.getByRole('dialog');
    await box.getByLabel('Số HĐ').fill('2701');
    await box.getByLabel('Ngày HĐ').fill('02/01/2027');
    await box.getByLabel('Ngày HĐ').blur();
    await expect(box.getByLabel('Thuế suất HĐ')).toHaveValue('1000');
    await expect(box).toContainText('+ thuế 10%');
    await box.getByLabel('Ngày HĐ').fill('31/12/2026');
    await box.getByLabel('Ngày HĐ').blur();
    await expect(box.getByLabel('Thuế suất HĐ')).toHaveValue('800');
  });

  test('Folio điều chỉnh sau trả phòng: chọn được ngày khách dùng dịch vụ', async ({ page, api }) => {
    const bd = await businessDate(api, P);
    const g = await json<{ rooms: { id: string; hkStatus: string; nights: { state: string }[] }[] }>(await api.get(`properties/${P}/grid?from=${bd}&to=${addDays(bd, 1)}`), 200);
    const room = g.rooms.find((r) => r.nights.every((n) => n.state === 'FREE') && ['CLEAN', 'INSPECTED'].includes(r.hkStatus));
    test.skip(!room, 'Không còn phòng sạch trống đêm nay');
    const r = await json<{ id: string }>(await api.post('reservations', { data: { propertyId: P, walkIn: true, guest: { fullName: 'Khách Điều Chỉnh Thuế' }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: room!.id }] } }), 201);
    await json(await api.post(`reservations/${r.id}/check-out`, { data: { payments: [], waiveRoomNightReason: 'Kiểm thử, khách đi sớm' } }), 201);
    const adj = await json<{ id: string }>(await api.post(`reservations/${r.id}/adjustment-folios`, { data: { reason: 'Kiểm thử ngày dịch vụ' } }), 201);

    await page.goto(`/reservations/${r.id}`, { waitUntil: 'networkidle' });
    const day = page.getByLabel(/Ngày khách dùng dịch vụ/);
    if (!(await day.isVisible())) await page.getByRole('button', { name: /Điều chỉnh sau trả phòng/ }).first().click();
    await page.getByLabel('Số tiền điều chỉnh').fill('113400');
    await page.getByLabel('Mô tả điều chỉnh').fill('Đồ uống bỏ sót');
    await day.fill(dmy(addDays(bd, -1))); // trước ngày đến: máy chủ từ chối, nói rõ lý do
    await day.blur();
    await page.getByRole('button', { name: 'Ghi điều chỉnh' }).click();
    await expect(page.getByText('Ngày dịch vụ phải nằm trong kỳ khách ở').first()).toBeVisible();
    await day.fill(dmy(bd));
    await day.blur();
    await page.getByRole('button', { name: 'Ghi điều chỉnh' }).click();
    await expect.poll(async () => (await json<{ totals: { balance: string } }>(await api.get(`folios/${adj.id}`), 200)).totals.balance).toBe('113400');
  });
});
