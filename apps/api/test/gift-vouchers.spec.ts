import { client, login, makeApp } from './helpers';

/** Phiếu quà tặng: bán (doanh thu chưa thực hiện), dùng ở POS / folio, huỷ thu hoàn số dư, huỷ phiếu chưa dùng. */
describe('Phiếu quà tặng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let w: ReturnType<typeof client>;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  type Outlet = { id: string; code: string; tables: { id: string; name: string }[] };
  let bistro: Outlet;
  let menu: { id: string; code: string }[];

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'thu.ngan.gv', fullName: 'Thu ngân', password: PW, roles: [{ role: 'FNB', propertyId: P }] }).expect(201);
    w = client(ctx.app, await login(ctx.app, 'thu.ngan.gv', PW));
    bistro = ((await w.get(`/api/properties/${P}/fnb/outlets`).expect(200)).body as Outlet[]).find((o) => o.code === 'BISTRO')!;
    menu = (await w.get(`/api/fnb-outlets/${bistro.id}/menu`).expect(200)).body;
  });
  afterAll(async () => ctx.app.close());

  it('bán phiếu, dùng một phần ở nhà hàng, huỷ thu hoàn lại số dư', async () => {
    await w.post(`/api/properties/${P}/gift-vouchers`).send({ faceValue: '500000', payments: [{ method: 'CASH', amount: '400000' }] }).expect(400);
    const v = (await w.post(`/api/properties/${P}/gift-vouchers`).send({ faceValue: '500000', buyerName: 'Công ty A', recipient: 'Chị B', payments: [{ method: 'CARD', amount: '500000' }] }).expect(201)).body;
    expect(v.code).toMatch(/^GV-[A-Z2-9]{8}$/);
    expect(v).toMatchObject({ balance: '500000', status: 'ACTIVE' });
    // dòng bán: TK 3387, không VAT, không phí phục vụ
    const sale = (await ctx.http().get(`/api/folios/${v.saleFolioId}`).expect(200)).body;
    expect(sale.status).toBe('CLOSED');
    expect(sale.lines[0]).toMatchObject({ department: 'GIFT_VOUCHER', revenueAccount: '3387', vat: '0', serviceCharge: '0', gross: '500000' });

    const c = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: bistro.tables.find((t) => t.name === 'B5')!.id, covers: 2 }).expect(201)).body;
    const r = (await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: menu.find((m) => m.code === 'MAIN01')!.id, quantity: 2 }] }).expect(201)).body;
    const total = BigInt(r.totals.total);
    expect(total).toBeLessThan(500000n);
    // thiếu mã, mã sai, phiếu không đủ tiền: không ghi gì
    await w.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'GIFT_VOUCHER', amount: String(total) }] }).expect(400);
    await w.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'GIFT_VOUCHER', amount: String(total), voucherCode: 'GV-KHONGCO1' }] }).expect(404);
    const paid = (await w.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'GIFT_VOUCHER', amount: String(total), voucherCode: v.code.toLowerCase() }] }).expect(201)).body;
    let lk = (await w.get(`/api/properties/${P}/gift-vouchers/lookup?code=${v.code}`).expect(200)).body;
    expect(lk.balance).toBe(String(500000n - total));
    expect(lk.redemptions).toHaveLength(1);

    // phiếu đã dùng: không huỷ được; thu ngân không có quyền huỷ
    await w.post(`/api/properties/${P}/gift-vouchers/${v.id}/void`).send({ reason: 'Khách trả (ghi rõ lý do)' }).expect(403);
    await ctx.http().post(`/api/properties/${P}/gift-vouchers/${v.id}/void`).send({ reason: 'Khách trả (ghi rõ lý do)' }).expect(409);

    // thu trên folio (tính tiền trước, thu sau): vượt số dư bị chặn; huỷ khoản thu hoàn lại số dư
    const left = 500000n - total;
    const c2 = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: bistro.tables.find((t) => t.name === 'B3')!.id, covers: 4 }).expect(201)).body;
    const r2 = (await w.post(`/api/fnb-checks/${c2.id}/items`).send({ items: [{ menuItemId: menu.find((m) => m.code === 'MAIN01')!.id, quantity: 4 }] }).expect(201)).body;
    expect(BigInt(r2.totals.total)).toBeGreaterThan(left);
    const st = (await w.post(`/api/fnb-checks/${c2.id}/settle`).send({ settlement: 'DIRECT' }).expect(201)).body;
    await ctx.http().post(`/api/folios/${st.folioId}/payments`).send({ method: 'GIFT_VOUCHER', amount: String(left + 1n), voucherCode: v.code }).expect(409);
    await ctx.http().post(`/api/folios/${st.folioId}/payments`).send({ method: 'GIFT_VOUCHER', amount: '-1000', voucherCode: v.code }).expect(400);
    const pay = (await ctx.http().post(`/api/folios/${st.folioId}/payments`).send({ method: 'GIFT_VOUCHER', amount: String(left), voucherCode: v.code }).expect(201)).body;
    lk = (await w.get(`/api/properties/${P}/gift-vouchers/lookup?code=${v.code}`).expect(200)).body;
    expect(lk).toMatchObject({ balance: '0', status: 'USED' });
    await ctx.http().post(`/api/folios/${st.folioId}/payments/${pay.id}/void`).send({ reason: 'Khách đổi ý trả thẻ' }).expect(201);
    lk = (await w.get(`/api/properties/${P}/gift-vouchers/lookup?code=${v.code}`).expect(200)).body;
    expect(lk).toMatchObject({ balance: String(left), status: 'ACTIVE' });
    expect(lk.redemptions).toHaveLength(3);
    const sum = (await w.get(`/api/properties/${P}/gift-vouchers`).expect(200)).body.summary;
    expect(BigInt(sum.outstanding)).toBeGreaterThanOrEqual(left);
    expect(paid.total).toBe(String(total));
  });

  it('huỷ phiếu chưa dùng: giảm trừ dòng bán, hoàn tiền; phiếu huỷ không dùng được', async () => {
    const v = (await w.post(`/api/properties/${P}/gift-vouchers`).send({ faceValue: '300000', payments: [{ method: 'CASH', amount: '300000' }] }).expect(201)).body;
    const done = (await ctx.http().post(`/api/properties/${P}/gift-vouchers/${v.id}/void`).send({ reason: 'Bán nhầm mệnh giá' }).expect(201)).body;
    expect(done).toMatchObject({ status: 'VOID', balance: '0', refunded: '300000' });
    const sale = (await ctx.http().get(`/api/folios/${v.saleFolioId}`).expect(200)).body;
    expect(sale.totals).toMatchObject({ gross: '0', paid: '0', balance: '0' });
    const list = (await w.get(`/api/properties/${P}/gift-vouchers?status=VOID`).expect(200)).body;
    expect(list.vouchers.some((x: { id: string }) => x.id === v.id)).toBe(true);

    const c = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: bistro.tables.find((t) => t.name === 'B4')!.id, covers: 1 }).expect(201)).body;
    const r = (await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: menu[0].id, quantity: 1 }] }).expect(201)).body;
    await w.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'GIFT_VOUCHER', amount: r.totals.total, voucherCode: v.code }] }).expect(409);
    await w.post(`/api/fnb-checks/${c.id}/void`).send({ reason: 'dọn dữ liệu thử' }).expect(201);
  });
});
