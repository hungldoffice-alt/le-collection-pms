import { client, login, makeApp } from './helpers';

/** POS theo Smile: tách bill, gộp bill, thanh toán nhiều hình thức có tiền thối, ca thu ngân đóng ca có chênh lệch. */
describe('POS: tách, gộp bill, thanh toán, ca thu ngân', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let w: ReturnType<typeof client>;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  type Outlet = { id: string; code: string; tables: { id: string; name: string }[] };
  type Item = { id: string; code: string; price: string };
  type CheckItem = { id: string; name: string; quantity: number; unitPrice: string };
  let bistro: Outlet;
  let menu: Item[];
  const mi = (code: string) => menu.find((m) => m.code === code)!.id;
  const table = (name: string) => bistro.tables.find((t) => t.name === name)!.id;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'thu.ngan.btq', fullName: 'Thu ngân Bistro', password: PW, roles: [{ role: 'FNB', propertyId: P }] }).expect(201);
    w = client(ctx.app, await login(ctx.app, 'thu.ngan.btq', PW));
    bistro = ((await w.get(`/api/properties/${P}/fnb/outlets`).expect(200)).body as Outlet[]).find((o) => o.code === 'BISTRO')!;
    menu = (await w.get(`/api/fnb-outlets/${bistro.id}/menu`).expect(200)).body;
  });
  afterAll(async () => ctx.app.close());

  it('tách bill theo món và số lượng, gộp bill lại', async () => {
    const c = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: table('B6'), covers: 4 }).expect(201)).body;
    const r = (await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: mi('MAIN01'), quantity: 3 }, { menuItemId: mi('DRK02'), quantity: 2 }] }).expect(201)).body;
    const main = (r.items as CheckItem[]).find((i) => i.quantity === 3)!;
    const drink = (r.items as CheckItem[]).find((i) => i.quantity === 2)!;
    // tách hết món: báo dùng chuyển bàn
    await w.post(`/api/fnb-checks/${c.id}/split`).send({ items: [{ itemId: main.id, quantity: 3 }, { itemId: drink.id, quantity: 2 }] }).expect(409);
    await w.post(`/api/fnb-checks/${c.id}/split`).send({ items: [{ itemId: main.id, quantity: 4 }] }).expect(400);
    const sp = (await w.post(`/api/fnb-checks/${c.id}/split`).send({ items: [{ itemId: main.id, quantity: 1 }, { itemId: drink.id, quantity: 2 }] }).expect(201)).body;
    const a = (await w.get(`/api/fnb-checks/${c.id}`).expect(200)).body;
    const b = (await w.get(`/api/fnb-checks/${sp.id}`).expect(200)).body;
    expect(a.items.filter((i: { voidedAt: string | null }) => !i.voidedAt).map((i: CheckItem) => i.quantity)).toEqual([2]);
    expect(b.items.map((i: CheckItem) => i.quantity).sort()).toEqual([1, 2]);
    expect(BigInt(a.totals.total) + BigInt(b.totals.total)).toBe(BigInt(main.unitPrice) * 3n + BigInt(drink.unitPrice) * 2n);
    expect(b).toMatchObject({ tableId: null, splitFromId: c.id, guestName: `Tách từ ${c.number}` });

    const m = (await w.post(`/api/fnb-checks/${c.id}/merge`).send({ fromCheckId: sp.id }).expect(201)).body;
    expect(m.items).toHaveLength(3);
    expect(m.covers).toBe(5);
    expect((await w.get(`/api/fnb-checks/${sp.id}`).expect(200)).body).toMatchObject({ status: 'MERGED', mergedIntoId: c.id });
    await w.post(`/api/fnb-checks/${c.id}/merge`).send({ fromCheckId: sp.id }).expect(409);
    await w.post(`/api/fnb-checks/${c.id}/void`).send({ reason: 'dọn dữ liệu thử' }).expect(201);
  });

  it('ca thu ngân: thanh toán nhiều hình thức có tiền thối, đóng ca ra chênh lệch', async () => {
    expect((await w.get(`/api/properties/${P}/shifts/current`).expect(200)).body).toEqual({});
    const sh = (await w.post(`/api/properties/${P}/shifts`).send({ openingFloat: '500000' }).expect(201)).body;
    await w.post(`/api/properties/${P}/shifts`).send({ openingFloat: '0' }).expect(409);

    const c = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: table('B7'), covers: 2 }).expect(201)).body;
    const r = (await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: mi('MAIN01'), quantity: 2 }] }).expect(201)).body;
    const total = BigInt(r.totals.total);
    // thiếu tiền, thẻ đưa dư: báo lỗi, không ghi gì
    await w.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'CASH', amount: String(total - 1000n) }] }).expect(400);
    await w.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'CARD', amount: String(total + 1000n) }] }).expect(400);
    expect((await w.get(`/api/fnb-checks/${c.id}`).expect(200)).body.status).toBe('OPEN');

    const card = 100000n;
    const paid = (await w.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'CARD', amount: String(card), reference: 'POS 1234' }, { method: 'CASH', amount: String(total - card + 50000n) }] }).expect(201)).body;
    expect(paid).toMatchObject({ total: String(total), change: '50000' });
    const folio = (await w.get(`/api/folios/${paid.folioId}`).expect(200)).body;
    expect(folio.status).toBe('CLOSED');
    expect(folio.totals.balance).toBe('0');

    const cur = (await w.get(`/api/properties/${P}/shifts/current`).expect(200)).body;
    expect(cur.totals.byMethod.CARD.amount).toBe(String(card));
    expect(cur.totals.cashIn).toBe(String(total - card));
    expect(cur.expectedCash).toBe(String(500000n + total - card));

    // kế toán xem danh sách ca; phục vụ khác không đóng được ca của người khác
    const list = (await ctx.http().get(`/api/properties/${P}/shifts`).expect(200)).body;
    expect(list.shifts.some((s: { id: string }) => s.id === sh.id)).toBe(true);
    await ctx.http().post('/api/users').send({ username: 'thu.ngan.2', fullName: 'Thu ngân 2', password: PW, roles: [{ role: 'FNB', propertyId: P }] }).expect(201);
    const w2 = client(ctx.app, await login(ctx.app, 'thu.ngan.2', PW));
    await w2.post(`/api/cashier-shifts/${sh.id}/close`).send({ countedCash: '0' }).expect(403);

    const closed = (await w.post(`/api/cashier-shifts/${sh.id}/close`).send({ countedCash: String(500000n + total - card - 20000n), note: 'Thiếu 20k (ghi rõ lý do)' }).expect(201)).body;
    expect(closed).toMatchObject({ variance: '-20000', expectedCash: String(500000n + total - card) });
    await w.post(`/api/cashier-shifts/${sh.id}/close`).send({ countedCash: '0' }).expect(409);
    expect((await w.get(`/api/properties/${P}/shifts/current`).expect(200)).body).toEqual({});
  });
});
