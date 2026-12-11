import { client, login, makeApp } from './helpers';

/** Smile "reopen check": quản lý mở lại bill đã thanh toán, doanh thu và khoản thu cũ được ghi huỷ, tính tiền lại được. */
describe('POS: mở lại hoá đơn đã thanh toán', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let w: ReturnType<typeof client>;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  type Outlet = { id: string; code: string; tables: { id: string; name: string }[] };
  type Item = { id: string; code: string };
  let bistro: Outlet;
  let menu: Item[];
  const mi = (code: string) => menu.find((m) => m.code === code)!.id;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'thu.ngan.reopen', fullName: 'Thu ngân', password: PW, roles: [{ role: 'FNB', propertyId: P }] }).expect(201);
    w = client(ctx.app, await login(ctx.app, 'thu.ngan.reopen', PW));
    bistro = ((await w.get(`/api/properties/${P}/fnb/outlets`).expect(200)).body as Outlet[]).find((o) => o.code === 'BISTRO')!;
    menu = (await w.get(`/api/fnb-outlets/${bistro.id}/menu`).expect(200)).body;
  });
  afterAll(async () => ctx.app.close());

  it('thu ngân không tự mở lại; quản lý mở lại, ghi huỷ doanh thu và khoản thu, tính tiền lại', async () => {
    const table = bistro.tables.find((t) => t.name === 'B8')!.id;
    const c = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: table, covers: 2 }).expect(201)).body;
    const r = (await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: mi('MAIN01'), quantity: 2 }] }).expect(201)).body;
    const total = BigInt(r.totals.total);
    // order đang mở thì không có gì để mở lại
    await ctx.http().post(`/api/fnb-checks/${c.id}/reopen`).send({ reason: 'thử' + ' lại' }).expect(409);
    const paid = (await w.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'CARD', amount: String(total) }] }).expect(201)).body;

    await w.post(`/api/fnb-checks/${c.id}/reopen`).send({ reason: 'Khách gọi thêm món' }).expect(403);
    await ctx.http().post(`/api/fnb-checks/${c.id}/reopen`).send({ reason: 'x' }).expect(400);
    const ro = (await ctx.http().post(`/api/fnb-checks/${c.id}/reopen`).send({ reason: 'Khách gọi thêm món' }).expect(201)).body;
    expect(ro).toMatchObject({ reversed: String(total), refunded: String(total) });
    expect(ro.check).toMatchObject({ status: 'OPEN', folioId: null, settlement: null, tableId: table });

    const old = (await ctx.http().get(`/api/folios/${paid.folioId}`).expect(200)).body;
    expect(old.status).toBe('CLOSED');
    expect(old.totals).toMatchObject({ gross: '0', paid: '0', balance: '0' });
    await ctx.http().post(`/api/fnb-checks/${c.id}/reopen`).send({ reason: 'mở lần hai' }).expect(409);

    // thêm món, tính tiền lại: folio mới, không trùng khoá chống ghi trùng của lần trước
    const r2 = (await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: mi('DRK02'), quantity: 1 }] }).expect(201)).body;
    const total2 = BigInt(r2.totals.total);
    expect(total2).toBeGreaterThan(total);
    const paid2 = (await w.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'CASH', amount: String(total2) }] }).expect(201)).body;
    expect(paid2.folioId).not.toBe(paid.folioId);
    const f2 = (await ctx.http().get(`/api/folios/${paid2.folioId}`).expect(200)).body;
    expect(f2.totals).toMatchObject({ gross: String(total2), balance: '0' });

    // mở lại lần hai vẫn được (khoá chống ghi trùng có hậu tố), rồi huỷ order
    await ctx.http().post(`/api/fnb-checks/${c.id}/reopen`).send({ reason: 'Sai bàn' }).expect(201);
    const f3 = (await ctx.http().get(`/api/folios/${paid2.folioId}`).expect(200)).body;
    expect(f3.totals).toMatchObject({ gross: '0', paid: '0', balance: '0' });
  });
});
