import { addDays } from '@lc/shared';
import { client, login, makeApp, window } from './helpers';

/** Mã giá theo mùa, không ghi nợ phòng, dịch vụ đặc biệt, đồ thất lạc, thu ngoại tệ */
describe('Mã giá, dịch vụ, đồ thất lạc, ngoại tệ', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  const P = 'LE_JARDIN';
  const PW = 'MatKhau@123';

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
  });
  afterAll(async () => ctx.app.close());

  const freeRoom = async (checkIn: string, checkOut: string) => {
    const g = (await a.get(`/api/properties/${P}/grid?from=${checkIn}&to=${checkOut}`).expect(200)).body;
    const ids = (g.rooms as { id: string; nights: { state: string }[] }[]).filter((r) => r.nights.every((n) => n.state === 'FREE')).map((r) => r.id);
    return ctx.prisma.room.findFirstOrThrow({ where: { id: { in: ids }, kind: 'STANDARD' } }).catch(() => ctx.prisma.room.findFirstOrThrow({ where: { id: { in: ids } } }));
  };

  it('mã giá: giá theo mùa không chồng nhau, báo giá từng đêm, đặt phòng lưu giá từng đêm; sửa giá tay xoá giá theo mùa', async () => {
    const { checkIn, checkOut } = window(3);
    const room = await freeRoom(checkIn, checkOut);
    const plan = (await a.post(`/api/properties/${P}/rate-plans`).send({ code: 'SUMMER', name: 'Hè', refundable: false }).expect(201)).body;
    await a.post(`/api/properties/${P}/rate-plans`).send({ code: 'SUMMER', name: 'Trùng' }).expect(409);
    await a.post(`/api/rate-plans/${plan.id}/prices`).send({ roomTypeId: room.roomTypeId, fromDate: checkIn, toDate: addDays(checkIn, 1), price: '3000000' }).expect(201);
    await a.post(`/api/rate-plans/${plan.id}/prices`).send({ roomTypeId: room.roomTypeId, fromDate: addDays(checkIn, 1), toDate: addDays(checkIn, 5), price: '1' }).expect(409);
    const p2 = (await a.post(`/api/rate-plans/${plan.id}/prices`).send({ roomTypeId: room.roomTypeId, fromDate: addDays(checkIn, 2), toDate: addDays(checkIn, 9), price: '3500000' }).expect(201)).body;
    const q = (await a.get(`/api/properties/${P}/rate-quote?ratePlanId=${plan.id}&roomTypeId=${room.roomTypeId}&checkIn=${checkIn}&checkOut=${checkOut}`).expect(200)).body;
    expect(q.nights.map((n: { rate: string }) => n.rate)).toEqual(['3000000', '3000000', '3500000']);
    expect(q.total).toBe('9500000');

    const res = (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Mã Giá' }, checkIn, checkOut, ratePlanId: plan.id, noPost: true, rooms: [{ roomId: room.id }] }).expect(201)).body;
    expect(res).toMatchObject({ ratePlanId: plan.id, noPost: true });
    const nr = await ctx.prisma.reservationNightRate.findMany({ where: { reservationRoomId: res.rooms[0].id }, orderBy: { night: 'asc' } });
    expect(nr.map((n) => n.rate)).toEqual([3000000n, 3000000n, 3500000n]);
    // folio tạm tính: 3 đêm chưa qua Night Audit theo giá từng đêm
    const pf = (await a.get(`/api/reservations/${res.id}/proforma`).expect(200)).body;
    expect(pf.projected.map((x: { amount: string }) => x.amount)).toEqual(['3000000', '3000000', '3500000']);
    expect(pf.projectedTotal).toBe('9500000');
    // xoá khoảng giá: đặt phòng đã có giữ nguyên
    await a.delete(`/api/rate-plan-prices/${p2.id}`).expect(200);
    expect(await ctx.prisma.reservationNightRate.count({ where: { reservationRoomId: res.rooms[0].id } })).toBe(3);
    await a.post(`/api/reservations/${res.id}/rate`).send({ reservationRoomId: res.rooms[0].id, ratePerNight: '2800000' , reason: 'Khách quen, giám đốc duyệt' }).expect(201);
    expect(await ctx.prisma.reservationNightRate.count({ where: { reservationRoomId: res.rooms[0].id } })).toBe(0);
    // mã giá cơ sở khác
    const other = await ctx.prisma.ratePlan.findFirstOrThrow({ where: { propertyId: 'LE_GARDEN' } });
    const { checkIn: c2, checkOut: o2 } = window(1);
    const r2 = await freeRoom(c2, o2);
    await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Sai mã giá' }, checkIn: c2, checkOut: o2, ratePlanId: other.id, rooms: [{ roomId: r2.id }] }).expect(400);
    await a.post(`/api/reservations/${res.id}/cancel`).send({ reason: 'dọn dữ liệu thử', feeAmount: '0' }).expect(201);
  });

  it('dịch vụ đặc biệt: đặt kèm phòng, danh sách việc trong ngày, làm xong thì ghi folio một lần', async () => {
    const prop = await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } });
    const bd = prop.businessDate.toISOString().slice(0, 10);
    const room = await freeRoom(bd, addDays(bd, 1));
    const res = (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Sinh Nhật' }, checkIn: bd, checkOut: addDays(bd, 1), walkIn: true, rooms: [{ roomId: room.id, ratePerNight: '1000000' }] }).expect(201)).body;
    const svcs = (await a.get(`/api/properties/${P}/special-services`).expect(200)).body as { id: string; code: string }[];
    const cake = svcs.find((s) => s.code === 'CAKE')!;
    const welcome = svcs.find((s) => s.code === 'WELCOME')!;
    await a.post(`/api/reservations/${res.id}/services`).send({ serviceId: cake.id, serviceDate: addDays(bd, 5) }).expect(400);
    const b1 = (await a.post(`/api/reservations/${res.id}/services`).send({ serviceId: cake.id, serviceDate: bd, quantity: 2, note: 'Ghi chữ Happy Birthday' }).expect(201)).body;
    const b2 = (await a.post(`/api/reservations/${res.id}/services`).send({ serviceId: welcome.id, serviceDate: bd }).expect(201)).body;
    const t = (await a.get(`/api/properties/${P}/service-tasks`).expect(200)).body;
    expect(t.tasks.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([b1.id, b2.id]));

    await a.post('/api/users').send({ username: 'hk.jardin', fullName: 'Buồng Jardin', password: PW, roles: [{ role: 'HOUSEKEEPING', propertyId: P }] }).expect(201);
    const hk = client(ctx.app, await login(ctx.app, 'hk.jardin', PW));
    const done = (await hk.post(`/api/reservation-services/${b1.id}/done`).expect(201)).body;
    expect(done).toMatchObject({ status: 'DONE', doneBy: 'hk.jardin' });
    await hk.post(`/api/reservation-services/${b1.id}/done`).expect(409);
    const line = await ctx.prisma.folioLine.findUniqueOrThrow({ where: { id: done.folioLineId } });
    expect(line).toMatchObject({ gross: 900000n, quantity: 2, department: 'FB_FOOD', sourceKey: `SVC:${b1.id}` });
    // tặng kèm: không ghi folio
    expect((await hk.post(`/api/reservation-services/${b2.id}/done`).expect(201)).body.folioLineId).toBeNull();
  });

  it('không ghi nợ phòng: F&B không tính vào phòng được', async () => {
    const prop = await ctx.prisma.property.findUniqueOrThrow({ where: { id: 'LE_BOUTIQUE' } });
    const bd = prop.businessDate.toISOString().slice(0, 10);
    const g = (await a.get(`/api/properties/LE_BOUTIQUE/grid?from=${bd}&to=${addDays(bd, 1)}`).expect(200)).body;
    const free = (g.rooms as { id: string; nights: { state: string }[] }[]).filter((r) => r.nights.every((n) => n.state === 'FREE')).reverse()[2];
    const res = (await a.post('/api/reservations').send({ propertyId: 'LE_BOUTIQUE', guest: { fullName: 'Khách No Post' }, checkIn: bd, checkOut: addDays(bd, 1), walkIn: true, rooms: [{ roomId: free.id, ratePerNight: '1000000' }] }).expect(201)).body;
    await a.patch(`/api/reservations/${res.id}`).send({ noPost: true }).expect(200);
    const outlet = ((await a.get('/api/properties/LE_BOUTIQUE/fnb/outlets').expect(200)).body as { id: string; code: string }[]).find((o) => o.code === 'BISTRO')!;
    const menu = (await a.get(`/api/fnb-outlets/${outlet.id}/menu`).expect(200)).body as { id: string }[];
    const c = (await a.post(`/api/fnb-outlets/${outlet.id}/checks`).send({ covers: 1, reservationId: res.id }).expect(201)).body;
    await a.post(`/api/fnb-checks/${c.id}/items`).send({ items: [{ menuItemId: menu[0].id, quantity: 1 }] }).expect(201);
    const r = await a.post(`/api/fnb-checks/${c.id}/settle`).send({ settlement: 'ROOM', reservationId: res.id }).expect(409);
    expect(r.body.message).toContain('No-Post');
    await a.patch(`/api/reservations/${res.id}`).send({ noPost: false }).expect(200);
    await a.post(`/api/fnb-checks/${c.id}/settle`).send({ settlement: 'ROOM', reservationId: res.id }).expect(201);
  });

  it('thu ngoại tệ theo tỷ giá ngày; chưa có tỷ giá thì báo', async () => {
    const prop = await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } });
    const bd = prop.businessDate.toISOString().slice(0, 10);
    const { checkIn, checkOut } = window(1);
    const room = await freeRoom(checkIn, checkOut);
    const res = (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách USD' }, checkIn, checkOut, rooms: [{ roomId: room.id }] }).expect(201)).body;
    const folio = res.folios[0].id;
    await a.post(`/api/folios/${folio}/payments`).send({ method: 'CASH', currency: 'EUR', foreignAmount: '10' }).expect(409);
    await a.put('/api/exchange-rates').send({ currency: 'USD', date: bd, rate: '25350' }).expect(200);
    const p = (await a.post(`/api/folios/${folio}/payments`).send({ method: 'CASH', currency: 'USD', foreignAmount: '100.50', isDeposit: true }).expect(201)).body;
    expect(p).toMatchObject({ amount: String(Math.round(100.5 * 25350)), currency: 'USD', foreignAmount: '100.5', isDeposit: true });
    await a.post(`/api/folios/${folio}/payments`).send({ method: 'VIETQR', currency: 'USD', foreignAmount: '1' }).expect(400);
  });

  it('đồ thất lạc: ghi sổ có số, trả khách cần tên người nhận, thanh lý chỉ quản lý', async () => {
    await a.post('/api/users').send({ username: 'le.tan.jardin', fullName: 'Lễ tân Jardin', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    const fo = client(ctx.app, await login(ctx.app, 'le.tan.jardin', PW));
    const it1 = (await fo.post('/api/lost-items').send({ propertyId: P, location: 'Hồ bơi', description: 'Kính râm đen', storedAt: 'Tủ lễ tân' }).expect(201)).body;
    expect(it1.itemNo).toMatch(/^LF\d{4}-\d{4}$/);
    expect(it1).toMatchObject({ status: 'HELD', foundBy: 'Lễ tân Jardin' });
    await fo.post('/api/lost-items').send({ propertyId: 'LE_GARDEN', location: 'x', description: 'không quyền' }).expect(403);
    await fo.post(`/api/lost-items/${it1.id}/close`).send({ status: 'RETURNED', note: 'khách nhận' }).expect(400);
    await fo.post(`/api/lost-items/${it1.id}/close`).send({ status: 'DISPOSED', note: 'quá hạn 90 ngày' }).expect(403);
    expect((await fo.post(`/api/lost-items/${it1.id}/close`).send({ status: 'RETURNED', returnedTo: 'Mr Smith (P.201)', note: 'đã kiểm CCCD' }).expect(201)).body.status).toBe('RETURNED');
    await fo.post(`/api/lost-items/${it1.id}/close`).send({ status: 'RETURNED', returnedTo: 'x', note: 'lần hai' }).expect(409);
    expect((await fo.get(`/api/properties/${P}/lost-items?status=RETURNED`).expect(200)).body).toHaveLength(1);
  });
});
