import { addDays } from '@lc/shared';
import { client, login, makeApp, window } from './helpers';

/** Loại phòng Nội bộ: không mở bán, không tính công suất; chỉ đặt dạng Nội bộ / Khách mời (giá 0, quyền riêng, có lý do) */
describe('Phòng Nội bộ (house use)', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  let fo: ReturnType<typeof client>;
  let typeId: string;
  let nb: { id: string };
  let bd: string;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'hu.fo', fullName: 'Lễ tân Boutique', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    fo = client(ctx.app, await login(ctx.app, 'hu.fo', PW));
    typeId = (await ctx.http().post(`/api/properties/${P}/room-types`).send({ code: 'NB', name: 'Nội bộ', maxAdults: 2, baseRate: '0', isSellable: false }).expect(201)).body.id;
    nb = (await ctx.http().post(`/api/properties/${P}/rooms`).send({ number: 'A701', roomTypeId: typeId }).expect(201)).body;
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  it('không lên OTA, đặt trực tuyến, lưới giá; lễ tân vẫn thấy với nhãn Nội bộ', async () => {
    const w = window(2);
    const inv = (await ctx.http().get(`/api/properties/${P}/inventory?from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    expect(inv.find((x: { roomTypeId: string }) => x.roomTypeId === typeId)).toBeUndefined();
    const pub = (await ctx.anon().get(`/api/booking/availability?propertyId=${P}&checkIn=${w.checkIn}&checkOut=${w.checkOut}`).expect(200)).body;
    expect(pub.find((x: { roomTypeId: string }) => x.roomTypeId === typeId)).toBeUndefined();
    const av = (await ctx.http().get(`/api/properties/${P}/availability?from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    expect(av.roomTypes.find((t: { id: string }) => t.id === typeId)).toMatchObject({ houseUse: true, totalRooms: 1 });
    const grid = (await ctx.http().get(`/api/properties/${P}/grid?from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    expect(grid.rooms.some((r: { id: string }) => r.id === nb.id)).toBe(true); // vẫn có trên lịch phòng
    const cfg = (await ctx.http().get(`/api/properties/${P}/config/rooms`).expect(200)).body;
    expect(cfg.roomTypes.find((t: { id: string }) => t.id === typeId)).toMatchObject({ isSellable: false });
  });

  it('công suất không tính phòng Nội bộ', async () => {
    const sellable = await ctx.prisma.room.count({ where: { propertyId: P, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true } } });
    const dash = (await ctx.http().get(`/api/properties/${P}/dashboard?days=7`).expect(200)).body;
    const ooo = await ctx.prisma.roomNight.count({ where: { propertyId: P, kind: 'OUT_OF_ORDER', night: new Date(bd + 'T00:00:00Z'), room: { roomType: { isSellable: true }, kind: { not: 'WHOLE_VILLA' } } } });
    expect(dash.forecast[0].available).toBe(sellable - ooo);
  });

  it('chỉ đặt dạng Nội bộ / Khách mời: giá 0, cần quyền và lý do, ghi nhật ký, không tính phòng bán', async () => {
    const checkIn = addDays(bd, 40);
    const checkOut = addDays(bd, 42);
    const body = { propertyId: P, guest: { fullName: 'Chị Lan (khách mời)' }, checkIn, checkOut, rooms: [{ roomId: nb.id }] };
    const e = await ctx.http().post('/api/reservations').send(body).expect(400);
    expect(e.body.message).toContain('thuộc loại Nội bộ');
    await fo.post('/api/reservations').send({ ...body, houseUse: true, houseUseReason: 'Khách mời của giám đốc' }).expect(403);
    await ctx.http().post('/api/reservations').send({ ...body, houseUse: true }).expect(400); // thiếu lý do
    await ctx.http().post('/api/reservations').send({ ...body, houseUse: true, houseUseReason: 'Khách mời của giám đốc', rooms: [{ roomId: nb.id, ratePerNight: '500000' }] }).expect(400);

    const before = (await ctx.http().get(`/api/properties/${P}/dashboard?days=60`).expect(200)).body;
    const r = (await ctx.http().post('/api/reservations').send({ ...body, houseUse: true, houseUseReason: 'Khách mời của giám đốc' }).expect(201)).body;
    expect(r.houseUse).toBe(true);
    expect(r.channel).toBe('Nội bộ');
    expect(r.rooms[0].ratePerNight).toBe('0');
    const log = await ctx.prisma.auditLog.findFirst({ where: { action: 'reservation.house_use', entityId: r.id } });
    expect(log?.after).toMatchObject({ reason: 'Khách mời của giám đốc', rooms: ['A701'] });
    const after = (await ctx.http().get(`/api/properties/${P}/dashboard?days=60`).expect(200)).body;
    expect(after.period.roomNights).toBe(before.period.roomNights);
    const prod = (await ctx.http().get(`/api/properties/${P}/production?from=${checkIn}&to=${checkOut}&by=roomType`).expect(200)).body;
    expect(JSON.stringify(prod)).not.toContain('Nội bộ');

    // đổi giá đặt phòng Nội bộ: không được khác 0
    await ctx.http().post(`/api/reservations/${r.id}/rate`).send({ reservationRoomId: (await ctx.prisma.reservationRoom.findFirstOrThrow({ where: { reservationId: r.id } })).id, ratePerNight: '100000' }).expect(400);
  });

  it('đặt phòng bán không chuyển vào phòng Nội bộ; loại phòng còn đặt phòng bán thì không chuyển sang Nội bộ được', async () => {
    const w = window(1);
    const free = (await ctx.http().get(`/api/properties/${P}/availability?from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body.roomTypes.find((t: { houseUse: boolean; available: number }) => !t.houseUse && t.available > 0);
    const r = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách bán' }, ...w, rooms: [{ roomId: free.rooms[0].id, ratePerNight: '1000000' }] }).expect(201)).body;
    const e = await ctx.http().post(`/api/reservations/${r.id}/move-room`).send({ reservationRoomId: r.rooms[0].id, roomId: nb.id }).expect(400);
    expect(e.body.message).toContain('Nội bộ');
    const c = await ctx.http().patch(`/api/room-types/${free.id}`).send({ isSellable: false }).expect(409);
    expect(c.body.message).toContain(r.code);
    // mở bán lại loại Nội bộ rồi chuyển lại: được và ghi nhật ký
    await ctx.http().patch(`/api/room-types/${typeId}`).send({ isSellable: true }).expect(200);
    await ctx.http().patch(`/api/room-types/${typeId}`).send({ isSellable: false }).expect(200); // đặt phòng Nội bộ không chặn
    expect(await ctx.prisma.auditLog.count({ where: { action: 'config.room_type.update', entityId: typeId } })).toBe(2);
  });
});
