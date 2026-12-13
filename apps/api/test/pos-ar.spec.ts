import { client, login, makeApp } from './helpers';

/** Chuyển bill nhà hàng sang công nợ đối tác (city ledger) */
describe('POS: chuyển bill sang công nợ đối tác', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  let outlet: { id: string; code: string; tables: { id: string; name: string }[] };
  let item: string;
  let agentId: string;
  // Sai mã trạng thái thì in cả nội dung lỗi (CI 13/12 có một lần 400 không tái hiện được trên máy)
  const created = (r: { status: number; body: unknown }) => {
    if (r.status !== 201) throw new Error(`expected 201, got ${r.status}: ${JSON.stringify(r.body)}`);
  };
  const newCheck = async (c: ReturnType<typeof client>, table: string) => {
    const k = (await c.post(`/api/fnb-outlets/${outlet.id}/checks`).send({ tableId: outlet.tables.find((t) => t.name === table)!.id, covers: 2 }).expect(created)).body;
    const r = (await c.post(`/api/fnb-checks/${k.id}/items`).send({ items: [{ menuItemId: item, quantity: 2 }] }).expect(created)).body;
    return { id: k.id as string, number: k.number as string, total: r.totals.total as string };
  };

  beforeAll(async () => {
    ctx = await makeApp();
    const a = ctx.http();
    await a.post('/api/users').send({ username: 'ar.fnb', fullName: 'Thu ngân nhà hàng', password: PW, roles: [{ role: 'FNB', propertyId: P }] }).expect(201);
    await a.post('/api/users').send({ username: 'ar.gm', fullName: 'Quản lý Boutique', password: PW, roles: [{ role: 'MANAGER', propertyId: P }] }).expect(201);
    outlet = (await a.get(`/api/properties/${P}/fnb/outlets`).expect(200)).body.find((o: { code: string }) => o.code === 'BISTRO');
    item = (await a.get(`/api/fnb-outlets/${outlet.id}/menu`).expect(200)).body.find((m: { code: string }) => m.code === 'MAIN01').id;
    agentId = (await a.post('/api/sales/agents').send({ code: `CTY${Date.now() % 100000}`, name: 'Công ty tổ chức sự kiện', kind: 'CORPORATE', paymentTermDays: 30 }).expect(201)).body.id;
  });
  afterAll(async () => ctx.app.close());

  it('thu ngân thường không chuyển được; quản lý chuyển được, sinh hoá đơn công nợ đúng số tiền', async () => {
    const fnb = client(ctx.app, await login(ctx.app, 'ar.fnb', PW));
    const gm = client(ctx.app, await login(ctx.app, 'ar.gm', PW));
    expect((await fnb.get('/api/fnb/ar-agents').expect(200)).body.some((x: { id: string }) => x.id === agentId)).toBe(true);
    const c = await newCheck(fnb, 'B8');
    await fnb.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'CITY_LEDGER', amount: c.total, agentId }] }).expect(403);
    await gm.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'CITY_LEDGER', amount: c.total }] }).expect(400);
    await gm.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'CARD', amount: c.total, agentId }] }).expect(400);
    // chia: một phần tiền mặt, phần còn lại công nợ
    const cash = 100000n;
    const rest = BigInt(c.total) - cash;
    await gm.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'CASH', amount: String(cash) }, { method: 'CITY_LEDGER', amount: String(rest), agentId }] }).expect(201);
    const inv = await ctx.prisma.arInvoice.findFirstOrThrow({ where: { agentId, amount: rest, propertyId: P }, orderBy: { createdAt: 'desc' } });
    expect(inv.reservationId).toBeNull();
    expect(inv.status).not.toBe('VOID');
  });
});
