import { addDays } from '@lc/shared';
import { client, login, makeApp } from './helpers';

type GridRoom = { id: string; number: string; kind: string; roomType: { id: string; isSellable?: boolean }; nights: { state: string; reservation: { id: string; reservationRoomId?: string } | null }[] };

/** Kéo thả xếp phòng trên Lịch phòng: lưới trả dòng phòng, đổi phòng khách đang ở chỉ vào phòng sạch. */
describe('Lịch phòng: kéo thả đổi phòng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  let bd: string;
  let fo: ReturnType<typeof client>;
  let mg: ReturnType<typeof client>;

  beforeAll(async () => {
    ctx = await makeApp();
    const u = async (username: string, role: string) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId: P }] }).expect(201);
    await u('tcd.fo', 'FRONT_OFFICE');
    await u('tcd.mg', 'MANAGER');
    fo = client(ctx.app, await login(ctx.app, 'tcd.fo', PW));
    mg = client(ctx.app, await login(ctx.app, 'tcd.mg', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const freeRooms = async (from: string, to: string) => {
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${from}&to=${to}`).expect(200)).body;
    return (g.rooms as GridRoom[]).filter((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE')).reverse();
  };
  const setHk = (id: string, hkStatus: 'CLEAN' | 'DIRTY' | 'OUT_OF_ORDER' | 'INSPECTED') => ctx.prisma.room.update({ where: { id }, data: { hkStatus } });

  it('lưới có mã dòng phòng để kéo thả', async () => {
    const [a] = await freeRooms(addDays(bd, 3), addDays(bd, 5));
    const r = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Kéo Thả' }, checkIn: addDays(bd, 3), checkOut: addDays(bd, 5), rooms: [{ roomId: a.id }] }).expect(201)).body;
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${addDays(bd, 3)}&to=${addDays(bd, 5)}`).expect(200)).body;
    const row = (g.rooms as GridRoom[]).find((x) => x.id === a.id)!;
    expect(row.nights[0].reservation).toMatchObject({ id: r.id, reservationRoomId: r.rooms[0].id });
  });

  it('chưa nhận phòng: đổi sang phòng bẩn được (nhận phòng mới kiểm tra sạch)', async () => {
    const [a, b] = await freeRooms(addDays(bd, 6), addDays(bd, 8));
    const r = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Sắp Đến' }, checkIn: addDays(bd, 6), checkOut: addDays(bd, 8), rooms: [{ roomId: a.id }] }).expect(201)).body;
    await setHk(b.id, 'DIRTY');
    await fo.post(`/api/reservations/${r.id}/move-room`).send({ reservationRoomId: r.rooms[0].id, roomId: b.id, reason: 'Xếp lại trên Lịch phòng' }).expect(201);
    await setHk(b.id, 'CLEAN');
  });

  it('khách đang ở: chỉ chuyển vào phòng sạch; phòng bẩn cần quản lý ca ghi lý do; phòng hỏng thì không', async () => {
    const [a, b, c] = await freeRooms(bd, addDays(bd, 2));
    await setHk(a.id, 'CLEAN');
    const r = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Đang Ở' }, checkIn: bd, checkOut: addDays(bd, 2), rooms: [{ roomId: a.id }] }).expect(201)).body;
    await ctx.http().post(`/api/reservations/${r.id}/check-in`).send({}).expect(201);
    const rr = r.rooms[0].id;

    await setHk(b.id, 'DIRTY');
    const e = await fo.post(`/api/reservations/${r.id}/move-room`).send({ reservationRoomId: rr, roomId: b.id }).expect(409);
    expect(e.body.code).toBe('ROOM_NOT_CLEAN');
    await fo.post(`/api/reservations/${r.id}/move-room`).send({ reservationRoomId: rr, roomId: b.id, dirtyReason: 'Khách VIP cần phòng ngay' }).expect(403);
    await mg.post(`/api/reservations/${r.id}/move-room`).send({ reservationRoomId: rr, roomId: b.id, dirtyReason: 'gấp' }).expect(400);

    await setHk(c.id, 'OUT_OF_ORDER');
    await mg.post(`/api/reservations/${r.id}/move-room`).send({ reservationRoomId: rr, roomId: c.id, dirtyReason: 'Khách VIP cần phòng ngay' }).expect(409);
    await setHk(c.id, 'CLEAN');

    // không đổi gì khi bị chặn
    expect((await ctx.prisma.reservationRoom.findUniqueOrThrow({ where: { id: rr } })).roomId).toBe(a.id);

    await mg.post(`/api/reservations/${r.id}/move-room`).send({ reservationRoomId: rr, roomId: b.id, reason: 'Khách VIP cần phòng ngay', dirtyReason: 'Khách VIP cần phòng ngay' }).expect(201);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'reservation.move_room', entityId: r.id }, orderBy: { at: 'desc' } });
    expect(log.after).toMatchObject({ room: b.number, hkStatus: 'DIRTY', dirtyReason: 'Khách VIP cần phòng ngay' });

    // phòng sạch: lễ tân chuyển bình thường
    await fo.post(`/api/reservations/${r.id}/move-room`).send({ reservationRoomId: rr, roomId: c.id, reason: 'Xếp lại trên Lịch phòng' }).expect(201);
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: b.id } })).hkStatus).toBe('DIRTY');
  });
});
