import { addDays } from '@lc/shared';
import { client, login, makeApp } from './helpers';

/** Bán vượt có kiểm soát: chỉ đặt theo hạng chưa xếp phòng, trong giới hạn quản lý đặt; xếp phòng hoặc chuyển khách */
describe('Bán vượt có kiểm soát', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  let bd: string;
  let ci: string;
  let co: string;
  let typeId: string;
  let typeRooms: number;
  const ob = (name: string, extra: Record<string, unknown> = {}) => ({ propertyId: P, guest: { fullName: name }, checkIn: ci, checkOut: co, roomTypeId: typeId, rooms: 1, reason: 'Hết phòng, khách quen đặt trước', ...extra });

  const prevCap = process.env.OVERBOOK_NOSHOW_CAP;
  beforeAll(async () => {
    // Phase 118: bộ thử này kiểm cách giới hạn cũ (chỉ giới hạn quản lý đặt); trần theo dự báo không đến thử ở hardening-31
    process.env.OVERBOOK_NOSHOW_CAP = 'off';
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'ob.fo', fullName: 'Lễ tân bán vượt', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    ci = addDays(bd, 30);
    co = addDays(bd, 32);
    const types = await ctx.prisma.roomType.findMany({ where: { propertyId: P, isSellable: true }, select: { id: true, _count: { select: { rooms: { where: { isActive: true } } } } } });
    const t = types.sort((a, b) => b._count.rooms - a._count.rooms)[0];
    typeId = t.id;
    typeRooms = t._count.rooms;
  });
  afterAll(async () => {
    if (prevCap === undefined) delete process.env.OVERBOOK_NOSHOW_CAP;
    else process.env.OVERBOOK_NOSHOW_CAP = prevCap;
    await ctx.app.close();
  });

  it('mặc định giới hạn 0; lễ tân không có quyền; giới hạn không vượt trần', async () => {
    const a = ctx.http();
    const e = await a.post('/api/reservations/overbook').send(ob('Khách A')).expect(409);
    expect(e.body.message).toContain('Hết chỗ bán vượt');
    const fo = client(ctx.app, await login(ctx.app, 'ob.fo', PW));
    await fo.post('/api/reservations/overbook').send(ob('Khách A')).expect(403);
    await fo.post(`/api/properties/${P}/overbook-limits`).send({ roomTypeId: typeId, from: ci, to: co, limit: 1, reason: 'Mùa cao điểm' }).expect(403);
    const cap = Math.max(1, Math.floor(typeRooms / 10));
    await a.post(`/api/properties/${P}/overbook-limits`).send({ roomTypeId: typeId, from: ci, to: co, limit: cap + 1, reason: 'Mùa cao điểm' }).expect(400);
    await a.post(`/api/properties/${P}/overbook-limits`).send({ roomTypeId: typeId, from: co, to: ci, limit: 1, reason: 'Mùa cao điểm' }).expect(400);
  });

  it('nhiều người đặt cùng lúc: đúng bằng giới hạn được nhận; không hạ giới hạn dưới số đã bán; bảng và tape chart hiện số vượt', async () => {
    const a = ctx.http();
    const limit = Math.min(2, Math.max(1, Math.floor(typeRooms / 10)));
    await a.post(`/api/properties/${P}/overbook-limits`).send({ roomTypeId: typeId, from: ci, to: co, limit, reason: 'Mùa cao điểm' }).expect(201);
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => a.post('/api/reservations/overbook').send(ob(`Song song ${i}`))));
    const ok = results.filter((r) => r.status === 201);
    expect(ok).toHaveLength(limit);
    expect(results.filter((r) => r.status === 409)).toHaveLength(6 - limit);
    const board = (await a.get(`/api/properties/${P}/overbook?from=${ci}&to=${co}`).expect(200)).body;
    const row = board.roomTypes.find((t: { id: string }) => t.id === typeId);
    expect(row.nights[0]).toMatchObject({ limit, used: limit, left: 0 });
    if (limit > 0) await a.post(`/api/properties/${P}/overbook-limits`).send({ roomTypeId: typeId, from: ci, to: co, limit: limit - 1, reason: 'Hạ giới hạn' }).expect(409);
    const grid = (await a.get(`/api/properties/${P}/grid?from=${ci}&to=${co}`).expect(200)).body;
    expect(grid.overbooked[typeId][ci]).toBe(limit);
    const log = await ctx.prisma.auditLog.findFirst({ where: { action: 'reservation.overbook', entityId: ok[0].body.id } });
    expect(log?.after).toMatchObject({ reason: 'Hết phòng, khách quen đặt trước' });
    const ov = (await a.get(`/api/reservations/${ok[0].body.id}/overview`).expect(200)).body;
    expect(ov).toMatchObject({ overbook: { rate: expect.any(String) }, actions: { checkIn: false, assignOverbook: true, walk: true, changeDates: false } });
    await a.post(`/api/reservations/${ok[0].body.id}/change-dates`).send({ checkIn: ci, checkOut: addDays(co, 1) }).expect(409);
  });

  it('xếp phòng khi có phòng trống; chuyển khách khi hết phòng thật; không nhận phòng khi chưa xếp', async () => {
    const a = ctx.http();
    await a.post(`/api/properties/${P}/overbook-limits`).send({ roomTypeId: typeId, from: bd, to: addDays(bd, 1), limit: 1, reason: 'Hôm nay' }).expect(201);
    const today = (await a.post('/api/reservations/overbook').send(ob('Đến hôm nay', { checkIn: bd, checkOut: addDays(bd, 1) })).expect(201)).body;
    const e = await a.post(`/api/reservations/${today.id}/check-in`).send({}).expect(409);
    expect(e.body.message).toContain('Chưa xếp phòng');
    const mv = (await a.get(`/api/properties/${P}/movements`).expect(200)).body;
    expect(mv.arrivals.find((x: { id: string }) => x.id === today.id)).toMatchObject({ overbooked: true, rooms: [] });

    const pend = (await ctx.prisma.reservation.findMany({ where: { propertyId: P, overbooked: true, status: 'CONFIRMED', checkIn: new Date(ci + 'T00:00:00Z') } }));
    // xếp phòng: phòng trống cùng hạng, giá bán vượt giữ nguyên
    const assigned = await a.post(`/api/reservations/${pend[0].id}/confirm-waitlist`).send({}).expect(201);
    expect(assigned.body).toMatchObject({ status: 'CONFIRMED', overbooked: false });
    const rr = await ctx.prisma.reservationRoom.findFirstOrThrow({ where: { reservationId: pend[0].id } });
    expect(rr.ratePerNight).toBe(pend[0].overbookRate);
    await a.post(`/api/reservations/${pend[0].id}/confirm-waitlist`).send({}).expect(409);

    // chuyển khách: huỷ không phí, ghi nơi nhận và đền bù; giải phóng chỗ bán vượt
    const w = await a.post(`/api/reservations/${today.id}/walk`).send({ destinationPropertyId: 'LE_BOUTIQUE', destination: 'Le Boutique, phòng Deluxe', reason: 'Hết phòng thật do khách ở thêm', compensation: '500000' }).expect(201);
    expect(w.body).toMatchObject({ compensation: '500000' });
    const after = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: today.id } });
    expect(after).toMatchObject({ status: 'CANCELLED', overbooked: false, walkCompensation: 500000n });
    await a.post(`/api/reservations/${pend[0].id}/walk`).send({ destination: 'Nơi khác', reason: 'Thử chuyển' }).expect(403); // đã có phòng
    const rep = (await a.get(`/api/properties/${P}/overbook/report?from=${bd}&to=${addDays(bd, 40)}`).expect(200)).body;
    expect(rep.walks.map((x: { id: string }) => x.id)).toContain(today.id);
    expect(BigInt(rep.totalCompensation)).toBeGreaterThanOrEqual(500000n);
    // chỗ bán vượt hôm nay đã trả lại
    await a.post('/api/reservations/overbook').send(ob('Thay chỗ', { checkIn: bd, checkOut: addDays(bd, 1) })).expect(201);
  });
});
