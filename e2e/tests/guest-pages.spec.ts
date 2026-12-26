import type { Page } from '@playwright/test';
import { addDays, businessDate, expect, json, test, type Api } from './fixtures';

/**
 * Rà các trang khách mở bằng đường dẫn riêng, 26/12/2026 ([143]). Khách mở các trang này trên điện thoại, không đăng nhập.
 * Trước đó trên điện thoại 360px: nút nổi "Nhắn tin cho khách sạn" che nút Chọn của hạng phòng cuối danh sách, tên bước đặt phòng
 * bị cắt ("Chọn p…"), nút Gửi của khung nhắn tin mờ mà không nói vì sao, trang mời nâng hạng tràn ngang (rộng 478px), câu nhắc tích ô
 * đồng ý hiện tiếng Việt khi khách đã chọn English, ngày đặt spa bị cắt ("28/12/202"); ở 320px mã QR thanh toán bị thẻ cắt mất mép.
 *
 * Dữ liệu thử đặt ở Villa Jardin, ngày đến cách ngày kinh doanh 30 ngày, để không đụng phòng của các test khác. Riêng lời mời nâng
 * hạng cần phòng thường (biệt thự nguyên căn không nằm trong diện mời), nên đặt một phòng ở Le Garden, cũng cách 30 ngày.
 * Cuối tệp: huỷ mã thanh toán, tắt tài khoản nhận tiền thử, huỷ các đặt phòng thử.
 */
const J = 'LE_JARDIN';
const G = 'LE_GARDEN';
const NO_LOGIN = { storageState: { cookies: [], origins: [] } };
const pageWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);
/** Chữ trong phần tử có bị cắt (dấu ba chấm, tràn khỏi ô) không */
const isCut = (e: Element) => e.scrollWidth > e.clientWidth;

type Seed = { resId: string; folioId: string };
const seeds = new Map<string, Promise<Seed>>();
let accountId: string | undefined;
let payRef: string | undefined;

/** Một đặt phòng đã xác nhận ở hạng rẻ nhất của cơ sở (để còn hạng cao hơn mà mời nâng hạng); mỗi cơ sở tạo một lần cho cả tệp */
function seed(api: Api, pid: string) {
  if (!seeds.has(pid)) {
    seeds.set(pid, (async () => {
      const bd = await businessDate(api, pid);
      const [from, to] = [addDays(bd, 30), addDays(bd, 32)];
      const cfg = await json<{ roomTypes: { baseRate: string; isSellable: boolean; isActive: boolean; rooms: { id: string; isActive: boolean }[] }[] }>(await api.get(`properties/${pid}/config/rooms`), 200);
      const cheapest = cfg.roomTypes.filter((t) => t.isSellable && t.isActive && t.rooms.length).sort((a, b) => Number(a.baseRate) - Number(b.baseRate))[0];
      for (const room of cheapest.rooms.filter((r) => r.isActive)) {
        const r = await api.post('reservations', { data: { propertyId: pid, guest: { fullName: 'Khách Thử Trang Khách', nationality: 'VN' }, checkIn: from, checkOut: to, adults: 2, mealPlan: 'RO', rooms: [{ roomId: room.id, ratePerNight: cheapest.baseRate }] } });
        if (r.status() !== 201) continue; // phòng này đã có khách trong kỳ đó: thử phòng kế
        const res = (await r.json()) as { id: string };
        const ov = await json<{ folios: { id: string }[] }>(await api.get(`reservations/${res.id}/overview`), 200);
        return { resId: res.id, folioId: ov.folios[0].id };
      }
      throw new Error(`Không còn phòng trống ở ${pid} cho ${from} – ${to}`);
    })());
  }
  return seeds.get(pid)!;
}

test.afterAll(async ({ api }) => {
  if (payRef) await api.post(`payment-requests/${payRef}/cancel`);
  // tài khoản nhận tiền thử phải tắt lại: còn bật thì các màn hình của Villa Jardin ở test sau sẽ mời thu bằng mã QR
  if (accountId) await json(await api.patch(`payment-accounts/${accountId}`, { data: { isActive: false } }), 200);
  for (const p of seeds.values()) {
    const s = await p.catch(() => undefined);
    if (s) await api.post(`reservations/${s.resId}/cancel`, { data: { reason: 'Dọn dữ liệu thử của kiểm thử đầu cuối' } });
  }
});

test.describe('Trang khách trên điện thoại 360px', () => {
  test.use({ ...NO_LOGIN, viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test('Đặt phòng: tên bước hiện đủ, hạng phòng cuối danh sách chọn được, khung nhắn tin theo cơ sở đang xem và nói rõ còn thiếu gì', async ({ page, api }) => {
    const props = await json<{ id: string }[]>(await api.get('booking/properties'), 200);
    expect(props.length, 'cần ít nhất hai cơ sở lưu trú để kiểm khung nhắn tin đi theo cơ sở đang xem').toBeGreaterThan(1);
    const prop = props[1].id; // không phải cơ sở đứng đầu danh sách
    const bd = await businessDate(api, prop);
    await page.goto(`/book?property=${prop}&checkIn=${addDays(bd, 40)}&checkOut=${addDays(bd, 42)}`, { waitUntil: 'networkidle' });
    const pick = page.getByRole('button', { name: 'Chọn', exact: true });
    await expect(async () => {
      await page.getByRole('button', { name: 'Tìm phòng trống' }).click();
      await expect(pick.first()).toBeVisible({ timeout: 5_000 });
    }).toPass();

    const stepName = page.locator('ol[aria-label="Các bước đặt phòng"] li[aria-current="step"] span').nth(1);
    await expect(stepName).toHaveText('Chọn phòng');
    expect(await stepName.evaluate(isCut), 'tên bước "Chọn phòng" bị cắt').toBe(false);

    // Khách cuộn hết trang rồi chạm nút Chọn của hạng phòng cuối: nút không được nằm dưới nút nổi "Nhắn tin cho khách sạn"
    const last = pick.last();
    const onTop = () => last.evaluate((b) => {
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && (hit === b || b.contains(hit));
    });
    await expect.poll(async () => { await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); return onTop(); }, { message: 'nút Chọn của hạng phòng cuối bị nút "Nhắn tin cho khách sạn" che', timeout: 5_000 }).toBe(true);
    const box = (await last.boundingBox())!;
    const held = page.waitForResponse((r) => r.url().endsWith('/booking/holds') && r.request().method() === 'POST');
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    const hold = (await (await held).json()) as { holdToken: string };
    try {
      await expect(page.getByText('Đang giữ phòng cho quý khách')).toBeVisible();
      await expect(stepName).toHaveText('Thông tin và thanh toán');
      expect(await stepName.evaluate(isCut), 'tên bước "Thông tin và thanh toán" bị cắt').toBe(false);
      expect(await pageWidth(page), 'trang đặt phòng tràn ngang').toBeLessThanOrEqual(360);
    } finally {
      await api.post(`booking/holds/${hold.holdToken}/release`); // nhả phòng vừa giữ
    }

    await page.getByRole('button', { name: 'Nhắn tin cho khách sạn' }).click();
    const chat = page.locator('.fixed.bottom-4.right-4');
    await expect(chat.getByRole('combobox', { name: 'Cơ sở' }), 'khung nhắn tin không theo cơ sở khách đang xem').toHaveValue(prop);
    const send = chat.getByRole('button', { name: 'Gửi', exact: true });
    await expect(send, 'nút Gửi mờ, không bấm được để biết còn thiếu gì').toBeEnabled();
    await send.click();
    await expect(chat.getByText('Còn thiếu: tên quý khách, tin nhắn.')).toBeVisible();
    await chat.getByRole('textbox', { name: 'Tên quý khách' }).fill('Khách Thử');
    await chat.getByRole('textbox', { name: 'Nhập tin nhắn' }).fill('Cho tôi hỏi giờ nhận phòng');
    await send.click();
    await expect(chat.getByText('Tích ô đồng ý ở trên trước khi gửi.')).toBeVisible();
  });

  test('Nhận phòng trước: chọn English thì câu nhắc tích ô đồng ý cũng bằng tiếng Anh, ngày đặt spa hiện đủ', async ({ page, api }) => {
    const s = await seed(api, J);
    const link = await json<{ url: string }>(await api.post(`reservations/${s.resId}/prearrival-link`));
    await page.goto(`/checkin/${link.url.split('/checkin/')[1]}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: 'Nhận phòng trước' })).toBeVisible();
    await expect(async () => {
      await page.getByRole('button', { name: 'English' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Online pre-check-in' })).toBeVisible({ timeout: 3_000 });
    }).toPass();
    await page.getByRole('button', { name: 'Send details' }).click();
    await expect(page.getByText('Please tick the consent box above before sending.')).toBeVisible();
    await expect(page.getByText('Tích ô đồng ý ở trên trước khi gửi.')).toHaveCount(0);

    await page.getByRole('button', { name: 'Add a spa booking' }).click();
    const date = page.getByRole('textbox', { name: 'Ngày / Date' });
    await expect(date).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(await date.evaluate(isCut), 'ngày đặt spa bị cắt, không đọc được đủ năm').toBe(false);
    expect(await pageWidth(page), 'trang nhận phòng trước tràn ngang').toBeLessThanOrEqual(360);
  });

  test('Mời nâng hạng: hai nút trả lời nằm trọn trong màn hình, trang không tràn ngang', async ({ page, api }) => {
    const s = await seed(api, G);
    const g = await json<{ offers: { token: string }[] }>(await api.post(`properties/${G}/upgrade-offers/generate`, { data: { reservationId: s.resId } }), 200);
    // Dữ liệu seed không có hạng cao hơn nào còn trống quá 2 phòng (mặc định giữ lại 2), nên API của E2E chạy với UPSELL_BUFFER_ROOMS=0
    const why = 'Không tạo được lời mời nâng hạng: chạy API với UPSELL_BUFFER_ROOMS=0 (xem e2e/README.md)';
    if (!g.offers.length) expect(process.env.CI, why).toBeFalsy();
    test.skip(!g.offers.length, why);
    await page.goto(`/upgrade/${g.offers[0].token}`, { waitUntil: 'networkidle' });
    for (const name of [/Nhận nâng hạng/, /Không, cảm ơn/]) {
      const b = page.getByRole('button', { name });
      await expect(b).toBeVisible();
      const r = (await b.boundingBox())!;
      expect(r.x, `nút ${name} lệch ra ngoài mép trái`).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width, `nút ${name} lệch ra ngoài mép phải`).toBeLessThanOrEqual(360);
    }
    expect(await pageWidth(page), 'trang mời nâng hạng tràn ngang').toBeLessThanOrEqual(360);
  });
});

test.describe('Trang thanh toán QR trên điện thoại 320px', () => {
  test.use({ ...NO_LOGIN, viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });

  test('Mã QR nằm trọn trong thẻ, số tiền và số tài khoản không bị ngắt giữa chừng', async ({ page, api }) => {
    const s = await seed(api, J);
    // Tài khoản nhận tiền thử của riêng Villa Jardin; chạy lại trên cùng CSDL thử thì bật lại tài khoản đã có
    const acc = { bankCode: 'MB', accountNo: '9990143320360', accountName: 'TAI KHOAN THU KIEM THU GIAO DIEN', memoPrefix: 'LCTEST', propertyId: J };
    const made = await api.post('payment-accounts', { data: acc });
    if (made.status() === 201) accountId = (await made.json()).id;
    else {
      const old = (await json<{ id: string; accountNo: string }[]>(await api.get('payment-accounts'), 200)).find((a) => a.accountNo === acc.accountNo);
      if (!old) throw new Error(`Không tạo được tài khoản nhận tiền thử: ${made.status()} ${await made.text()}`);
      accountId = old.id;
      await json(await api.patch(`payment-accounts/${old.id}`, { data: { isActive: true } }), 200);
    }
    payRef = (await json<{ paymentRef: string }>(await api.post(`folios/${s.folioId}/payment-requests`, { data: { amount: '12400000', bankCode: 'MB' } }), 201)).paymentRef;

    await page.goto(`/pay/${payRef}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: /Thanh toán chuyển khoản/i })).toBeVisible();
    const frame = page.locator('.lc-qr-frame');
    await expect(frame).toBeVisible();
    expect(await frame.evaluate((f) => f.getBoundingClientRect().width - f.parentElement!.getBoundingClientRect().width), 'khung mã QR rộng hơn thẻ, bị cắt mép').toBeLessThanOrEqual(0.5);
    const oneLine = (e: Element) => e.getClientRects().length === 1;
    const lines = (e: Element) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight));
    expect(await page.getByText('12.400.000 ₫').first().evaluate(lines), 'số tiền ở đầu trang xuống dòng (ký hiệu ₫ rơi xuống dòng dưới)').toBe(1);
    expect(await page.getByRole('button', { name: /Chép số tài khoản/ }).locator('span').first().evaluate(oneLine), 'số tài khoản bị ngắt thành hai dòng').toBe(true);
    expect(await page.getByRole('button', { name: /Chép số tiền/ }).locator('span').first().evaluate(oneLine), 'số tiền bị ngắt thành hai dòng').toBe(true);
    expect(await pageWidth(page), 'trang thanh toán tràn ngang').toBeLessThanOrEqual(320);
  });
});
