import { addDays, businessDate, expect, json, test } from './fixtures';

/**
 * Kiểm toán UX 26/12/2026 (UX-04): Quầy lễ tân và ô tìm kiếm gọi thẳng lệnh trả phòng, khách còn nợ thì xác nhận xong mới báo lỗi.
 * Nay cả hai mở đúng hộp "Thu tiền và trả phòng" của trang đặt phòng: thấy số nợ trước, thu và trả trong một bước.
 * Dùng Villa Jardin để việc chốt ngày của test không đụng cơ sở của các test khác.
 */
const P = 'LE_JARDIN';
const RATE = 2_000_000;
type Grid = { rooms: { id: string; hkStatus: string; nights: { state: string }[] }[] };
type Overview = { status: string; folios: { id: string; balance: string; status: string }[] };

test.describe.configure({ mode: 'serial' });

test.describe('Một hộp "Thu tiền và trả phòng" cho mọi lối vào', () => {
  test('Quầy lễ tân, khách còn nợ: thấy số nợ, thu thiếu bị chặn, chia tiền mặt và thẻ rồi trả phòng', async ({ page, api }) => {
    const bd = await businessDate(api, P);
    const g = await json<Grid>(await api.get(`properties/${P}/grid?from=${bd}&to=${addDays(bd, 1)}`), 200);
    const room = g.rooms.find((r) => r.nights.every((n) => n.state === 'FREE') && ['CLEAN', 'INSPECTED'].includes(r.hkStatus));
    test.skip(!room, 'Không còn phòng sạch trống đêm nay');
    const r = await json<{ id: string; code: string }>(await api.post('reservations', { data: { propertyId: P, guest: { fullName: 'Khách Trả Ở Quầy' }, checkIn: bd, checkOut: addDays(bd, 1), mealPlan: 'RO', rooms: [{ roomId: room!.id, ratePerNight: String(RATE) }] } }), 201);
    await json(await api.post(`reservations/${r.id}/check-in`), 201);
    // chốt ngày: tiền phòng đêm qua vào folio, hôm nay khách đến hạn trả và còn nợ
    await json(await api.post(`properties/${P}/night-audit`, { data: { markNoShows: true } }), 201);
    const owed = BigInt((await json<Overview>(await api.get(`reservations/${r.id}/overview`), 200)).folios[0].balance);
    expect(owed).toBeGreaterThan(0n);

    await page.goto(`/front-desk?property=${P}&tab=departures`);
    await page.getByRole('button', { name: `Trả phòng ${r.code}` }).click(); // lần bấm 1
    const box = page.getByTestId('checkout-dialog');
    await expect(box.getByTestId('checkout-who')).toContainText(r.code);
    await expect(box).toContainText('Còn nợ');
    await expect(box).toContainText('Đã đủ'); // điền sẵn đủ số nợ bằng tiền mặt

    // thu thiếu: nút nói rõ còn thiếu và không trả phòng
    const amount = box.getByRole('textbox', { name: 'Số tiền' }).first();
    await amount.fill('500000');
    await expect(box).toContainText('Thiếu');
    await box.getByRole('button', { name: 'Thu tiền và trả phòng' }).click({ force: true });
    expect((await json<Overview>(await api.get(`reservations/${r.id}/overview`), 200)).status).toBe('CHECKED_IN');

    // chia hai hình thức: 500.000 tiền mặt, phần còn lại thẻ (điền sẵn)
    await box.getByRole('button', { name: 'Thêm hình thức' }).click();
    await expect(box).toContainText('Đã đủ');
    await box.getByRole('button', { name: 'Thu tiền và trả phòng' }).click();
    await page.getByRole('alertdialog').or(page.getByRole('dialog').filter({ hasText: 'Trả phòng?' })).getByRole('button', { name: 'Trả phòng' }).last().click();

    await expect.poll(async () => (await json<Overview>(await api.get(`reservations/${r.id}/overview`), 200)).status).toBe('CHECKED_OUT');
    const pays = await json<{ payments: { method: string; amount: string }[] }>(await api.get(`folios/${(await json<Overview>(await api.get(`reservations/${r.id}/overview`), 200)).folios[0].id}`), 200);
    expect(pays.payments.map((p) => `${p.method}:${p.amount}`).sort()).toEqual([`CARD:${owed - 500000n}`, 'CASH:500000']);
    await expect(page.getByRole('button', { name: `Trả phòng ${r.code}` })).toHaveCount(0);
  });

  test('Ô tìm kiếm: nút Trả phòng mở cùng hộp đó, khách còn nợ không bị đẩy sang trang khác', async ({ page, api }) => {
    const bd = await businessDate(api, P);
    const g = await json<Grid>(await api.get(`properties/${P}/grid?from=${bd}&to=${addDays(bd, 1)}`), 200);
    const room = g.rooms.find((r) => r.nights.every((n) => n.state === 'FREE') && ['CLEAN', 'INSPECTED'].includes(r.hkStatus));
    test.skip(!room, 'Không còn phòng sạch trống đêm nay');
    const r = await json<{ id: string; code: string }>(await api.post('reservations', { data: { propertyId: P, guest: { fullName: 'Khách Trả Qua Tìm Kiếm' }, checkIn: bd, checkOut: addDays(bd, 1), mealPlan: 'RO', rooms: [{ roomId: room!.id, ratePerNight: String(RATE) }] } }), 201);
    await json(await api.post(`reservations/${r.id}/check-in`), 201);

    await page.goto(`/front-desk?property=${P}`);
    await page.getByRole('button', { name: /Tìm đặt phòng, khách/ }).click();
    await page.getByRole('dialog').getByRole('combobox').or(page.getByRole('dialog').getByRole('textbox')).first().fill(r.code);
    await page.getByRole('dialog').getByRole('button', { name: 'Trả phòng' }).first().click();
    const box = page.getByTestId('checkout-dialog');
    await expect(box.getByTestId('checkout-who')).toContainText(r.code);
    // khách đi trước kiểm toán đêm: hộp hỏi cách thu tiền phòng đêm chưa ghi, như ở trang đặt phòng
    await expect(box).toContainText('chưa vào folio');
    await expect(page).toHaveURL(/\/front-desk/);
    await page.keyboard.press('Escape');
    await json(await api.post(`reservations/${r.id}/check-out`, { data: { payments: [], waiveRoomNightReason: 'Dọn dữ liệu thử của kiểm thử đầu cuối' } }), 201);
  });
});
