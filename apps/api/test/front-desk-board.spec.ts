import { addDays, toDbDate } from '@lc/shared';
import { RealtimeGateway } from '../src/realtime/realtime.gateway';
import { client, login, makeApp } from './helpers';

/** Quầy lễ tân: thứ tự theo giờ đến, số còn nợ của khách đi, báo buồng phòng dọn gấp */
describe('Quầy lễ tân: bảng khách trong ngày', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  let bd: string;
  let fo: ReturnType<typeof client>;
  let hk: ReturnType<typeof client>;
  let rooms: { id: string; number: string }[];
  const book = async (i: number, name: string, extra: Record<string, unknown> = {}) =>
    (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: name }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: rooms[i].id, ratePerNight: '1000000' }], ...extra }).expect(201)).body as { id: string };
  const setEta = (id: string, eta: string) => ctx.prisma.reservation.update({ where: { id }, data: { eta } });

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'fdb.fo', fullName: 'Lễ tân Garden', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'fdb.hk', fullName: 'Buồng phòng Garden', password: PW, roles: [{ role: 'HOUSEKEEPING', propertyId: P }] }).expect(201);
    fo = client(ctx.app, await login(ctx.app, 'fdb.fo', PW));
    hk = client(ctx.app, await login(ctx.app, 'fdb.hk', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    rooms = (await ctx.prisma.room.findMany({ where: { propertyId: P, isActive: true, kind: { not: 'WHOLE_VILLA' }, nights: { none: { night: toDbDate(bd) } } }, orderBy: { number: 'asc' }, take: 6 })).map((r) => ({ id: r.id, number: r.number }));
    await ctx.prisma.room.updateMany({ where: { id: { in: rooms.map((r) => r.id) } }, data: { hkStatus: 'CLEAN' } });
  });
  afterAll(async () => ctx.app.close());

  it('khách đến xếp theo giờ báo, chưa báo giờ xếp sau, đã nhận phòng xuống cuối', async () => {
    const late = await book(0, 'Đến muộn');
    const none = await book(1, 'Chưa báo giờ');
    const early = await book(2, 'Đến sớm');
    const inHouse = await book(3, 'Đã nhận phòng');
    await setEta(late.id, '22:40');
    await setEta(early.id, '13:15');
    await setEta(inHouse.id, '08:00');
    await fo.post(`/api/reservations/${inHouse.id}/check-in`).send({}).expect(201);
    const mine = [late.id, none.id, early.id, inHouse.id];
    const got = (await fo.get(`/api/properties/${P}/movements`).expect(200)).body.arrivals.map((x: { id: string }) => x.id).filter((id: string) => mine.includes(id));
    expect(got).toEqual([early.id, late.id, none.id, inHouse.id]);

    // số còn nợ chỉ có ở khách đi đang ở, chỉ vai trò có việc thu tiền thấy
    const folio = await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: inHouse.id } });
    await fo.post(`/api/folios/${folio.id}/charges`).send({ department: 'MINIBAR', description: 'Bia', gross: '60000' }).expect(201);
    const day = addDays(bd, 1);
    const find = (b: { departures: { id: string; balance?: string }[] }, id: string) => b.departures.find((x) => x.id === id)!;
    const mv = (await fo.get(`/api/properties/${P}/movements?date=${day}`).expect(200)).body;
    expect(find(mv, inHouse.id).balance).toBe('60000');
    expect(find(mv, early.id)).not.toHaveProperty('balance');
    const seen = await hk.get(`/api/properties/${P}/movements?date=${day}`);
    if (seen.status === 200) expect(find(seen.body, inHouse.id)).not.toHaveProperty('balance');
    else expect(seen.status).toBe(403);
  });

  it('báo dọn gấp: buồng phòng nhận sự kiện, phòng lên đầu hàng đợi; báo lại không reo hai lần; phòng sạch thì hết dấu', async () => {
    const vip = await book(4, 'Khách nhận sớm');
    const res = await book(5, 'Khách cần phòng gấp');
    await ctx.prisma.reservation.update({ where: { id: vip.id }, data: { earlyCheckIn: true, eta: '09:00' } });
    await fo.post(`/api/reservations/${res.id}/rush-clean`).expect(409); // phòng đang sạch
    await ctx.prisma.room.updateMany({ where: { id: { in: [rooms[4].id, rooms[5].id] } }, data: { hkStatus: 'DIRTY' } });
    const order = async () => (await hk.get(`/api/properties/${P}/housekeeping`).expect(200)).body.rooms.filter((r: { id: string }) => [rooms[4].id, rooms[5].id].includes(r.id)) as { id: string; rush: boolean }[];
    expect((await order()).map((r) => r.id)).toEqual([rooms[4].id, rooms[5].id]);

    const hkUser = await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'fdb.hk' } });
    // chưa giao cho ai: người dọn vẫn thấy trong "Phòng của tôi"
    const mineIds = async () => (await hk.get(`/api/properties/${P}/housekeeping?mine=1`).expect(200)).body.rooms.map((r: { id: string }) => r.id);
    await ctx.prisma.reservationRoom.updateMany({ where: { reservationId: res.id }, data: { rushRequestedAt: new Date() } });
    expect(await mineIds()).toEqual([rooms[5].id]);
    await ctx.prisma.reservationRoom.updateMany({ where: { reservationId: res.id }, data: { rushRequestedAt: null } });
    expect(await mineIds()).toEqual([]);
    await ctx.prisma.hkAssignment.create({ data: { propertyId: P, businessDate: toDbDate(bd), roomId: rooms[5].id, userId: hkUser.id } });
    const emit = jest.spyOn(ctx.app.get(RealtimeGateway), 'emit');
    const events = () => emit.mock.calls.filter((c) => c[1] === 'RUSH_CLEAN_REQUEST');
    await hk.post(`/api/reservations/${res.id}/rush-clean`).expect(403);
    expect((await fo.post(`/api/reservations/${res.id}/rush-clean`).expect(201)).body).toMatchObject({ requested: 1, rooms: [rooms[5].number], alreadyRequested: false });
    expect(events()[0][0]).toEqual(expect.arrayContaining([`property:${P}`, `user:${hkUser.id}`]));
    expect((await fo.post(`/api/reservations/${res.id}/rush-clean`).expect(201)).body).toMatchObject({ requested: 0, alreadyRequested: true });
    expect(events()).toHaveLength(1);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'room.rush_clean_request', entityId: res.id } })).toBe(1);
    expect(await order()).toMatchObject([{ id: rooms[5].id, rush: true }, { id: rooms[4].id, rush: false }]);

    await hk.post(`/api/rooms/${rooms[5].id}/hk-status`).send({ status: 'CLEANING' }).expect(201);
    await hk.post(`/api/rooms/${rooms[5].id}/hk-status`).send({ status: 'CLEAN' }).expect(201);
    const arr = (await fo.get(`/api/properties/${P}/movements`).expect(200)).body.arrivals.find((x: { id: string }) => x.id === res.id);
    expect(arr.roomStatus[0]).toMatchObject({ ready: true, rushRequestedAt: null });
    await fo.post(`/api/reservations/${res.id}/check-in`).send({}).expect(201);
    await fo.post(`/api/reservations/${res.id}/rush-clean`).expect(409); // đã nhận phòng
  });
});
