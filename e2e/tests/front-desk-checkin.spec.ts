import { addDays, businessDate, expect, json, test } from './fixtures';

/** Không dùng cơ sở E2E chung (Lodge, 3 lều) để luồng doanh thu còn đủ phòng */
const P = 'LE_BOUTIQUE';
type Grid = { rooms: { id: string; kind: string; hkStatus: string; nights: { state: string }[] }[] };

/** Quầy lễ tân: bấm Nhận phòng phải hiện hộp xác nhận và nhận phòng được (lỗi 14/12: hộp không hiện, nút treo). */
test('Quầy lễ tân: Nhận phòng hiện hộp xác nhận và nhận phòng', async ({ page, api }) => {
  const bd = await businessDate(api, P);
  const g = await json<Grid>(await api.get(`properties/${P}/grid?from=${bd}&to=${addDays(bd, 1)}`), 200);
  const room = g.rooms.find((r) => r.kind !== 'WHOLE_VILLA' && r.nights.every((n) => n.state === 'FREE') && ['CLEAN', 'INSPECTED'].includes(r.hkStatus));
  test.skip(!room, 'Không còn phòng sạch trống đêm nay');
  const r = await json<{ id: string; code: string }>(await api.post('reservations', { data: { propertyId: P, guest: { fullName: 'Khách Nhận Ở Quầy' }, checkIn: bd, checkOut: addDays(bd, 1), mealPlan: 'BB', rooms: [{ roomId: room!.id }] } }), 201);

  await page.goto(`/front-desk?property=${P}`);
  await page.getByRole('button', { name: `Nhận phòng ${r.code}` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(r.code);
  await dialog.getByRole('button', { name: 'Nhận phòng' }).click();
  await expect(page.getByRole('button', { name: `Nhận phòng ${r.code}` })).toHaveCount(0);
  // Cả dòng bấm được để mở đặt phòng (không còn nút Chi tiết)
  await page.getByRole('listitem').filter({ hasText: r.code }).click();
  await expect(page).toHaveURL(new RegExp(`/reservations/${r.id}`));
  const ov = await json<{ status: string }>(await api.get(`reservations/${r.id}/overview`), 200);
  expect(ov.status).toBe('CHECKED_IN');
});
