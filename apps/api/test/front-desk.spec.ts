import { addDays } from '@lc/shared';
import { client, login, makeApp } from './helpers';

type GridRoom = { id: string; number: string; kind: string; roomType: { id: string }; nights: { state: string }[] };

/** Lễ tân: danh sách, sửa, đổi phòng, đổi ngày, không đến, khách vãng lai, phòng trống; Kinh doanh: danh mục nguồn, sản lượng. */
describe('Lễ tân và Kinh doanh', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  let bd: string;
  beforeAll(async () => {
    ctx = await makeApp();
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const freeRooms = async (from: string, to: string) => {
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${from}&to=${to}`).expect(200)).body;
    // lấy từ cuối danh sách: các test khác dùng cố định phòng số nhỏ (101, 102…)
    return (g.rooms as GridRoom[]).filter((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE')).reverse();
  };

  it('phòng trống theo hạng khớp lưới tồn phòng', async () => {
    const from = addDays(bd, 140);
    const to = addDays(bd, 142);
    const av = (await ctx.http().get(`/api/properties/${P}/availability?from=${from}&to=${to}`).expect(200)).body;
    const free = await freeRooms(from, to);
    const sum = av.roomTypes.reduce((a: number, t: { available: number }) => a + t.available, 0);
    expect(sum).toBeGreaterThanOrEqual(free.length);
    expect(av.roomTypes[0]).toHaveProperty('baseRate');
  });

  it('tạo, tìm, sửa, đổi phòng, đổi ngày rồi đánh dấu không đến', async () => {
    const ci = addDays(bd, 150);
    const co = addDays(bd, 152);
    const [a, b] = await freeRooms(ci, addDays(co, 3));
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, channel: 'Booking.com', guest: { fullName: 'Khách Lễ Tân Thử' }, checkIn: ci, checkOut: co, rooms: [{ roomId: a.id, ratePerNight: '1200000' }], specialRequest: 'Tầng cao' }).expect(201)).body;
    expect(res.segment).toBe('Retail'); // phân khúc mặc định của nguồn

    const list = (await ctx.http().get(`/api/properties/${P}/reservations?q=Lễ Tân Thử&dateField=arrival&from=${ci}&to=${ci}`).expect(200)).body;
    expect(list.total).toBe(1);
    expect(list.rows[0]).toMatchObject({ code: res.code, nights: 2, roomTotal: '2400000', adr: '1200000', channel: 'Booking.com' });
    const byRoom = (await ctx.http().get(`/api/properties/${P}/reservations?q=${a.number}&from=${ci}&to=${ci}`).expect(200)).body;
    expect(byRoom.rows.map((r: { id: string }) => r.id)).toContain(res.id);

    await ctx.http().patch(`/api/reservations/${res.id}`).send({ guest: { phone: '0900000000' }, adults: 3, segment: 'Corporate' }).expect(200);
    let ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov).toMatchObject({ adults: 3, segment: 'Corporate', specialRequest: 'Tầng cao', guest: { phone: '0900000000' } });
    expect(ov.actions).toMatchObject({ checkIn: false, cancel: true, noShow: false });

    // đổi phòng chưa nhận: chuyển toàn bộ đêm
    const rrId = ov.rooms[0].id;
    await ctx.http().post(`/api/reservations/${res.id}/move-room`).send({ reservationRoomId: rrId, roomId: b.id }).expect(201);
    ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov.rooms[0].number).toBe(b.number);
    expect(ov.rooms[0].nights.map((n: { room: string }) => n.room)).toEqual([b.number, b.number]);
    expect((await freeRooms(ci, co)).some((r) => r.id === a.id)).toBe(true);

    // gia hạn thêm 2 đêm, rồi rút còn 1 đêm và lùi ngày đến
    await ctx.http().post(`/api/reservations/${res.id}/change-dates`).send({ checkIn: ci, checkOut: addDays(co, 2) }).expect(201);
    expect(await ctx.prisma.roomNight.count({ where: { reservationRoomId: rrId } })).toBe(4);
    await ctx.http().post(`/api/reservations/${res.id}/change-dates`).send({ checkIn: addDays(ci, 1), checkOut: addDays(ci, 2) }).expect(201);
    const nights = await ctx.prisma.roomNight.findMany({ where: { reservationRoomId: rrId }, select: { night: true } });
    expect(nights.map((n) => n.night.toISOString().slice(0, 10))).toEqual([addDays(ci, 1)]);

    // phòng khác đã có khách thì gia hạn báo 409 và không đổi gì
    const blocker = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Chặn' }, checkIn: addDays(ci, 2), checkOut: addDays(ci, 3), rooms: [{ roomId: b.id }] }).expect(201)).body;
    await ctx.http().post(`/api/reservations/${res.id}/change-dates`).send({ checkIn: addDays(ci, 1), checkOut: addDays(ci, 3) }).expect(409);
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: res.id } })).checkOut.toISOString().slice(0, 10)).toBe(addDays(ci, 2));
    await ctx.http().post(`/api/reservations/${blocker.id}/cancel`).send({ reason: 'dọn dữ liệu thử' }).expect(201);

    // chưa tới ngày đến thì không đánh dấu không đến được
    await ctx.http().post(`/api/reservations/${res.id}/no-show`).send({}).expect(409);
    await ctx.http().post(`/api/reservations/${res.id}/cancel`).send({ reason: 'khách đổi kế hoạch' }).expect(201);
    ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov).toMatchObject({ status: 'CANCELLED', cancelReason: 'khách đổi kế hoạch' });
    await ctx.http().patch(`/api/reservations/${res.id}`).send({ note: 'x' }).expect(409);
  });

  it('khách vãng lai nhận phòng ngay; đang ở thì đổi phòng từ ngày kinh doanh và gia hạn', async () => {
    const free = await freeRooms(bd, addDays(bd, 4));
    const [a, b] = free;
    await ctx.http().post('/api/reservations').send({ propertyId: P, walkIn: true, channel: 'Walk-in', guest: { fullName: 'Khách Vãng Lai' }, checkIn: addDays(bd, 1), checkOut: addDays(bd, 2), rooms: [{ roomId: a.id }] }).expect(400);
    const w = (await ctx.http().post('/api/reservations').send({ propertyId: P, walkIn: true, channel: 'Walk-in', guest: { fullName: 'Khách Vãng Lai' }, checkIn: bd, checkOut: addDays(bd, 2), rooms: [{ roomId: a.id }] }).expect(201)).body;
    expect(w.status).toBe('CHECKED_IN');

    await ctx.prisma.room.update({ where: { id: b.id }, data: { hkStatus: 'CLEAN' } }); // khách đang ở chỉ vào phòng sạch
    await ctx.http().post(`/api/reservations/${w.id}/move-room`).send({ reservationRoomId: w.rooms[0].id, roomId: b.id, ratePerNight: '900000' }).expect(201);
    const ov = (await ctx.http().get(`/api/reservations/${w.id}/overview`).expect(200)).body;
    expect(ov.rooms[0]).toMatchObject({ number: b.number, ratePerNight: '900000' });
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: a.id } })).hkStatus).toBe('DIRTY');

    await ctx.http().post(`/api/reservations/${w.id}/change-dates`).send({ checkIn: addDays(bd, 1), checkOut: addDays(bd, 3) }).expect(409); // không đổi ngày đến khi đang ở
    await ctx.http().post(`/api/reservations/${w.id}/change-dates`).send({ checkIn: bd, checkOut: addDays(bd, 3) }).expect(201);
    expect(await ctx.prisma.roomNight.count({ where: { reservationRoomId: w.rooms[0].id } })).toBe(3);
    await ctx.http().post(`/api/reservations/${w.id}/no-show`).send({}).expect(409);
    // ngày đi phải sau ngày đến
    await ctx.http().post(`/api/reservations/${w.id}/change-dates`).send({ checkIn: bd, checkOut: bd }).expect(400);
  });

  it('danh mục nguồn và báo cáo sản lượng theo nguồn, phân khúc', async () => {
    const cat = (await ctx.http().get(`/api/properties/${P}/booking-catalog`).expect(200)).body;
    expect(cat.sources.map((s: { name: string }) => s.name)).toEqual(expect.arrayContaining(['DIRECT', 'Walk-in', 'Booking.com']));
    expect(cat.segments.map((s: { name: string }) => s.name)).toContain('Retail');
    await ctx.http().post(`/api/properties/${P}/booking-sources`).send({ name: 'Đối tác thử', kind: 'AGENT', defaultSegment: 'Không có' }).expect(409);
    await ctx.http().post(`/api/properties/${P}/booking-sources`).send({ name: 'Đối tác thử', kind: 'AGENT', defaultSegment: 'Wholesale' }).expect(201);

    const ci = addDays(bd, 160);
    const [r] = await freeRooms(ci, addDays(ci, 3));
    await ctx.http().post('/api/reservations').send({ propertyId: P, channel: 'Đối tác thử', guest: { fullName: 'Khách Sản Lượng' }, checkIn: ci, checkOut: addDays(ci, 3), rooms: [{ roomId: r.id, ratePerNight: '1000000' }] }).expect(201);
    const by = (await ctx.http().get(`/api/properties/${P}/production?from=${ci}&to=${addDays(ci, 3)}&by=source`).expect(200)).body;
    expect(by.rows.find((x: { key: string }) => x.key === 'Đối tác thử')).toMatchObject({ bookings: 1, roomNights: 3, revenue: '3000000', adr: '1000000', pickupNights: 3 });
    const seg = (await ctx.http().get(`/api/properties/${P}/production?from=${ci}&to=${addDays(ci, 3)}&by=segment`).expect(200)).body;
    expect(seg.rows.find((x: { key: string }) => x.key === 'Wholesale').roomNights).toBeGreaterThanOrEqual(3);

    await ctx.http().post('/api/users').send({ username: 'hk-fd', fullName: 'Buồng phòng', password: 'MatKhau@123', roles: [{ role: 'HOUSEKEEPING', propertyId: P }] }).expect(201);
    const hk = client(ctx.app, await login(ctx.app, 'hk-fd', 'MatKhau@123'));
    await hk.get(`/api/properties/${P}/reservations`).expect(403);
    await hk.get(`/api/properties/${P}/production?from=${ci}&to=${addDays(ci, 3)}`).expect(403);
  });
});
