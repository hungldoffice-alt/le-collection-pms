import { addDays, fromDbDate } from '@lc/shared';
import { client, login, makeApp, room } from './helpers';

/** F&B: order theo bàn, báo bếp, huỷ món, giảm giá, tính tiền vào phòng hoặc thu tại quầy. */
describe('F&B: nhà hàng, bar', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let w: ReturnType<typeof client>; // phục vụ Le Bistro
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  type Outlet = { id: string; code: string; tables: { id: string; name: string }[] };
  type Item = { id: string; code: string; price: string; department: string };
  let bistro: Outlet;
  let menu: Item[];
  const mi = (code: string) => menu.find((m) => m.code === code)!.id;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'phuc.vu.btq', fullName: 'Phục vụ Bistro', password: PW, roles: [{ role: 'FNB', propertyId: P }] }).expect(201);
    w = client(ctx.app, await login(ctx.app, 'phuc.vu.btq', PW));
    const outlets: Outlet[] = (await w.get(`/api/properties/${P}/fnb/outlets`).expect(200)).body;
    bistro = outlets.find((o) => o.code === 'BISTRO')!;
    menu = (await w.get(`/api/fnb-outlets/${bistro.id}/menu`).expect(200)).body;
  });
  afterAll(async () => ctx.app.close());

  const table = (name: string) => bistro.tables.find((t) => t.name === name)!.id;

  it('sơ đồ bàn theo cơ sở; phục vụ cơ sở khác không xem được', async () => {
    expect(bistro.tables.length).toBeGreaterThanOrEqual(8);
    expect(menu.find((m) => m.code === 'BAR01')).toMatchObject({ department: 'FB_ALCOHOL' });
    await w.get('/api/properties/LE_GARDEN/fnb/outlets').expect(403);
  });

  it('gọi món, báo bếp, huỷ món: món đã báo bếp chỉ quản lý huỷ được', async () => {
    const c = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: table('B1'), covers: 2 }).expect(201)).body;
    expect(c.number).toMatch(/^BISTRO-/);
    await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: table('B1') }).expect(409); // bàn đang có order
    const r = await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: mi('MAIN01'), quantity: 2, note: 'Không hành' }, { menuItemId: mi('BAR01'), quantity: 1 }, { menuItemId: mi('DRK02'), quantity: 1 }] }).expect(201);
    expect(r.body.totals).toMatchObject({ subtotal: '420000', total: '420000' });
    const t = await w.post(`/api/fnb-checks/${c.id}/send`).expect(201);
    expect(t.body.items).toHaveLength(3);
    expect(t.body).toMatchObject({ table: 'B1', number: c.number });
    await w.post(`/api/fnb-checks/${c.id}/send`).expect(409); // không có món mới
    const beer = r.body.items.find((i: { name: string }) => i.name === 'Bia Saigon Special');
    await w.post(`/api/fnb-check-items/${beer.id}/void`).send({ reason: 'Khách đổi ý' }).expect(403);
    await ctx.http().post(`/api/fnb-check-items/${beer.id}/void`).send({ reason: 'Khách đổi ý' }).expect(201);
    const add = await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: mi('DES01'), quantity: 1 }] }).expect(201);
    const des = add.body.items.find((i: { name: string }) => i.name === 'Chè khúc bạch');
    await w.post(`/api/fnb-check-items/${des.id}/void`).send({ reason: 'Gọi nhầm (ghi rõ lý do)' }).expect(201); // chưa báo bếp: tự huỷ
    const g = await w.get(`/api/fnb-checks/${c.id}`).expect(200);
    expect(g.body.totals).toMatchObject({ subtotal: '370000', total: '370000' });
    await w.post(`/api/fnb-checks/${c.id}/void`).send({ reason: 'Thử huỷ (ghi rõ lý do)' }).expect(409); // còn món đã báo bếp
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'fnb.item.void', entityId: beer.id } });
    expect(log).toMatchObject({ actor: 'admin', sensitive: true });
  });

  it('giảm giá và thu tại quầy: mỗi bộ phận một dòng folio, rượu VAT 10%, tổng khớp từng đồng', async () => {
    const c = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: table('B2'), covers: 3, guestName: 'Khách vãng lai' }).expect(201)).body;
    await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: mi('MAIN04'), quantity: 1 }, { menuItemId: mi('APP01'), quantity: 1 }, { menuItemId: mi('BAR04'), quantity: 2 }, { menuItemId: mi('DRK04'), quantity: 1 }] }).expect(201);
    await w.post(`/api/fnb-checks/${c.id}/discount`).send({ pct: 30, note: 'Khách quen' }).expect(403);
    await w.post(`/api/fnb-checks/${c.id}/discount`).send({ pct: 15 }).expect(400); // thiếu tên chương trình
    const d = await w.post(`/api/fnb-checks/${c.id}/discount`).send({ pct: 15, note: 'Happy hour' }).expect(201);
    // 450 + 120 + 2×150 + 30 = 900k; giảm 15% = 135k
    expect(d.body.totals).toMatchObject({ subtotal: '900000', discount: '135000', total: '765000' });
    const s = await w.post(`/api/fnb-checks/${c.id}/settle`).send({ settlement: 'DIRECT' }).expect(201);
    const lines = s.body.lines as { department: string; gross: string; vatBp: number; propertyId: string; description: string }[];
    expect(lines.map((l) => l.department).sort()).toEqual(['FB_ALCOHOL', 'FB_BEVERAGE', 'FB_FOOD']);
    expect(lines.reduce((a, l) => a + BigInt(l.gross), 0n)).toBe(765000n);
    expect(lines.find((l) => l.department === 'FB_ALCOHOL')).toMatchObject({ vatBp: 1000, propertyId: P, description: expect.stringContaining('giảm 15% Happy hour') });
    expect(lines.find((l) => l.department === 'FB_FOOD')).toMatchObject({ vatBp: 800 });
    await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: mi('DRK04'), quantity: 1 }] }).expect(409); // order đã đóng
    await w.post(`/api/folios/${s.body.folioId}/payments`).send({ method: 'CASH', amount: '765000' }).expect(201);
    await w.post(`/api/folios/${s.body.folioId}/close`).expect(201);
    await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: table('B2') }).expect(201); // bàn trống lại
  });

  it('khách ở Le Boutique ăn tại Pool Bar Le Garden: ghi vào phòng đúng một lần dù bấm hai lần', async () => {
    const bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    const r = await room(ctx.prisma, P, '202');
    const res = await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Ana García' }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: r.id }] }).expect(201);
    const pool: Outlet = (await ctx.http().get('/api/properties/LE_GARDEN/fnb/outlets').expect(200)).body.find((o: Outlet) => o.code === 'POOLBAR');
    const poolMenu: Item[] = (await ctx.http().get(`/api/fnb-outlets/${pool.id}/menu`).expect(200)).body;
    expect(poolMenu.some((m) => m.code === 'MAIN04')).toBe(false); // bar không bán món chính
    await ctx.http().post(`/api/fnb-outlets/${pool.id}/checks`).send({ reservationId: res.body.id }).expect(409); // chưa nhận phòng
    await ctx.http().post(`/api/reservations/${res.body.id}/check-in`).expect(201);
    const inHouse = await ctx.http().get(`/api/properties/LE_GARDEN/fnb/in-house?q=202`).expect(200);
    expect(inHouse.body[0]).toMatchObject({ reservationId: res.body.id, propertyId: P, rooms: ['202'], guestName: 'Ana G.' }); // tên che bớt ở điểm bán
    const c = (await ctx.http().post(`/api/fnb-outlets/${pool.id}/checks`).send({ tableId: pool.tables[0].id, reservationId: res.body.id }).expect(201)).body;
    expect(c.guestName).toBe('Ana García');
    await ctx.http().post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: poolMenu.find((m) => m.code === 'BAR04')!.id, quantity: 2 }] }).expect(201);
    const [a, b] = await Promise.all([ctx.http().post(`/api/fnb-checks/${c.id}/settle`).send({ settlement: 'ROOM' }), ctx.http().post(`/api/fnb-checks/${c.id}/settle`).send({ settlement: 'ROOM' })]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const ok = a.status === 201 ? a.body : b.body;
    expect(ok.folioId).toBe(res.body.folios[0].id);
    expect(ok.lines).toHaveLength(1);
    expect(ok.lines[0]).toMatchObject({ propertyId: P, department: 'FB_ALCOHOL', usaliDept: 'FB', gross: '300000', description: expect.stringContaining('Pool Bar') });
    const folio = await ctx.http().get(`/api/folios/${ok.folioId}`).expect(200);
    expect(folio.body.lines.filter((l: { department: string }) => l.department === 'FB_ALCOHOL')).toHaveLength(1);
  });
  it('huỷ order: order chưa có món huỷ ngay không cần lý do (cả phục vụ chỉ có quyền gọi món); order đã có món cần lý do', async () => {
    const waiterPos = ((await ctx.http().get('/api/positions').expect(200)).body as { id: string; code: string }[]).find((p) => p.code === 'WAITER')!.id;
    await ctx.http().post('/api/users').send({ username: 'pv.chi.goi', fullName: 'Phục vụ', password: PW, positions: [{ positionId: waiterPos, propertyId: P }] }).expect(201);
    const pv = client(ctx.app, await login(ctx.app, 'pv.chi.goi', PW)); // chỉ có quyền mở bàn, gọi món
    const empty = (await pv.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: table('B6'), covers: 2 }).expect(201)).body;
    await pv.post(`/api/fnb-checks/${empty.id}/cancel`).send({}).expect(201);
    expect((await w.get(`/api/fnb-checks/${empty.id}`).expect(200)).body.status).toBe('VOID');
    await w.post(`/api/fnb-checks/${empty.id}/cancel`).send({}).expect(409); // đã huỷ
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'fnb.check.cancel', entityId: empty.id } });
    expect(log.after).toMatchObject({ reason: 'Mở nhầm / khách không gọi món' });
    // bàn trống lại: mở order mới được
    const c = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: table('B6') }).expect(201)).body;
    await w.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: mi('DRK02'), quantity: 2 }] }).expect(201);
    await w.post(`/api/fnb-checks/${c.id}/cancel`).send({}).expect(409); // đã có món: phải dùng huỷ có lý do
    await pv.post(`/api/fnb-checks/${c.id}/void`).send({ reason: 'Khách đổi ý' }).expect(403); // phục vụ không có quyền huỷ
    await w.post(`/api/fnb-checks/${c.id}/void`).send({}).expect(400); // thiếu lý do
    await w.post(`/api/fnb-checks/${c.id}/void`).send({ reason: 'Khách đổi ý, đi luôn' }).expect(201);
    const v = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'fnb.check.void', entityId: c.id } });
    expect(v).toMatchObject({ sensitive: false, after: { reason: 'Khách đổi ý, đi luôn' } });
    // đã báo bếp: phục vụ không huỷ được cả order, quản lý huỷ được (nhật ký nhạy cảm)
    const s = (await w.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: table('B6') }).expect(201)).body;
    await w.post(`/api/fnb-checks/${s.id}/items`).send({ items: [{ menuItemId: mi('MAIN01'), quantity: 1 }] }).expect(201);
    await w.post(`/api/fnb-checks/${s.id}/send`).expect(201);
    await w.post(`/api/fnb-checks/${s.id}/void`).send({ reason: 'Khách bỏ về' }).expect(409);
    await ctx.http().post(`/api/fnb-checks/${s.id}/void`).send({ reason: 'Khách bỏ về' }).expect(201);
    const g = (await w.get(`/api/fnb-checks/${s.id}`).expect(200)).body;
    expect(g.status).toBe('VOID');
    expect(g.items.every((i: { voidedAt: string | null }) => i.voidedAt)).toBe(true);
    expect(await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'fnb.check.void', entityId: s.id } })).toMatchObject({ sensitive: true });
  });
});
