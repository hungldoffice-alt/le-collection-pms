import { addDays, businessDate, dmy, expect, json, rooms, test } from './fixtures';
import { P } from '../env';

/**
 * Phase 88: 5 luồng doanh thu chính, chạy trên trình duyệt thật với API + web đã build.
 * Chạy nối tiếp trên cùng một đặt phòng: đặt → nhận phòng → ghi dịch vụ + thu tiền → trả phòng → chốt ngày (Night Audit).
 * Mỗi bước làm trên giao diện như lễ tân, rồi kiểm lại ở tầng dữ liệu qua API.
 */
test.describe.serial('Luồng doanh thu chính', () => {
  let bd = '';
  let resId = '';
  let folioId = '';
  let roomId = '';
  let roomNo = '';

  test.beforeAll(async ({ api }) => {
    bd = await businessDate(api);
    const hs = await json<{ rooms: { id: string; frontStatus: string; hkStatus: string }[] }>(await api.get(`properties/${P}/hotel-status`), 200);
    const vacant = new Set(hs.rooms.filter((r) => r.frontStatus === 'VACANT' && r.hkStatus === 'CLEAN').map((r) => r.id));
    const free = (await rooms(api)).filter((r) => vacant.has(r.id));
    expect(free.length, 'cơ sở E2E cần ít nhất 2 phòng sạch').toBeGreaterThanOrEqual(2);
    roomId = free[0].id;
    roomNo = free[0].number;
  });

  test('1. Tạo đặt phòng trên giao diện; hai lệnh đặt cùng phòng cùng lúc chỉ một lệnh thành công', async ({ page, api }) => {
    await page.goto(`/reservations/new?property=${P}`);
    await expect(page.getByLabel('Ngày đến')).toHaveValue(dmy(bd));
    await page.getByLabel('Ngày đi').fill(dmy(addDays(bd, 1)));
    await page.getByLabel('Ngày đi').blur();
    await page.getByRole('radio', { name: 'Không ăn sáng' }).click();
    await page.getByRole('button', { name: 'Tìm phòng trống' }).click();
    await page.getByRole('button', { name: roomNo, exact: true }).click();
    await expect(page.getByRole('button', { name: roomNo, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('Họ tên khách đặt').fill('Khách E2E Doanh Thu');
    // nguồn trực tiếp mặc định Chờ xác nhận: tạo, rồi xác nhận trên trang đặt phòng
    await expect(page.getByRole('radio', { name: 'Chờ xác nhận' })).toBeChecked();
    await page.getByRole('button', { name: 'Tạo đặt phòng chờ xác nhận' }).click();
    await page.waitForURL(/\/reservations\/[0-9a-f-]{36}(\?|$)/);
    resId = new URL(page.url()).pathname.split('/').pop()!;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Khách E2E Doanh Thu');
    expect((await json(await api.get(`reservations/${resId}`), 200)).status).toBe('TENTATIVE');
    await page.getByRole('button', { name: 'Xác nhận đặt phòng' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận đặt phòng' }).click();
    await expect.poll(async () => (await json(await api.get(`reservations/${resId}`), 200)).status).toBe('CONFIRMED');

    const res = await json(await api.get(`reservations/${resId}`), 200);
    expect(res).toMatchObject({ status: 'CONFIRMED', mealPlan: 'RO' });
    expect(res.rooms[0].roomId ?? res.rooms[0].room?.id).toBe(roomId);
    folioId = res.folios[0].id;

    // phòng đã có khách: đặt trùng bị từ chối
    const body = (rid: string, name: string) => ({ propertyId: P, guest: { fullName: name }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: rid }], mealPlan: 'RO' });
    expect((await api.post('reservations', { data: body(roomId, 'Khách trùng phòng') })).status()).toBe(409);
    // hai lễ tân bấm đặt cùng một phòng trống cùng lúc: đúng một lệnh thành công
    const other = (await rooms(api)).find((r) => r.id !== roomId)!;
    const [a, b] = await Promise.all([api.post('reservations', { data: body(other.id, 'Khách song song A') }), api.post('reservations', { data: body(other.id, 'Khách song song B') })]);
    expect([a.status(), b.status()].sort()).toEqual([201, 409]);
    // dọn: huỷ đặt phòng thử để không vướng khi chốt ngày
    const won = await json(a.status() === 201 ? a : b);
    await json(await api.post(`reservations/${won.id}/cancel`, { data: { reason: 'Đặt phòng thử của kiểm thử đầu cuối' } }), 201);
  });

  test('2. Ghi giấy tờ khách rồi nhận phòng: phòng chuyển từ trống sạch sang có khách', async ({ page, api }) => {
    const before = await json(await api.get(`properties/${P}/hotel-status`), 200);
    // trống, sạch, có khách sắp đến (ARRIVAL = phòng trống chờ khách của ngày hôm nay)
    const b = before.rooms.find((r: { id: string }) => r.id === roomId);
    expect(b.hkStatus).toBe('CLEAN');
    expect(['VACANT', 'ARRIVAL']).toContain(b.frontStatus);

    await page.goto(`/reservations/${resId}`);
    await page.getByRole('link', { name: 'Hồ sơ khách' }).first().click();
    await page.getByRole('button', { name: 'Sửa hồ sơ' }).click();
    const g = page.getByRole('dialog', { name: 'Sửa hồ sơ khách' });
    await g.getByRole('textbox', { name: 'Quốc tịch' }).fill('VN');
    await g.getByRole('combobox', { name: 'Giấy tờ', exact: true }).selectOption('CCCD');
    await g.getByRole('textbox', { name: 'Số giấy tờ' }).fill('079188001234');
    await g.getByRole('button', { name: 'Lưu hồ sơ' }).click();
    await expect(g).toBeHidden();

    await page.goto(`/reservations/${resId}`);
    await page.getByRole('button', { name: 'Nhận phòng' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Nhận phòng' }).click();
    await expect.poll(async () => (await json(await api.get(`reservations/${resId}`), 200)).status).toBe('CHECKED_IN');
    await expect(page.getByRole('button', { name: 'Trả phòng' })).toBeVisible();
    const res = await json(await api.get(`reservations/${resId}`), 200);
    expect(res.guest.idType).toBe('CCCD');
    const after = await json(await api.get(`properties/${P}/hotel-status`), 200);
    expect(after.rooms.find((r: { id: string }) => r.id === roomId)).toMatchObject({ frontStatus: 'OCCUPIED', reservationId: resId });
  });

  test('3. Ghi dịch vụ vào folio, thu tiền: số dư về 0', async ({ page, api }) => {
    await page.goto(`/reservations/${resId}`);
    await page.getByRole('button', { name: 'Folio Khách' }).click();
    await page.getByLabel('Mô tả').fill('Minibar E2E');
    await page.getByPlaceholder('Số tiền đã gồm phí và VAT').fill('250000');
    await page.getByRole('button', { name: 'Ghi vào folio' }).click();
    await expect(page.getByRole('cell', { name: 'Minibar E2E', exact: true })).toBeVisible();
    let f = await json(await api.get(`folios/${folioId}`), 200);
    expect(f.totals.balance).toBe('250000');

    await page.getByPlaceholder('Số tiền (VND)').fill('250000');
    await page.getByRole('button', { name: 'Ghi thanh toán' }).click();
    // câu báo nói rõ: số tiền, phương thức, folio, phòng, khách, còn nợ hay hết
    await expect(page.getByText(`Đã thu 250.000 đ tiền mặt vào folio Khách, phòng ${roomNo}`)).toBeVisible();
    await expect(page.getByText(/^Khách Khách E2E Doanh Thu, đặt phòng \S+\. Đã thu đủ, folio hết nợ\.$/)).toBeVisible();
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/thu-tien.png` });
    await expect.poll(async () => (await json(await api.get(`folios/${folioId}`), 200)).totals.balance).toBe('0');
    f = await json(await api.get(`folios/${folioId}`), 200);
    expect(BigInt(f.totals.charges ?? f.totals.gross ?? '250000')).toBeGreaterThanOrEqual(250000n);
  });

  test('4. Trả phòng; folio đã đóng không ghi thêm được', async ({ page, api }) => {
    await page.goto(`/reservations/${resId}`);
    await page.getByRole('button', { name: 'Trả phòng' }).click();
    const d = page.getByRole('dialog', { name: 'Trả phòng' });
    await expect(d.getByText('Đã đủ')).toBeVisible();
    // kiểm toán đêm chưa chạy: chưa chọn cách thu tiền phòng thì không trả phòng được
    // khách không còn nợ nên nút ghi "Trả phòng", không ghi "Thu tiền"
    const submit = d.getByRole('button', { name: 'Trả phòng', exact: true });
    await expect(submit).toBeDisabled();
    await d.getByRole('radio', { name: /^Miễn/ }).check();
    await d.getByLabel(/^Lý do/).fill('Kiểm thử đầu cuối, khách đi sớm');
    await submit.click();
    // trả sớm hơn ngày đi: có thể hỏi xác nhận thêm
    const extra = page.getByRole('dialog').filter({ hasNotText: 'Thu đủ số còn nợ' });
    if (await extra.getByRole('button', { name: /Trả phòng|Xác nhận/ }).count()) {
      const box = extra.getByRole('textbox');
      if (await box.count()) await box.first().fill('Khách trả phòng sớm, kiểm thử đầu cuối');
      await extra.getByRole('button', { name: /Trả phòng|Xác nhận/ }).last().click();
    }
    await expect.poll(async () => (await json(await api.get(`reservations/${resId}`), 200)).status).toBe('CHECKED_OUT');
    const res = await json(await api.get(`reservations/${resId}`), 200);
    expect(res.folios.every((x: { status: string }) => x.status === 'CLOSED')).toBe(true);

    const late = await api.post(`folios/${folioId}/charges`, { data: { department: 'MINIBAR', gross: '50000', description: 'Ghi sau khi trả phòng' } });
    expect([400, 403, 409]).toContain(late.status());
    expect((await json(await api.get(`folios/${folioId}`), 200)).totals.balance).toBe('0');
  });

  test('5. Chốt ngày (Night Audit): ngày kinh doanh sang ngày mới', async ({ page, api }) => {
    await page.goto(`/night-audit?property=${P}`);
    const warn = page.getByRole('checkbox', { name: /cảnh báo và vẫn muốn chốt ngày/ });
    if (await warn.count()) await warn.check();
    await page.getByRole('button', { name: 'Chốt ngày', exact: true }).click();
    const c = page.getByRole('dialog', { name: 'Chạy kiểm toán đêm?' });
    await expect(c).toBeVisible();
    await c.getByRole('textbox', { name: /Lý do/ }).fill('Chốt ngày trong kiểm thử đầu cuối');
    await c.getByRole('textbox', { name: /để xác nhận/ }).fill(bd);
    await c.getByRole('button', { name: 'Chạy kiểm toán đêm' }).click();
    await expect(page.getByRole('dialog').getByText('Đã chốt ngày')).toBeVisible({ timeout: 60_000 });
    expect(await businessDate(api)).toBe(addDays(bd, 1));
  });
});
