import { expect, json, rooms, test, type Api } from './fixtures';

type Res = Awaited<ReturnType<Api['post']>>;
/** Ghi dữ liệu thử: chấp nhận mọi mã 2xx, lỗi thì in nội dung trả về */
const ok = async <T = any>(r: Res): Promise<T> => {
  if (!r.ok()) throw new Error(`${r.url()} → ${r.status()}: ${await r.text()}`);
  return r.json() as Promise<T>;
};

/**
 * Rà trang in 14/12: bản in giao khách vừa một trang A4 (trước đây mọi bản in đều sinh thêm trang 2, có khi trắng).
 * Dựng một đặt phòng tên khách dài, yêu cầu đặc biệt dài, cọc, 12 khoản dịch vụ ở cơ sở khác cơ sở E2E chính (không đụng
 * luồng doanh thu), in ra PDF bằng Chromium và đếm số trang. Folio bản chốt in lần hai phải có dấu "Bản in lại".
 */
const G = 'LE_GARDEN';
const pages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;

async function stay(api: Api, roomId: string, bd: string, guest: Record<string, string>) {
  const out = new Date(Date.parse(`${bd}T00:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10);
  const r = await ok<{ id: string }>(await api.post('reservations', {
    data: {
      propertyId: G, guest, checkIn: bd, checkOut: out, channel: 'DIRECT', adults: 2, children: 1, mealPlan: 'BB', eta: '14:30',
      specialRequest: 'Phòng tầng cao, yên tĩnh, giường đôi lớn; chuẩn bị nôi em bé; đón sân bay chuyến VN1233 lúc 13:45; khách dị ứng hải sản có vỏ, báo nhà hàng.',
      rooms: [{ roomId, ratePerNight: '2850000' }],
    },
  }));
  const ov = await json<{ folios: { id: string }[] }>(await api.get(`reservations/${r.id}/overview`), 200);
  const folioId = ov.folios[0].id;
  await ok(await api.post(`folios/${folioId}/payments`, { data: { method: 'CASH', amount: '3000000', isDeposit: true } }));
  await ok(await api.post(`reservations/${r.id}/check-in`, { data: {} }));
  const items: [string, string, string][] = [
    ['MINIBAR', '185000', 'Minibar: nước suối, bia'], ['FB_FOOD', '650000', 'Nhà hàng: bữa tối'], ['LAUNDRY', '220000', 'Giặt ủi 4 món'],
    ['SPA', '1200000', 'Spa: massage đá nóng 90 phút'], ['TRANSFER', '450000', 'Xe đón sân bay'], ['FB_BEVERAGE', '180000', 'Quầy bar: cocktail'],
    ['FB_FOOD', '320000', 'Phục vụ tại phòng'], ['MINIBAR', '95000', 'Minibar: snack'], ['TOUR', '1500000', 'Tour 4 đảo'],
    ['FB_ALCOHOL', '890000', 'Rượu vang đỏ'], ['LAUNDRY', '110000', 'Giặt ủi 2 món'], ['FB_FOOD', '540000', 'Bữa trưa'],
  ];
  for (const [department, gross, description] of items) await ok(await api.post(`folios/${folioId}/charges`, { data: { department, gross, description } }));
  return { id: r.id, folioId };
}

test.describe.serial('Bản in giao khách vừa một trang A4', () => {
  test('phiếu đăng ký, xác nhận đặt phòng, folio tạm tính, phiếu cọc, phiếu ăn sáng, folio: mỗi bản 1 trang; in lại folio đã chốt có dấu', async ({ page, api }) => {
    const props = await json<{ id: string; businessDate: string }[]>(await api.get('properties'), 200);
    const bd = props.find((p) => p.id === G)!.businessDate.slice(0, 10);
    const hs = await json<{ rooms: { id: string; frontStatus: string; hkStatus: string }[] }>(await api.get(`properties/${G}/hotel-status`), 200);
    const vacant = new Set(hs.rooms.filter((r) => r.frontStatus === 'VACANT' && r.hkStatus === 'CLEAN').map((r) => r.id));
    const free = (await rooms(api, G)).filter((r) => vacant.has(r.id));
    expect(free.length, 'cần 2 phòng sạch ở cơ sở in thử').toBeGreaterThanOrEqual(2);
    const vn = await stay(api, free[0].id, bd, { fullName: 'Nguyễn Thị Phương Thảo Hoàng Bảo Ngọc', nationality: 'VN', phone: '0912 345 678', email: 'phuongthao.hoangbaongoc@example.com' });
    const us = await stay(api, free[1].id, bd, { fullName: 'Jonathan Alexander Montgomery-Whitfield', nationality: 'US', phone: '+1 415 555 0199', email: 'jonathan.whitfield@example.com' });

    const check = async (url: string) => {
      await page.goto(url, { waitUntil: 'networkidle' });
      await expect(page.getByRole('button', { name: 'In', exact: true })).toBeVisible();
      const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
      expect(pages(pdf), `${url} phải vừa 1 trang A4`).toBe(1);
    };
    for (const r of [vn, us]) {
      for (const lang of ['vi', 'en', 'both']) await check(`/reservations/${r.id}/registration-card?lang=${lang}`);
      for (const lang of ['vi', 'en', 'both']) await check(`/reservations/${r.id}/confirmation?lang=${lang}`);
      for (const lang of ['vi', 'both']) {
        await check(`/reservations/${r.id}/proforma?lang=${lang}`);
        await check(`/reservations/${r.id}/deposit-receipt?lang=${lang}`);
        await check(`/reservations/${r.id}/folio?lang=${lang}`);
      }
      await check(`/reservations/${r.id}/breakfast`);
      await check(`/reservations/${r.id}/stay-pass`);
    }

    // Ẩn giá trên phiếu đăng ký; phiếu theo đoàn (chọn hai đặt phòng) vừa 1 trang, mặc định không có giá
    await page.goto(`/reservations/${vn.id}/registration-card?lang=vi`, { waitUntil: 'networkidle' });
    await expect(page.getByText('2.850.000')).toBeVisible();
    await page.goto(`/reservations/${vn.id}/registration-card?lang=vi&price=0`, { waitUntil: 'networkidle' });
    await expect(page.getByText('Mã đặt phòng')).toBeVisible();
    await expect(page.getByText('2.850.000')).toHaveCount(0);
    await expect(page.getByText('Giá mỗi đêm')).toHaveCount(0);
    const group = `/reservations/group-registration?property=${G}&ids=${vn.id},${us.id}`;
    for (const lang of ['vi', 'en', 'both']) await check(`${group}&lang=${lang}`);
    await expect(page.getByText('Jonathan Alexander Montgomery-Whitfield')).toBeVisible();
    await expect(page.getByText('2.850.000')).toHaveCount(0);
    await check(`${group}&lang=both&price=1`);
    await expect(page.getByText('2.850.000')).toHaveCount(2);

    // Xác nhận đặt phòng: hạng phòng, tổng tiền phòng, cọc, chính sách huỷ theo mã giá (không mã giá: 1 ngày / 1 đêm / 1 đêm)
    await page.goto(`/reservations/${us.id}/confirmation?lang=en`, { waitUntil: 'networkidle' });
    await expect(page.getByText('BOOKING CONFIRMATION', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('Total room charges')).toBeVisible();
    await expect(page.getByText(/Later cancellation is charged the first 1 night/)).toBeVisible();

    // Cửa sổ xem trước (14/12): bản in nạp trong khung ?embed=1 không có thanh trên, menu; in ra vẫn 1 trang
    for (const u of [`/reservations/${vn.id}/registration-card?lang=both`, `/reservations/${vn.id}/folio?lang=both`, `/reservations/${us.id}/proforma?lang=both`]) {
      await page.goto(`${u}&embed=1`, { waitUntil: 'networkidle' });
      await expect(page.locator('.lc-print-doc').first()).toBeVisible();
      await expect(page.locator('header.sticky')).toHaveCount(0);
      expect(pages(await page.pdf({ preferCSSPageSize: true, printBackground: true })), `${u} (cửa sổ xem trước) phải vừa 1 trang A4`).toBe(1);
    }
    // "In chứng từ" mở cửa sổ ngay trên trang đặt phòng, không mở tab mới, Esc đóng và vẫn ở trang cũ
    await page.goto(`/reservations/${vn.id}`, { waitUntil: 'networkidle' });
    let tabs = 0;
    page.context().on('page', () => tabs++);
    await page.getByRole('button', { name: /In chứng từ/ }).click();
    await page.getByRole('menuitem', { name: 'Phiếu đăng ký lưu trú' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByRole('heading', { name: 'Phiếu đăng ký lưu trú' })).toBeVisible();
    await expect(page.frameLocator('[role=dialog] iframe').locator('.lc-print-doc').first()).toBeVisible();
    await dlg.getByRole('button', { name: 'English' }).click();
    await expect(page.frameLocator('[role=dialog] iframe').getByText('REGISTRATION CARD', { exact: false }).first()).toBeVisible();
    const card = page.frameLocator('[role=dialog] iframe');
    await expect(card.getByText('2.850.000')).toBeVisible();
    await dlg.getByRole('button', { name: 'Ẩn giá' }).click();
    await expect(card.getByText('REGISTRATION CARD', { exact: false }).first()).toBeVisible();
    await expect(card.getByText('2.850.000')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    expect(tabs, 'không mở tab mới').toBe(0);
    await expect(page).toHaveURL(new RegExp(`/reservations/${vn.id}$`));

    // Trả phòng: folio đóng là bản chốt; lần in đầu không có dấu, lần sau có "Bản in lại"
    const f = await json<{ totals: { balance: string } }>(await api.get(`folios/${vn.folioId}`), 200);
    await ok(await api.post(`folios/${vn.folioId}/payments`, { data: { method: 'CARD', amount: f.totals.balance, cardScheme: 'VISA', reference: 'POS 004512' } }));
    await ok(await api.post(`reservations/${vn.id}/check-out`, { data: { payments: [], waiveRoomNightReason: 'Kiểm thử bản in, khách đi sớm' } }));
    await check(`/reservations/${vn.id}/folio?f=${vn.folioId}&lang=vi`);
    // nhật ký in ghi khi trình duyệt bắt đầu in (beforeprint), chờ ghi xong rồi mới mở lại
    const prints = async () => (await json<{ final: boolean; finalPrints: number }>(await api.get(`folios/${vn.folioId}/prints`), 200));
    await expect.poll(async () => (await prints()).finalPrints).toBe(1);
    await page.goto(`/reservations/${vn.id}/folio?f=${vn.folioId}&lang=vi`, { waitUntil: 'networkidle' });
    await expect(page.getByText(/Bản in lại · lần in thứ 2/i)).toBeVisible();
    expect(await prints()).toMatchObject({ final: true, finalPrints: 1 });
  });
});
