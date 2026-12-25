import { addDays } from '@lc/shared';
import { makeApp } from './helpers';

type GridRoom = { id: string; number: string; kind: string; roomType: { id: string }; nights: { state: string }[] };

/** Đặt phòng mở rộng theo nghiệp vụ Smile: danh sách chờ, số huỷ và khôi phục, nhân bản, giờ đến/chuyến bay, khách ở chung. */
describe('Đặt phòng mở rộng', () => {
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
    return (g.rooms as GridRoom[]).filter((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE')).reverse();
  };

  it('danh sách chờ: không giữ phòng, báo phòng trống, xác nhận thì giữ phòng cùng hạng', async () => {
    const ci = addDays(bd, 170);
    const co = addDays(bd, 172);
    const [a] = await freeRooms(ci, co);
    const wl = (await ctx.http().post('/api/reservations/waitlist').send({ propertyId: P, guest: { fullName: 'Khách Chờ Phòng' }, checkIn: ci, checkOut: co, roomTypeId: a.roomType.id, rooms: 1 }).expect(201)).body;
    expect(wl.status).toBe('WAITLIST');
    expect(await ctx.prisma.roomNight.count({ where: { reservationRoom: { reservationId: wl.id } } })).toBe(0);
    expect(await ctx.prisma.folio.count({ where: { reservationId: wl.id } })).toBe(0);

    const list = (await ctx.http().get(`/api/properties/${P}/waitlist`).expect(200)).body as { id: string; canConfirm: boolean; available: number }[];
    expect(list.find((x) => x.id === wl.id)).toMatchObject({ canConfirm: true });
    let ov = (await ctx.http().get(`/api/reservations/${wl.id}/overview`).expect(200)).body;
    expect(ov).toMatchObject({ waitlist: { rooms: 1 }, actions: { confirmWaitlist: true, checkIn: false, copy: false } });

    // cần nhiều phòng hơn số còn trống thì không xác nhận được
    const big = (await ctx.http().post('/api/reservations/waitlist').send({ propertyId: P, guest: { fullName: 'Đoàn Chờ' }, checkIn: ci, checkOut: co, roomTypeId: a.roomType.id, rooms: 20 }).expect(201)).body;
    await ctx.http().post(`/api/reservations/${big.id}/confirm-waitlist`).send({}).expect(409);
    await ctx.http().post(`/api/reservations/${big.id}/cancel`).send({ reason: 'dọn dữ liệu thử' }).expect(201);

    await ctx.http().post(`/api/reservations/${wl.id}/confirm-waitlist`).send({}).expect(201);
    ov = (await ctx.http().get(`/api/reservations/${wl.id}/overview`).expect(200)).body;
    expect(ov.status).toBe('CONFIRMED');
    expect(ov.rooms).toHaveLength(1);
    expect(ov.rooms[0].nights).toHaveLength(2);
    expect(ov.folios).toHaveLength(1);
    await ctx.http().post(`/api/reservations/${wl.id}/cancel`).send({ reason: 'dọn dữ liệu thử' }).expect(201);
  });

  it('huỷ có số huỷ; khôi phục giữ lại đúng phòng cũ, phòng đã bị đặt thì báo 409', async () => {
    const ci = addDays(bd, 175);
    const co = addDays(bd, 177);
    const [a, b] = await freeRooms(ci, co);
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Huỷ Rồi Đặt Lại' }, checkIn: ci, checkOut: co, rooms: [{ roomId: a.id }], eta: '14:30', arrivalFlight: 'VN1233', pickup: true }).expect(201)).body;
    await ctx.http().post(`/api/reservations/${res.id}/cancel`).send({ reason: 'khách báo huỷ' }).expect(201);
    let ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov.cancelNo).toMatch(new RegExp(`^${res.code}-X[0-9A-F]{4}$`));
    expect(ov.cancelledBy).toBe('admin');
    expect(ov.arrival).toMatchObject({ eta: '14:30', arrivalFlight: 'VN1233', pickup: true, dropoff: false });
    expect(ov.actions).toMatchObject({ reinstate: true, cancel: false });

    await ctx.http().post(`/api/reservations/${res.id}/reinstate`).expect(201);
    ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov).toMatchObject({ status: 'CONFIRMED', cancelNo: null, cancelReason: null });
    expect(ov.rooms[0].nights).toHaveLength(2);

    // huỷ lần nữa, phòng bị khách khác đặt: không khôi phục được
    await ctx.http().post(`/api/reservations/${res.id}/cancel`).send({ reason: 'khách huỷ lần hai' }).expect(201);
    const other = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Lấy Phòng' }, checkIn: ci, checkOut: addDays(ci, 1), rooms: [{ roomId: a.id }] }).expect(201)).body;
    await ctx.http().post(`/api/reservations/${res.id}/reinstate`).expect(409);
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: res.id } })).status).toBe('CANCELLED');
    await ctx.http().post(`/api/reservations/${other.id}/cancel`).send({ reason: 'dọn dữ liệu thử' }).expect(201);

    // giờ đến, chuyến bay hiện trên bảng khách đến của ngày đó
    const kept = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Có Chuyến Bay' }, checkIn: ci, checkOut: co, rooms: [{ roomId: b.id }] }).expect(201)).body;
    await ctx.http().patch(`/api/reservations/${kept.id}`).send({ eta: '09:15', arrivalFlight: 'QH1521', pickup: true, etd: '12:00', dropoff: true }).expect(200);
    await ctx.http().patch(`/api/reservations/${kept.id}`).send({ eta: '9h' }).expect(400);
    const mv = (await ctx.http().get(`/api/properties/${P}/movements?date=${ci}`).expect(200)).body;
    expect(mv.arrivals.find((x: { id: string }) => x.id === kept.id)).toMatchObject({ eta: '09:15', arrivalFlight: 'QH1521', pickup: true, dropoff: true });
    await ctx.http().post(`/api/reservations/${kept.id}/cancel`).send({ reason: 'dọn dữ liệu thử' }).expect(201);
  });

  it('nhân bản sang ngày khác: cùng khách, cùng hạng, giá và giường phụ; ưu tiên đúng phòng cũ', async () => {
    const ci = addDays(bd, 180);
    const co = addDays(bd, 182);
    const [a] = await freeRooms(ci, addDays(co, 10));
    const src = (await ctx.http().post('/api/reservations').send({ propertyId: P, channel: 'Agoda', guest: { fullName: 'Khách Quay Lại' }, checkIn: ci, checkOut: co, rooms: [{ roomId: a.id, ratePerNight: '1500000', extraBeds: 1, extraBedRate: '250000' }], adults: 3 }).expect(201)).body;
    const ci2 = addDays(co, 5);
    const cp = (await ctx.http().post(`/api/reservations/${src.id}/copy`).send({ checkIn: ci2, checkOut: addDays(ci2, 3) }).expect(201)).body;
    expect(cp.id).not.toBe(src.id);
    expect(cp).toMatchObject({ guestId: src.guestId, copiedFromId: src.id, channel: 'Agoda', adults: 3, status: 'CONFIRMED' });
    expect(cp.rooms[0]).toMatchObject({ roomId: a.id, ratePerNight: '1500000', extraBeds: 1, extraBedRate: '250000' });
    expect(await ctx.prisma.roomNight.count({ where: { reservationRoom: { reservationId: cp.id } } })).toBe(3);
    for (const id of [src.id, cp.id]) await ctx.http().post(`/api/reservations/${id}/cancel`).send({ reason: 'dọn dữ liệu thử' }).expect(201);
  });

  it('khách ở chung có folio riêng; tách khi folio hết số dư', async () => {
    const [a] = await freeRooms(bd, addDays(bd, 2));
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, walkIn: true, guest: { fullName: 'Khách Chính Ở Chung' }, checkIn: bd, checkOut: addDays(bd, 2), rooms: [{ roomId: a.id }], adults: 1 }).expect(201)).body;
    const sh = (await ctx.http().post(`/api/reservations/${res.id}/sharers`).send({ fullName: 'Bạn Ở Cùng', nationality: 'kr' }).expect(201)).body;
    expect(sh.folioId).toBeTruthy();
    let ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov.adults).toBe(2);
    expect(ov.folios.map((f: { label: string }) => f.label)).toEqual(expect.arrayContaining(['Khách', 'Bạn Ở Cùng']));
    expect(ov.sharers).toEqual([expect.objectContaining({ fullName: 'Bạn Ở Cùng', nationality: 'KR', folioId: sh.folioId, room: a.number, leftAt: null })]);

    await ctx.http().post(`/api/folios/${sh.folioId}/charges`).send({ department: 'MINIBAR', gross: '90000', description: 'Nước ngọt' }).expect(201);
    await ctx.http().post(`/api/reservations/${res.id}/sharers/${sh.id}/break`).expect(409);
    await ctx.http().post(`/api/folios/${sh.folioId}/payments`).send({ method: 'CASH', amount: '90000' }).expect(201);
    await ctx.http().post(`/api/reservations/${res.id}/sharers/${sh.id}/break`).expect(201);
    await ctx.http().post(`/api/reservations/${res.id}/sharers/${sh.id}/break`).expect(409);
    ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov.adults).toBe(1);
    expect(ov.folios.find((f: { id: string }) => f.id === sh.folioId).status).toBe('CLOSED');
    expect(ov.sharers[0].leftAt).toBeTruthy();
    await ctx.http().post(`/api/reservations/${res.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
  });
});
