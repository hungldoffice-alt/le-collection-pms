import { addDays } from '@lc/shared';
import { client, login, makeApp } from './helpers';

/** Chỉ giao phòng đã sạch; ăn sáng ghi rõ trên từng đặt phòng */
describe('Nhận phòng sạch và ăn sáng trên đặt phòng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  let bd: string;
  let fo: ReturnType<typeof client>;
  let rooms: { id: string; number: string }[];
  const book = async (i: number, extra: Record<string, unknown> = {}) =>
    (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: `Khách phòng sạch ${i}` }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: rooms[i].id, ratePerNight: '1000000' }], ...extra }).expect(201)).body;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'cc.fo', fullName: 'Lễ tân Garden', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    fo = client(ctx.app, await login(ctx.app, 'cc.fo', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    rooms = (await ctx.prisma.room.findMany({ where: { propertyId: P, isActive: true, kind: { not: 'WHOLE_VILLA' }, nights: { none: { night: new Date(bd + 'T00:00:00Z') } } }, orderBy: { number: 'desc' }, take: 6 })).map((r) => ({ id: r.id, number: r.number }));
  });
  afterAll(async () => ctx.app.close());

  it('phòng bẩn: lễ tân không nhận được; quản lý cho qua phải có lý do và ghi nhật ký; phòng sạch thì nhận bình thường', async () => {
    const r = await book(0);
    await ctx.prisma.room.update({ where: { id: rooms[0].id }, data: { hkStatus: 'DIRTY' } });
    const mv = (await fo.get(`/api/properties/${P}/movements`).expect(200)).body;
    expect(mv.arrivals.find((x: { id: string }) => x.id === r.id).roomStatus[0]).toMatchObject({ number: rooms[0].number, hkStatus: 'DIRTY', ready: false });

    const e = await fo.post(`/api/reservations/${r.id}/check-in`).send({}).expect(409);
    expect(e.body.message).toContain(`Phòng ${rooms[0].number} (Bẩn) chưa sạch`);
    await fo.post(`/api/reservations/${r.id}/check-in`).send({ dirtyReason: 'Khách VIP đến sớm' }).expect(403); // lễ tân không có quyền cho qua
    await ctx.http().post(`/api/reservations/${r.id}/check-in`).send({ dirtyReason: 'ok' }).expect(400); // lý do quá ngắn
    await ctx.http().post(`/api/reservations/${r.id}/check-in`).send({ dirtyReason: 'Khách VIP đến sớm, đồng ý vào ngay' }).expect(201);
    const log = await ctx.prisma.auditLog.findFirst({ where: { action: 'reservation.check_in_dirty', entityId: r.id } });
    expect(log?.after).toMatchObject({ reason: 'Khách VIP đến sớm, đồng ý vào ngay' });

    const ok = await book(1);
    await ctx.prisma.room.update({ where: { id: rooms[1].id }, data: { hkStatus: 'INSPECTED' } });
    await fo.post(`/api/reservations/${ok.id}/check-in`).send({}).expect(201);

    // phòng hỏng: không ai cho qua được
    const ooo = await book(2);
    await ctx.prisma.room.update({ where: { id: rooms[2].id }, data: { hkStatus: 'OUT_OF_ORDER' } });
    await ctx.http().post(`/api/reservations/${ooo.id}/check-in`).send({ dirtyReason: 'Khách VIP đến sớm' }).expect(409);
    await ctx.prisma.room.update({ where: { id: rooms[2].id }, data: { hkStatus: 'CLEAN' } });

    // khách vãng lai: chỉ phòng sạch
    await ctx.prisma.room.update({ where: { id: rooms[3].id }, data: { hkStatus: 'DIRTY' } });
    await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Vãng lai' }, checkIn: bd, checkOut: addDays(bd, 1), walkIn: true, rooms: [{ roomId: rooms[3].id, ratePerNight: '1000000' }] }).expect(409);
    await ctx.prisma.room.update({ where: { id: rooms[3].id }, data: { hkStatus: 'CLEAN' } });
  });

  it('ăn sáng: theo mã giá khi không chọn, chọn riêng khi giá công bố, sửa được và danh sách ăn sáng theo đó', async () => {
    const a = ctx.http();
    const s = Date.now() % 100000;
    const bb = (await a.post(`/api/properties/${P}/rate-plans`).send({ code: `CB${s}`, name: 'Kèm ăn sáng', mealPlan: 'BB' }).expect(201)).body.id;
    const plain = await book(4);
    expect((await a.get(`/api/reservations/${plain.id}`).expect(200)).body.mealPlan).toBe('RO');
    const withBf = await book(5, { mealPlan: 'BB' });
    expect((await a.get(`/api/reservations/${withBf.id}`).expect(200)).body).toMatchObject({ mealPlan: 'BB', ratePlanId: null });
    await a.patch(`/api/reservations/${plain.id}`).send({ mealPlan: 'BB' }).expect(200);
    expect((await a.get(`/api/reservations/${plain.id}`).expect(200)).body.mealPlan).toBe('BB');
    const room = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P, isActive: true, kind: { not: 'WHOLE_VILLA' }, nights: { none: { night: { gte: new Date(addDays(bd, 3) + 'T00:00:00Z'), lte: new Date(addDays(bd, 4) + 'T00:00:00Z') } } } }, orderBy: { number: 'asc' } });
    await a.post(`/api/rate-plans/${bb}/prices`).send({ roomTypeId: room.roomTypeId, fromDate: addDays(bd, 3), toDate: addDays(bd, 4), price: '1500000' }).expect(201);
    const byPlan = (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Theo mã giá' }, checkIn: addDays(bd, 3), checkOut: addDays(bd, 4), ratePlanId: bb, rooms: [{ roomId: room.id }] }).expect(201)).body;
    expect((await a.get(`/api/reservations/${byPlan.id}`).expect(200)).body.mealPlan).toBe('BB');

    // khách ở đêm qua, đặt riêng có ăn sáng (không mã giá): có trong danh sách ăn sáng sáng nay
    await ctx.prisma.room.update({ where: { id: rooms[5].id }, data: { hkStatus: 'CLEAN' } });
    await a.post(`/api/reservations/${withBf.id}/check-in`).send({}).expect(201);
    await ctx.prisma.reservation.update({ where: { id: withBf.id }, data: { checkIn: new Date(addDays(bd, -1) + 'T00:00:00Z') } });
    const l = (await a.get(`/api/properties/${P}/breakfast`).expect(200)).body;
    expect(l.rows.find((x: { reservationId: string }) => x.reservationId === withBf.id)).toMatchObject({ included: true });
  });
});
