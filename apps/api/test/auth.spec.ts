import { io } from 'socket.io-client';
import { client, login, makeApp, room, window } from './helpers';

describe('Đăng nhập và phân quyền theo cơ sở', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let fo: ReturnType<typeof client>;
  let acc: ReturnType<typeof client>;
  let hk: ReturnType<typeof client>;
  let foToken: string;
  const PW = 'MatKhau@123';

  beforeAll(async () => {
    ctx = await makeApp();
    const mk = (username: string, roles: object[]) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201);
    await mk('le.tan.btq', [{ role: 'FRONT_OFFICE', propertyId: 'LE_BOUTIQUE' }]);
    await mk('ke.toan', [{ role: 'ACCOUNTANT' }]);
    await mk('buong.btq', [{ role: 'HOUSEKEEPING', propertyId: 'LE_BOUTIQUE' }]);
    foToken = await login(ctx.app, 'le.tan.btq', PW);
    fo = client(ctx.app, foToken);
    acc = client(ctx.app, await login(ctx.app, 'ke.toan', PW));
    hk = client(ctx.app, await login(ctx.app, 'buong.btq', PW));
  });
  afterAll(async () => ctx.app.close());

  it('chưa đăng nhập hoặc token sai thì 401; webhook và trang QR vẫn công khai', async () => {
    await ctx.anon().get('/api/properties').expect(401);
    await client(ctx.app, 'abc.def.ghi').get('/api/properties').expect(401);
    await ctx.anon().post('/api/webhooks/sepay').send({}).expect((r) => expect([401, 503]).toContain(r.status));
    await ctx.anon().get('/api/payment-requests/LCZZZZZZZZ').expect(404);
  });

  it('sai mật khẩu bị từ chối và ghi nhật ký', async () => {
    await ctx.anon().post('/api/auth/login').send({ username: 'le.tan.btq', password: 'sai-mat-khau' }).expect(401);
    await ctx.anon().post('/api/auth/login').send({ username: 'khong-ton-tai', password: 'x' }).expect(401);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'auth.login_failed', actor: 'le.tan.btq' } })).toBeGreaterThan(0);
    const me = await fo.get('/api/auth/me').expect(200);
    expect(me.body).toMatchObject({ username: 'le.tan.btq', roles: [{ role: 'FRONT_OFFICE', propertyId: 'LE_BOUTIQUE' }] });
  });

  it('lễ tân chỉ thao tác ở cơ sở của mình; nhật ký ghi đúng người làm', async () => {
    const b = await room(ctx.prisma, 'LE_BOUTIQUE', '203');
    const g = await room(ctx.prisma, 'LE_GARDEN', 'B02');
    const res = await fo.post('/api/reservations').send({ propertyId: 'LE_BOUTIQUE', guest: { fullName: 'Khách A' }, ...window(1), rooms: [{ roomId: b.id }] }).expect(201);
    await fo.post('/api/reservations').send({ propertyId: 'LE_GARDEN', guest: { fullName: 'Khách B' }, ...window(1), rooms: [{ roomId: g.id }] }).expect(403);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'reservation.create', entityId: res.body.id } });
    expect(log.actor).toBe('le.tan.btq');

    const other = await ctx.http().post('/api/reservations').send({ propertyId: 'LE_GARDEN', guest: { fullName: 'Khách C' }, ...window(1), rooms: [{ roomId: g.id }] }).expect(201);
    await fo.get(`/api/reservations/${other.body.id}`).expect(403);
    await fo.get(`/api/folios/${other.body.folios[0].id}`).expect(403);
    await fo.get('/api/properties/LE_GARDEN/grid?from=2026-12-08&to=2026-12-10').expect(403);
    await fo.get('/api/properties/LE_BOUTIQUE/grid?from=2026-12-08&to=2026-12-10').expect(200);

    const line = await fo.post(`/api/folios/${res.body.folios[0].id}/charges`).send({ department: 'MINIBAR', gross: '113400', description: 'Minibar' }).expect(201);
    await fo.post(`/api/folio-lines/${line.body.id}/rebate`).send({ reason: 'Thử giảm trừ' }).expect(403); // giảm trừ cần kế toán/quản lý
    await acc.post(`/api/folio-lines/${line.body.id}/rebate`).send({ reason: 'Kế toán duyệt' }).expect(201);
    await fo.get('/api/users').expect(403);
    await fo.get('/api/bank-transactions').expect(403);
    await acc.get('/api/bank-transactions').expect(200);
  });

  it('kế toán không đặt phòng; buồng phòng chỉ xem sơ đồ phòng', async () => {
    const b = await room(ctx.prisma, 'LE_BOUTIQUE', '202');
    await acc.post('/api/reservations').send({ propertyId: 'LE_BOUTIQUE', guest: { fullName: 'X' }, ...window(1), rooms: [{ roomId: b.id }] }).expect(403);
    await hk.get('/api/properties/LE_BOUTIQUE/grid?from=2026-12-08&to=2026-12-10').expect(200);
    await hk.post('/api/reservations').send({ propertyId: 'LE_BOUTIQUE', guest: { fullName: 'X' }, ...window(1), rooms: [{ roomId: b.id }] }).expect(403);
    await hk.post('/api/properties/LE_BOUTIQUE/night-audit').send({}).expect(403);
  });

  it('quản trị khoá tài khoản thì token cũ hết hiệu lực; trùng tên đăng nhập bị chặn', async () => {
    await ctx.http().post('/api/users').send({ username: 'le.tan.btq', fullName: 'Trùng', password: PW, roles: [{ role: 'FRONT_OFFICE' }] }).expect(409);
    const tmp = await ctx.http().post('/api/users').send({ username: 'tam.thoi', fullName: 'Tạm', password: PW, roles: [{ role: 'MANAGER', propertyId: 'LE_LODGE' }] }).expect(201);
    const c = client(ctx.app, await login(ctx.app, 'tam.thoi', PW));
    await c.get('/api/properties').expect(200);
    await ctx.http().patch(`/api/users/${tmp.body.id}`).send({ isActive: false }).expect(200);
    await c.get('/api/properties').expect(401);
    await ctx.http().post('/api/users').send({ username: 'x1', fullName: 'X', password: PW, roles: [{ role: 'MANAGER', propertyId: 'KHONG_CO' }] }).expect(400);
  });

  it('đổi mật khẩu', async () => {
    await fo.post('/api/auth/change-password').send({ currentPassword: 'sai', newPassword: 'MatKhauMoi@1' }).expect(401);
    await fo.post('/api/auth/change-password').send({ currentPassword: PW, newPassword: 'MatKhauMoi@1' }).expect(200);
    await ctx.anon().post('/api/auth/login').send({ username: 'le.tan.btq', password: PW }).expect(401);
    await login(ctx.app, 'le.tan.btq', 'MatKhauMoi@1');
  });

  it('WebSocket: phòng folio cần token và đúng cơ sở', async () => {
    await ctx.app.listen(0);
    const port = (ctx.app.getHttpServer().address() as { port: number }).port;
    const g = await room(ctx.prisma, 'LE_GARDEN', 'B01');
    const res = await ctx.http().post('/api/reservations').send({ propertyId: 'LE_GARDEN', guest: { fullName: 'Khách D' }, ...window(1), rooms: [{ roomId: g.id }] }).expect(201);
    const room1 = `folio:${res.body.folios[0].id}`;
    const tryJoin = async (token?: string) => {
      const s = io(`http://127.0.0.1:${port}/realtime`, { transports: ['websocket'], auth: token ? { token } : {} });
      try {
        return (await s.timeout(5000).emitWithAck('subscribe', { rooms: [room1, 'pay:LCABCDEFGH'] })).joined as string[];
      } finally {
        s.close();
      }
    };
    expect(await tryJoin()).toEqual(['pay:LCABCDEFGH']);
    expect(await tryJoin(foToken)).toEqual(['pay:LCABCDEFGH']); // lễ tân Boutique không xem folio Garden
    expect(await tryJoin(ctx.adminToken)).toEqual([room1, 'pay:LCABCDEFGH']);
  });
});
