import { hashPassword } from '@lc/db';
import { RedisService } from '../src/redis/redis.service';
import { roomSegments } from '../src/reservations/front-desk.service';
import { client, makeApp, window } from './helpers';

/** Phase 9-12: đăng nhập sai bị chặn, /health, phòng trống cơ sở chị em, lý do thao tác tiền, ca thu ngân lễ tân, lịch sử khách. */
describe('Gia cố 9-12', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  beforeAll(async () => {
    ctx = await makeApp();
  });
  afterAll(async () => ctx.app.close());

  const newBooking = async (fullName: string) => {
    const w = window(2);
    const grid = (await ctx.http().get(`/api/properties/${P}/grid?from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    const free = grid.rooms.filter((r: { kind: string; nights: { state: string }[] }) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE')).reverse();
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName }, ...w, rooms: [{ roomId: free[0].id, ratePerNight: '1000000' }] }).expect(201)).body;
    const ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    return { res, ov, folioId: ov.folios[0].id as string };
  };

  it('P12: đăng nhập sai 5 lần thì bị chặn (429), quản trị gỡ chặn thì đăng nhập lại được', async () => {
    const username = `lockout.${Date.now()}`;
    const u = await ctx.prisma.user.create({ data: { username, fullName: 'Thử khoá', passwordHash: hashPassword('Dung@Matkhau1') } });
    const redis = ctx.app.get(RedisService);
    await redis.clear(`login:user:${username}`);
    const anon = ctx.anon();
    for (let i = 0; i < 5; i++) await anon.post('/api/auth/login').send({ username, password: 'sai-mat-khau' }).expect(401);
    // đúng mật khẩu vẫn bị chặn trong thời gian khoá
    const blocked = await anon.post('/api/auth/login').send({ username, password: 'Dung@Matkhau1' }).expect(429);
    expect(blocked.body.message).toContain('quá nhiều lần');
    const locked = await ctx.prisma.auditLog.findFirst({ where: { action: 'auth.login_locked', actor: username } });
    expect(locked).not.toBeNull();
    await ctx.http().post(`/api/users/${u.id}/unlock`).expect(201);
    await anon.post('/api/auth/login').send({ username, password: 'Dung@Matkhau1' }).expect(200);
    // đăng nhập đúng xoá bộ đếm
    expect((await redis.peek(`login:user:${username}`)).count).toBe(0);
  });

  it('P12: /api/health công khai, báo CSDL và Redis', async () => {
    const h = (await ctx.anon().get('/api/health').expect(200)).body;
    expect(h).toMatchObject({ status: 'ok', checks: { db: { ok: true }, redis: { ok: true } } });
    expect(h.uptimeSec).toBeGreaterThanOrEqual(0);
  });

  it('P9: lịch sử đổi phòng gom theo đoạn liên tiếp', () => {
    expect(roomSegments([
      { date: '2027-01-01', room: '101' },
      { date: '2027-01-02', room: '101' },
      { date: '2027-01-03', room: '202' },
    ])).toEqual([{ room: '101', from: '2027-01-01', to: '2027-01-03' }, { room: '202', from: '2027-01-03', to: '2027-01-04' }]);
  });

  it('P11: phòng trống cơ sở chị em chỉ trả số đếm, không trả số phòng', async () => {
    const w = window(1);
    const r = (await ctx.http().get(`/api/properties/${P}/sister-availability?from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    const ids = r.properties.map((p: { propertyId: string }) => p.propertyId);
    expect(ids).toContain('LE_GARDEN');
    expect(ids).not.toContain(P);
    expect(JSON.stringify(r)).not.toContain('"rooms"');
    expect(r.properties[0].roomTypes[0]).toHaveProperty('available');
  });

  it('P10b: huỷ dòng và hoàn tiền mặt cần lý do ≥ 10 ký tự, lý do được ghi nhật ký', async () => {
    const { folioId } = await newBooking('Khách Hoàn Tiền');
    const line = (await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'MINIBAR', gross: '50000', description: 'Nước suối' }).expect(201)).body;
    await ctx.http().post(`/api/folio-lines/${line.id}/void`).send({ reason: 'nhầm' }).expect(400);
    await ctx.http().post(`/api/folio-lines/${line.id}/void`).send({ reason: 'Ghi nhầm phòng, khách không dùng' }).expect(201);
    // hoàn tiền chỉ trong số folio đã thu (chính sách hoàn tiền 26/12/2026), nên thu trước
    await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'CASH', amount: '50000' }).expect(201);
    await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'CASH', amount: '-20000' }).expect(400);
    const p = (await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'CASH', amount: '-20000', reason: 'Hoàn tiền thừa khi khách đổi hạng phòng' }).expect(201)).body;
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'folio.refund', entityId: p.id } });
    expect((log.after as { reason?: string }).reason).toBe('Hoàn tiền thừa khi khách đổi hạng phòng');
    // từ 26/12/2026 hoàn bằng hình thức nào cũng bắt buộc lý do (trước đây chuyển khoản không cần)
    await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'BANK_TRANSFER', amount: '-1000' }).expect(400);
    await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'BANK_TRANSFER', amount: '-1000', reason: 'Hoàn phần chuyển khoản thừa' }).expect(201);
  });

  it('P10a: ca thu ngân lễ tân: chênh lệch phải ghi lý do, ca đã đóng không sửa được', async () => {
    const cur = (await ctx.http().get(`/api/properties/${P}/shifts/current`).expect(200)).body;
    if (cur?.id) await ctx.http().post(`/api/cashier-shifts/${cur.id}/close`).send({ countedCash: cur.expectedCash }).expect(201);
    const s = (await ctx.http().post(`/api/properties/${P}/shifts`).send({ openingFloat: '500000' }).expect(201)).body;
    expect(s.outletId).toBeNull();
    const { folioId } = await newBooking('Khách Ca Thu Ngân');
    await ctx.http().post(`/api/folios/${folioId}/payments`).send({ method: 'CASH', amount: '300000' }).expect(201);
    const now = (await ctx.http().get(`/api/properties/${P}/shifts/current`).expect(200)).body;
    expect(now.expectedCash).toBe('800000');
    await ctx.http().post(`/api/cashier-shifts/${s.id}/close`).send({ countedCash: '790000' }).expect(400);
    const closed = (await ctx.http().post(`/api/cashier-shifts/${s.id}/close`).send({ countedCash: '790000', note: 'Thiếu 10.000 do trả lại tiền lẻ nhầm' }).expect(201)).body;
    expect(closed.variance).toBe('-10000');
    await expect(ctx.prisma.cashierShift.update({ where: { id: s.id }, data: { countedCash: 800000n } })).rejects.toThrow(/SHIFT_CLOSED/);
    await expect(ctx.prisma.cashierShift.delete({ where: { id: s.id } })).rejects.toThrow(/SHIFT_CLOSED/);
  });

  it('P11a: đặt phòng hiện lịch sử khách toàn chuỗi (số tổng hợp)', async () => {
    const { ov } = await newBooking('Khách Mới Lịch Sử');
    expect(ov.guest.history).toMatchObject({ stays: 0, nights: 0, lifetimeSpend: '0', lastStay: null });
  });

  it('P12: webhook bị giới hạn theo IP', async () => {
    const redis = ctx.app.get(RedisService);
    process.env.WEBHOOK_RATE_LIMIT = '2';
    await redis.clear('webhook:::ffff:127.0.0.1', 'webhook:127.0.0.1', 'webhook:::1');
    const anon = client(ctx.app);
    const codes: number[] = [];
    for (let i = 0; i < 3; i++) codes.push((await anon.post('/api/webhooks/casso').send({})).status);
    expect(codes[2]).toBe(429);
    delete process.env.WEBHOOK_RATE_LIMIT;
    await redis.clear('webhook:::ffff:127.0.0.1', 'webhook:127.0.0.1', 'webhook:::1');
  });
});
