import { client, login, makeApp, window } from './helpers';

type Item = { key: string; title: string; count: number; href: string; tone: string };

/** Khung ứng dụng: chuông việc cần làm theo vai trò, danh sách cơ sở mở cho mọi vai trò. */
describe('Inbox và danh sách cơ sở cho khung ứng dụng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  beforeAll(async () => {
    ctx = await makeApp();
    const a = ctx.http();
    await a.post('/api/users').send({ username: 'inbox.hk', fullName: 'Buồng phòng Garden', password: PW, roles: [{ role: 'HOUSEKEEPING', propertyId: P }] }).expect(201);
    await a.post('/api/users').send({ username: 'inbox.spa', fullName: 'Spa Harmony', password: PW, roles: [{ role: 'SPA', propertyId: 'LE_HARMONY' }] }).expect(201);
  });
  afterAll(async () => ctx.app.close());

  it('yêu cầu khách mới hiện trong chuông của buồng phòng, không lộ việc của lễ tân', async () => {
    const room = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P }, orderBy: { number: 'desc' } });
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Chuông' }, ...window(1), adults: 2, rooms: [{ roomId: room.id, ratePerNight: '1000000' }] }).expect(201)).body;
    await ctx.prisma.guestRequest.create({ data: { propertyId: P, roomId: room.id, reservationId: res.id, kind: 'HOUSEKEEPING', message: 'Thêm khăn tắm' } });
    const hk = client(ctx.app, await login(ctx.app, 'inbox.hk', PW));
    const r = (await hk.get(`/api/properties/${P}/inbox`).expect(200)).body as { businessDate: string; items: Item[] };
    expect(r.businessDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const req = r.items.find((i) => i.key === 'requests');
    expect(req?.count).toBeGreaterThanOrEqual(1);
    expect(req?.href).toBe(`/requests?property=${P}`);
    expect(r.items.map((i) => i.key)).not.toContain('arrivals');
    expect(r.items.map((i) => i.key)).not.toContain('purchase');
    // cơ sở khác: không có vai trò thì bị chặn
    await hk.get('/api/properties/LE_BOUTIQUE/inbox').expect(403);
  });

  it('quản trị thấy mọi nhóm việc; vai trò spa chỉ thấy cơ sở của mình', async () => {
    const r = (await ctx.http().get(`/api/properties/${P}/inbox`).expect(200)).body as { items: Item[] };
    expect(r.items.every((i) => i.count > 0)).toBe(true);
    const spa = client(ctx.app, await login(ctx.app, 'inbox.spa', PW));
    const props = (await spa.get('/api/properties').expect(200)).body as { id: string }[];
    // chỉ thấy cơ sở được phân, quản trị toàn chuỗi thấy đủ 5
    expect(props.map((p) => p.id)).toEqual(['LE_HARMONY']);
    const all = (await ctx.http().get('/api/properties').expect(200)).body as { id: string }[];
    expect(all.map((p) => p.id)).toEqual(expect.arrayContaining(['LE_BOUTIQUE', 'LE_GARDEN', 'LE_LODGE', 'LE_JARDIN', 'LE_HARMONY']));
    await ctx.http().get('/api/properties/KHONG_CO/inbox').expect(404);
  });
});
