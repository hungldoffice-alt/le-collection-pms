import { addDays } from '@lc/shared';
import { client, login, makeApp, room, window } from './helpers';

/** Vai trò VIEWER (trợ lý AI qua MCP): chỉ GET, đúng cơ sở, không đọc dữ liệu nhạy cảm. Bảng đến/đi theo ngày. */
describe('VIEWER chỉ xem và bảng đến/đi', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let ai: ReturnType<typeof client>;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  let w: { checkIn: string; checkOut: string };
  let resId: string;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'openclaw', fullName: 'Trợ lý OpenClaw', password: PW, roles: [{ role: 'VIEWER', propertyId: P }] }).expect(201);
    ai = client(ctx.app, await login(ctx.app, 'openclaw', PW));
    const r = await room(ctx.prisma, P, 'G01');
    w = window(3);
    const res = await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Trần Thị Mai', phone: '0909000111' }, ...w, adults: 2, children: 1, rooms: [{ roomId: r.id }] }).expect(201);
    resId = res.body.id;
    await ctx.prisma.guest.update({ where: { id: res.body.guestId }, data: { idNumber: '079123456789' } });
  });
  afterAll(async () => ctx.app.close());

  it('đọc được báo cáo của cơ sở mình, không đọc được cơ sở khác', async () => {
    await ai.get(`/api/properties/${P}/housekeeping`).expect(200);
    await ai.get(`/api/properties/${P}/events`).expect(200);
    await ai.get(`/api/properties/${P}/night-audits`).expect(200);
    await ai.get('/api/properties/LE_BOUTIQUE/housekeeping').expect(403);
  });

  it('mọi thao tác ghi bị chặn', async () => {
    await ai.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'X' }, ...w, rooms: [] }).expect(403);
    await ai.post(`/api/reservations/${resId}/cancel`).send({ reason: 'thử' }).expect(403);
    await ai.post(`/api/properties/${P}/night-audit`).send({}).expect((x) => expect([403, 404]).toContain(x.status));
    await ai.get('/api/users').expect(403);
  });

  it('không đọc được giấy tờ tuỳ thân, lưu trú công an, nhân sự', async () => {
    await ai.get(`/api/reservations/${resId}`).expect(403);
    await ai.get(`/api/reservations/${resId}/occupants`).expect(403);
    await ai.get(`/api/properties/${P}/residence?date=${w.checkIn}`).expect(403);
    await ai.get(`/api/properties/${P}/employees`).expect(403);
    // Sổ sách kế toán vẫn cần vai trò kế toán/quản lý
    await ai.get(`/api/accounting/trial-balance?from=2026-12-01&to=2026-12-31&propertyId=${P}`).expect(403);
  });

  it('bảng đến/đi: đến, ở lại, đi; chỉ họ tên khách', async () => {
    const arr = (await ai.get(`/api/properties/${P}/movements?date=${w.checkIn}`).expect(200)).body;
    expect(arr.summary).toMatchObject({ arrivals: 1, departures: 0, stayovers: 0, guestsTonight: 3 });
    expect(arr.arrivals[0]).toMatchObject({ guest: 'Trần Thị Mai', rooms: ['G01'], nights: 3, status: 'CONFIRMED' });
    expect(JSON.stringify(arr)).not.toContain('079123456789');
    expect(JSON.stringify(arr)).not.toContain('0909000111');
    const mid = (await ai.get(`/api/properties/${P}/movements?date=${addDays(w.checkIn, 1)}`).expect(200)).body;
    expect(mid.summary).toMatchObject({ arrivals: 0, stayovers: 1 });
    const out = (await ai.get(`/api/properties/${P}/movements?date=${w.checkOut}`).expect(200)).body;
    expect(out.summary).toMatchObject({ departures: 1, departuresCheckedOut: 0, guestsTonight: 0 });
    await ai.get(`/api/properties/${P}/movements?date=08-12-2026`).expect(400);
    const today = (await ai.get(`/api/properties/${P}/movements`).expect(200)).body;
    expect(today.date).toBe(today.businessDate);
  });
});
