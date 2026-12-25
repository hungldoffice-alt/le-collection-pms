import { addDays } from '@lc/shared';
import { client, login, makeApp } from './helpers';

/** Cấu hình hạng phòng, phòng và nhật ký hệ thống */
describe('Cấu hình phòng và nhật ký hệ thống', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_LODGE';
  const PW = 'MatKhau@123';
  beforeAll(async () => {
    ctx = await makeApp();
    const a = ctx.http();
    await a.post('/api/users').send({ username: 'cfg.gm', fullName: 'Quản lý Lodge', password: PW, roles: [{ role: 'MANAGER', propertyId: P }] }).expect(201);
    await a.post('/api/users').send({ username: 'cfg.fo', fullName: 'Lễ tân Lodge', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
  });
  afterAll(async () => ctx.app.close());

  it('tạo hạng phòng và phòng, sửa giá, ngừng dùng phòng; mọi thay đổi có nhật ký', async () => {
    const a = ctx.http();
    const code = `T${Date.now() % 100000}`;
    const t = (await a.post(`/api/properties/${P}/room-types`).send({ code, name: 'Lều thử', maxAdults: 2, baseRate: '1500000' }).expect(201)).body;
    await a.post(`/api/properties/${P}/room-types`).send({ code, name: 'Trùng', maxAdults: 2, baseRate: '1' }).expect(409);
    await a.patch(`/api/room-types/${t.id}`).send({ baseRate: '1800000' }).expect(200);
    const num = `X${Date.now() % 10000}`;
    const r = (await a.post(`/api/properties/${P}/rooms`).send({ number: num, roomTypeId: t.id }).expect(201)).body;
    const cfg = (await a.get(`/api/properties/${P}/config/rooms`).expect(200)).body;
    const mine = cfg.roomTypes.find((x: { id: string }) => x.id === t.id);
    expect(mine).toMatchObject({ baseRate: '1800000', rooms: [{ id: r.id, number: num, isActive: true }] });
    // hạng phòng của cơ sở khác không gán được
    const other = await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: 'LE_BOUTIQUE' } });
    await a.patch(`/api/rooms/${r.id}`).send({ roomTypeId: other.id }).expect(400);

    // phòng có đặt phòng tương lai thì không ngừng dùng được
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    const res = (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách cấu hình' }, checkIn: addDays(bd, 40), checkOut: addDays(bd, 41), adults: 1, rooms: [{ roomId: r.id, ratePerNight: '1800000' }] }).expect(201)).body;
    await a.patch(`/api/rooms/${r.id}`).send({ isActive: false }).expect(409);
    await a.post(`/api/reservations/${res.id}/cancel`).send({ reason: 'thử cấu hình' }).expect(201);
    await a.patch(`/api/rooms/${r.id}`).send({ isActive: false }).expect(200);

    const logs = (await a.get(`/api/audit-logs?propertyId=${P}&action=config.`).expect(200)).body;
    const actions = logs.rows.map((l: { action: string }) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['config.room_type.create', 'config.room_type.update', 'config.room.create', 'config.room.update']));
    const upd = logs.rows.find((l: { action: string; entityId: string }) => l.action === 'config.room_type.update' && l.entityId === t.id);
    expect(upd.before.baseRate).toBe('1500000');
    expect(upd.after.baseRate).toBe('1800000');
    // trẻ em tối đa: chưa khai báo = null; ghi, bỏ khai báo, chặn số sai
    const kids = async () => (await ctx.prisma.roomType.findUniqueOrThrow({ where: { id: t.id } })).maxChildren;
    expect(await kids()).toBeNull();
    await a.patch(`/api/room-types/${t.id}`).send({ maxChildren: 21 }).expect(400);
    await a.patch(`/api/room-types/${t.id}`).send({ maxChildren: null }).expect(200);
    expect(await kids()).toBeNull();
    await a.patch(`/api/room-types/${t.id}`).send({ maxChildren: 2 }).expect(200);
    expect(await kids()).toBe(2);
  });

  it('quản lý một cơ sở chỉ xem nhật ký cơ sở mình; lễ tân không sửa cấu hình', async () => {
    const gm = client(ctx.app, await login(ctx.app, 'cfg.gm', PW));
    const r = (await gm.get('/api/audit-logs').expect(200)).body;
    expect(r.rows.every((l: { propertyId: string | null }) => l.propertyId === P)).toBe(true);
    await gm.get('/api/audit-logs?propertyId=LE_BOUTIQUE').expect(403);
    const small = (await gm.get('/api/audit-logs?size=10').expect(200)).body;
    expect(small.size).toBe(10);
    expect(small.rows.length).toBeLessThanOrEqual(10);
    expect(r.size).toBe(50);
    await gm.get('/api/audit-logs?size=5').expect(400);
    const fo = client(ctx.app, await login(ctx.app, 'cfg.fo', PW));
    await fo.get('/api/audit-logs').expect(403);
    await fo.post(`/api/properties/${P}/room-types`).send({ code: 'NOPE', name: 'Không', maxAdults: 2, baseRate: '1' }).expect(403);
  });
});
