import { client, login, makeApp } from './helpers';

/** Gọi món theo lượt (giữ món, gọi lượt) và phiếu bếp tách theo khu chế biến, màn hình bếp bấm xong. */
describe('POS: gọi món theo lượt, phiếu bếp theo khu chế biến', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let w: ReturnType<typeof client>;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  type Outlet = { id: string; code: string; tables: { id: string; name: string }[] };
  type Ticket = { id: string; station: string; course: number; items: { name: string; quantity: number }[] };
  let bistro: Outlet;
  let menu: { id: string; code: string }[];
  const mi = (code: string) => menu.find((m) => m.code === code)!.id;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'phuc.vu.course', fullName: 'Phục vụ', password: PW, roles: [{ role: 'FNB', propertyId: P }] }).expect(201);
    w = client(ctx.app, await login(ctx.app, 'phuc.vu.course', PW));
    bistro = ((await w.get(`/api/properties/${P}/fnb/outlets`).expect(200)).body as Outlet[]).find((o) => o.code === 'BISTRO')!;
    menu = (await w.get(`/api/fnb-outlets/${bistro.id}/menu`).expect(200)).body;
  });
  afterAll(async () => ctx.app.close());

  it('đồ uống báo bar ngay, món chính và tráng miệng giữ tới khi gọi lượt; bếp bấm xong', async () => {
    const c = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: bistro.tables.find((t) => t.name === 'B2')!.id, covers: 2 }).expect(201)).body;
    await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [
      { menuItemId: mi('DRK02'), quantity: 2 },
      { menuItemId: mi('BAR01'), quantity: 1 },
      { menuItemId: mi('MAIN01'), quantity: 2, course: 2, hold: true },
      { menuItemId: mi('DES01'), quantity: 2, course: 3, hold: true },
    ] }).expect(201);
    const s = (await w.post(`/api/fnb-checks/${c.id}/send`).expect(201)).body;
    expect(s.tickets).toHaveLength(1);
    expect(s.tickets[0]).toMatchObject({ station: 'BAR', course: 0 });
    expect(s.items).toHaveLength(2);
    await w.post(`/api/fnb-checks/${c.id}/send`).expect(409); // món giữ không tự gửi

    const fired = (await w.post(`/api/fnb-checks/${c.id}/fire`).send({ course: 2 }).expect(201)).body;
    expect(fired.tickets).toHaveLength(1);
    expect(fired.tickets[0]).toMatchObject({ station: 'KITCHEN', course: 2, items: [{ name: 'Phở bò', quantity: 2 }] });
    await w.post(`/api/fnb-checks/${c.id}/fire`).send({ course: 2 }).expect(409);

    let k = (await w.get(`/api/properties/${P}/kitchen?station=KITCHEN&outletId=${bistro.id}`).expect(200)).body;
    const mine = (k.tickets as Ticket[]).filter((t) => fired.tickets.some((f: Ticket) => f.id === t.id));
    expect(mine).toHaveLength(1);
    expect(k.stations.KITCHEN).toBeGreaterThanOrEqual(1);
    await w.post(`/api/fnb-tickets/${mine[0].id}/done`).send({}).expect(201);
    k = (await w.get(`/api/properties/${P}/kitchen?station=KITCHEN`).expect(200)).body;
    expect((k.tickets as Ticket[]).some((t) => t.id === mine[0].id)).toBe(false);
    await w.post(`/api/fnb-tickets/${mine[0].id}/done`).send({ done: false }).expect(201);
    k = (await w.get(`/api/properties/${P}/kitchen?station=KITCHEN`).expect(200)).body;
    expect((k.tickets as Ticket[]).some((t) => t.id === mine[0].id)).toBe(true);

    // phục vụ cơ sở khác không xem được màn hình bếp của cơ sở này
    await w.get('/api/properties/LE_GARDEN/kitchen').expect(403);

    // tính tiền khi tráng miệng còn giữ: món coi như đã phục vụ
    const r = (await w.get(`/api/fnb-checks/${c.id}`).expect(200)).body;
    expect(r.items.find((i: { course: number }) => i.course === 3)).toMatchObject({ held: true, sentAt: null });
    await w.post(`/api/fnb-checks/${c.id}/pay`).send({ payments: [{ method: 'CASH', amount: r.totals.total }] }).expect(201);
    const after = (await w.get(`/api/fnb-checks/${c.id}`).expect(200)).body;
    expect(after.items.every((i: { held: boolean; sentAt: string | null }) => !i.held && i.sentAt)).toBe(true);

    // bill đã tính tiền: phiếu vừa gửi vẫn là việc đang làm (quán thu tiền trước), quá một giờ mới thành phiếu sót
    const has = (xs: Ticket[]) => xs.some((t) => t.id === mine[0].id);
    k = (await w.get(`/api/properties/${P}/kitchen`).expect(200)).body;
    expect([has(k.tickets), has(k.left)]).toEqual([true, false]);
    await ctx.prisma.fnbTicket.update({ where: { id: mine[0].id }, data: { createdAt: new Date(Date.now() - 61 * 60_000) } });
    k = (await w.get(`/api/properties/${P}/kitchen`).expect(200)).body;
    expect([has(k.tickets), has(k.left)]).toEqual([false, true]);

    // phiếu quá một giờ của bill còn mở thì không bị dọn
    const o = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: bistro.tables.find((t) => t.name === 'B2')!.id, covers: 1 }).expect(201)).body;
    await w.post(`/api/fnb-checks/${o.id}/items`).send({ items: [{ menuItemId: mi('DRK02'), quantity: 1 }] }).expect(201);
    const live = (await w.post(`/api/fnb-checks/${o.id}/send`).expect(201)).body.tickets[0].id;
    await ctx.prisma.fnbTicket.update({ where: { id: live }, data: { createdAt: new Date(Date.now() - 90 * 60_000) } });
    await w.post('/api/properties/LE_GARDEN/kitchen/clear-leftover').expect(403);
    expect((await w.post(`/api/properties/${P}/kitchen/clear-leftover`).expect(201)).body.cleared).toBeGreaterThanOrEqual(1);
    k = (await w.get(`/api/properties/${P}/kitchen`).expect(200)).body;
    expect(k.left).toEqual([]);
    expect(has(k.tickets)).toBe(false);
    expect((k.tickets as Ticket[]).some((t) => t.id === live)).toBe(true);
  });
});
