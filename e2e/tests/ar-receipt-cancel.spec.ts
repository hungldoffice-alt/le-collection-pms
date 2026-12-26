import { request } from '@playwright/test';
import { API } from '../env';
import { addDays, businessDate, expect, json, test } from './fixtures';

/**
 * Thu tiền đối tác chỉ còn một đường: phiếu thu ở Công nợ phải thu (chủ dự án chọn "Sửa cả hai, giữ nguyên CSDL" ngày 26/12/2026).
 * Trước đó khung "Thu tiền đối tác" ở Kế toán chỉ ghi sổ cái, hoá đơn công nợ vẫn mở; và chứng từ phiếu thu đảo được ở Kế toán
 * trong khi hoá đơn vẫn ghi đã thu.
 */
const P = 'LE_GARDEN';
const PW = 'MatKhau@123';
type Grid = { rooms: { id: string; nights: { state: string }[] }[] };

test('Kế toán, thẻ Công nợ: khung chỉ còn Trả nhà cung cấp, thu tiền đối tác dẫn sang Công nợ phải thu', async ({ page }) => {
  await page.goto('/accounting?tab=partners');
  await expect(page.getByText('Trả nhà cung cấp', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Nhà cung cấp' })).toBeVisible();
  // không còn nút chọn "Thu tiền đối tác" ghi thẳng vào sổ cái
  await expect(page.getByRole('button', { name: 'Thu tiền đối tác' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Lập phiếu thu ở Công nợ phải thu' }).click();
  await expect(page).toHaveURL(/\/ar\?tab=receipts/);
  await expect(page.getByText('Lập phiếu thu công nợ')).toBeVisible();
});

test.describe('Công nợ phải thu, thẻ Thu tiền, cấn trừ', () => {
  let agentId = '';
  let receiptNo = '';
  let invoiceId = '';

  test.beforeAll(async ({ api }) => {
    const stamp = Date.now().toString(36).toUpperCase().slice(-7);
    const agent = await json<{ id: string }>(await api.post('ar/companies', { data: { code: `E2E-RC-${stamp}`, name: `Công ty thử huỷ phiếu thu ${stamp}`, paymentTermDays: 15 } }), 201);
    agentId = agent.id;
    // một đặt phòng chuyển 3 triệu sang công nợ của công ty: sinh một hoá đơn công nợ
    const bd = await businessDate(api, P);
    // ngày xa các bộ khác dùng cơ sở này (tìm trên lịch phòng, nhắc mở ca dùng quanh ngày thứ 40)
    const from = addDays(bd, 60);
    const g = await json<Grid>(await api.get(`properties/${P}/grid?from=${from}&to=${addDays(from, 1)}`), 200);
    const room = g.rooms.find((r) => r.nights.every((n) => n.state === 'FREE'))!;
    const r = await json<{ id: string; folios: { id: string }[] }>(await api.post('reservations', { data: { propertyId: P, guest: { fullName: 'Khách Thử Huỷ Phiếu Thu' }, checkIn: from, checkOut: addDays(from, 1), mealPlan: 'RO', rooms: [{ roomId: room.id, ratePerNight: '3000000' }] } }), 201);
    await json(await api.post(`folios/${r.folios[0].id}/payments`, { data: { method: 'CITY_LEDGER', amount: '3000000', agentId } }), 201);
    // phiếu thu do một kế toán khác lập (kiểm soát hai người: người lập không tự huỷ), tự cấn hoá đơn
    const username = `e2e.kt.${stamp.toLowerCase()}`;
    await json(await api.post('users', { data: { username, fullName: 'Kế toán thử E2E', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: null }] } }), 201);
    const anon = await request.newContext({ baseURL: API.replace(/\/?$/, '/') });
    const { accessToken } = await (await anon.post('auth/login', { data: { username, password: PW } })).json();
    const rc = await json<{ receiptNo: string; applied: string }>(await anon.post('ar/receipts', { headers: { Authorization: `Bearer ${accessToken}` }, data: { agentId, propertyId: P, method: 'BANK', amount: '3000000', date: bd, autoApply: true } }), 201);
    await anon.dispose();
    expect(rc.applied).toBe('3000000');
    receiptNo = rc.receiptNo;
    const inv = await json<{ id: string; status: string }[]>(await api.get(`ar/invoices?agentId=${agentId}`), 200);
    expect(inv.map((i) => i.status)).toEqual(['PAID']);
    invoiceId = inv[0].id;
  });

  test('huỷ phiếu thu: gỡ cấn trừ, hoá đơn mở lại, phiếu hiện Đã huỷ kèm số chứng từ đảo', async ({ page, api }) => {
    await page.goto(`/ar?tab=receipts&agentId=${agentId}`);
    const card = page.locator('main li').filter({ hasText: receiptNo }).first();
    await expect(card.getByRole('button', { name: 'Huỷ cấn trừ' })).toBeVisible();
    await card.getByRole('button', { name: 'Huỷ phiếu thu' }).click();
    await expect(card.getByText(`Huỷ phiếu thu ${receiptNo}`)).toBeVisible();
    await expect(card.getByText('Gỡ 1 dòng cấn trừ để hoá đơn mở lại')).toBeVisible();
    const submit = card.getByRole('button', { name: 'Huỷ phiếu thu' });
    // chưa có lý do thì nút nói rõ còn thiếu gì, chưa gửi đi
    await submit.click();
    await expect(card.getByText(/lý do \(ít nhất 5 ký tự\)/)).toBeVisible();
    await card.getByLabel('Lý do').fill('Ghi nhầm đối tác');
    await submit.click();
    await expect(card.getByText('Đã huỷ', { exact: true })).toBeVisible();
    await expect(card.getByText(/Chứng từ đảo TH\d{4}-\d+/)).toBeVisible();
    // phiếu đã huỷ: không còn nút huỷ, không còn form cấn trừ
    await expect(card.getByRole('button', { name: 'Huỷ phiếu thu' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Huỷ cấn trừ' })).toHaveCount(0);
    const inv = await json<{ id: string; status: string; open: string }[]>(await api.get(`ar/invoices?agentId=${agentId}`), 200);
    expect(inv.find((i) => i.id === invoiceId)).toMatchObject({ status: 'OPEN', open: '3000000' });
    const acc = (await json<{ id: string; outstanding: string; unapplied: string }[]>(await api.get('ar/accounts'), 200)).find((a) => a.id === agentId)!;
    expect(acc).toMatchObject({ outstanding: '3000000', unapplied: '0' });
  });

  test.describe('điện thoại cảm ứng 390px', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('thẻ phiếu thu và khung Trả nhà cung cấp không tràn ngang; nút mới cao đủ 44px', async ({ page, api }) => {
      // một phiếu thu còn sống để có nút Huỷ phiếu thu
      const bd = await businessDate(api, P);
      const rc = await json<{ receiptNo: string }>(await api.post('ar/receipts', { data: { agentId, propertyId: P, method: 'CASH', amount: '500000', date: bd } }), 201);
      await page.goto(`/ar?tab=receipts&agentId=${agentId}`);
      const card = page.locator('main li').filter({ hasText: rc.receiptNo }).first();
      const open = card.getByRole('button', { name: 'Huỷ phiếu thu' });
      expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
      await open.click();
      for (const b of [card.getByRole('button', { name: 'Huỷ phiếu thu' }), card.getByRole('button', { name: 'Quay lại' })]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
      // trình duyệt điện thoại nới khung trang theo nội dung bị tràn, nên so với bề rộng màn hình đã đặt
      expect(await page.evaluate(() => document.documentElement.scrollWidth), 'thẻ Thu tiền, cấn trừ tràn ngang').toBeLessThanOrEqual(390);
      await page.goto('/accounting?tab=partners');
      const link = page.getByRole('link', { name: 'Lập phiếu thu ở Công nợ phải thu' });
      await expect(link).toBeVisible();
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), 'thẻ Công nợ ở Kế toán tràn ngang').toBeLessThanOrEqual(390);
    });
  });
});
