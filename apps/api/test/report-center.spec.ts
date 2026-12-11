import { ReportMailerService } from '../src/reports/report-mailer.service';
import { client, login, makeApp, window } from './helpers';

/** Trung tâm báo cáo: báo cáo quản lý, kinh doanh và email báo cáo nhanh */
describe('Trung tâm báo cáo', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  let w: { checkIn: string; checkOut: string };
  beforeAll(async () => {
    process.env.SMTP_URL = 'json';
    process.env.REPORT_EMAIL_TO = 'gm@example.com, ke.toan@example.com, sai-dia-chi';
    ctx = await makeApp();
    const a = ctx.http();
    await a.post('/api/users').send({ username: 'rc.fo', fullName: 'Lễ tân Garden', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    // một đặt phòng 3 đêm, 2 phòng cùng hạng, giá 2 triệu/đêm, khách Pháp
    const rooms = await ctx.prisma.room.findMany({ where: { propertyId: P, isActive: true, kind: 'STANDARD' }, orderBy: { number: 'asc' }, take: 8 });
    const type = rooms[0].roomTypeId;
    const two = rooms.filter((r) => r.roomTypeId === type).slice(0, 2);
    w = window(3);
    await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách báo cáo', nationality: 'FR' }, ...w, adults: 3, channel: 'Booking.com', rooms: two.map((r) => ({ roomId: r.id, ratePerNight: '2000000' })) }).expect(201);
  });
  afterAll(async () => {
    delete process.env.SMTP_URL;
    delete process.env.REPORT_EMAIL_TO;
    await ctx.app.close();
  });

  it('danh mục có báo cáo quản lý; lễ tân thấy dự báo nhưng không thấy báo cáo nhanh', async () => {
    const keys = (await ctx.http().get('/api/reports').expect(200)).body.map((d: { key: string }) => d.key);
    expect(keys).toEqual(expect.arrayContaining(['flash', 'forecast', 'production', 'room-type-production', 'nationality']));
    const fo = client(ctx.app, await login(ctx.app, 'rc.fo', PW));
    await fo.get(`/api/reports/forecast?propertyId=${P}`).expect(200);
    await fo.get(`/api/reports/flash?propertyId=${P}`).expect(403);
  });

  it('dự báo công suất, sản lượng theo nguồn, hạng phòng, quốc tịch', async () => {
    const a = ctx.http();
    const f = (await a.get(`/api/reports/forecast?propertyId=${P}&from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    expect(f.rows).toHaveLength(4);
    expect(f.rows[0]).toMatchObject({ date: w.checkIn, arrivals: 1 });
    expect(Number(f.rows[0].sold)).toBeGreaterThanOrEqual(2);
    expect(f.rows[3]).toMatchObject({ departures: 1 });
    expect(Number(f.rows[0].revenue)).toBeGreaterThanOrEqual(4_000_000);

    const p = (await a.get(`/api/reports/production?propertyId=${P}&from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    const bk = p.rows.find((r: { key: string }) => r.key === 'Booking.com');
    expect(bk).toMatchObject({ reservations: 1, nights: 6, revenue: '12000000', adr: '2000000' });

    const t = (await a.get(`/api/reports/room-type-production?propertyId=${P}&from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    expect(t.columns.map((c: { key: string }) => c.key)).toContain('occ');
    expect(t.totals.nights).toBeGreaterThanOrEqual(6);

    const n = (await a.get(`/api/reports/nationality?propertyId=${P}&from=${w.checkIn}&to=${w.checkIn}`).expect(200)).body;
    expect(n.rows.find((r: { nationality: string }) => r.nationality === 'FR')).toMatchObject({ reservations: 1, guests: 3, nights: 6 });

    await a.get(`/api/reports/forecast?propertyId=${P}&from=${w.checkIn}&to=2099-01-01`).expect(400);
    const x = await a.get(`/api/reports/forecast/xlsx?propertyId=${P}&from=${w.checkIn}&to=${w.checkOut}`).expect(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
  });

  it('báo cáo nhanh: mỗi cơ sở khách sạn một dòng, có công suất và tổng', async () => {
    const r = (await ctx.http().get(`/api/reports/flash?date=${w.checkIn}`).expect(200)).body;
    const hotels = await ctx.prisma.property.count({ where: { kind: { notIn: ['SPA', 'RESTAURANT'] }, status: { not: 'SETUP' } } });
    expect(r.rows).toHaveLength(hotels);
    const g = r.rows.find((x: { property: string }) => x.property.includes('Garden'));
    expect(g.sold).toBeGreaterThanOrEqual(2);
    expect(g.occ).toBeGreaterThan(0);
    expect(r.totals.rooms).toBe(r.rows.reduce((a: number, x: { rooms: number }) => a + x.rooms, 0));
  });

  it('email báo cáo nhanh: gửi tay, tự gửi đúng giờ và chỉ một lần mỗi ngày', async () => {
    const a = ctx.http();
    expect((await a.get('/api/reports/email/status').expect(200)).body).toMatchObject({ configured: true, recipients: 2, hour: 7 });
    const sent = (await a.post('/api/reports/flash/email').send({ date: '2026-01-15' }).expect(201)).body;
    expect(sent).toMatchObject({ ok: true, recipients: 2 });
    await a.post('/api/reports/flash/email').send({ date: '15/01/2026' }).expect(400);

    const mailer = ctx.app.get(ReportMailerService);
    // 05:00 giờ VN: chưa đến giờ
    expect(await mailer.tick(new Date('2027-03-10T22:00:00Z'))).toBeNull();
    // 08:00 giờ VN ngày 11/03 → gửi số liệu 10/03, lần sau không gửi lại
    expect(await mailer.tick(new Date('2027-03-11T01:00:00Z'))).toMatchObject({ ok: true });
    expect(await mailer.tick(new Date('2027-03-11T02:00:00Z'))).toBeNull();
    expect(await ctx.prisma.auditLog.count({ where: { action: 'report.email', entityId: '2027-03-10' } })).toBe(1);
    const fo = client(ctx.app, await login(ctx.app, 'rc.fo', PW));
    await fo.post('/api/reports/flash/email').send({}).expect(403);
  });

  it('số dư gộp: tiền cọc đang giữ, cân đối sổ khách khớp, lễ tân không thấy công nợ', async () => {
    const a = ctx.http();
    const r = (await a.get(`/api/properties/${P}/reservations?q=${encodeURIComponent('Khách báo cáo')}`).expect(200)).body.rows[0];
    const ov = (await a.get(`/api/reservations/${r.id}`).expect(200)).body;
    await a.post(`/api/folios/${ov.folios[0].id}/payments`).send({ method: 'CASH', amount: '1500000' }).expect(201);
    const s = (await a.get(`/api/reports/balances/summary?propertyId=${P}`).expect(200)).body;
    expect(s.deposits.count).toBeGreaterThanOrEqual(1);
    expect(BigInt(s.deposits.held)).toBeGreaterThanOrEqual(1500000n);
    const l = s.ledger;
    expect(BigInt(l.opening) + BigInt(l.charges) - BigInt(l.payments)).toBe(BigInt(l.closing));
    expect(BigInt(s.inHouse.balance) + BigInt(s.departed.balance) - BigInt(s.deposits.held) + BigInt(l.other)).toBe(BigInt(l.closing));
    expect(s.ar).not.toBeNull();
    const dep = (await a.get(`/api/reports/deposits?propertyId=${P}`).expect(200)).body;
    expect(dep.rows.some((x: { code: string; held: string }) => x.code === r.code && BigInt(x.held) === 1500000n)).toBe(true);
    await a.get(`/api/reports/guest-ledger?propertyId=${P}&from=${w.checkIn}&to=${w.checkOut}`).expect(200);
    const fo = client(ctx.app, await login(ctx.app, 'rc.fo', PW));
    const sf = (await fo.get(`/api/reports/balances/summary?propertyId=${P}`).expect(200)).body;
    expect(sf.ar).toBeNull();
    await fo.get('/api/reports/balances/summary?propertyId=LE_BOUTIQUE').expect(403);
    await fo.get(`/api/reports/guest-ledger?propertyId=${P}`).expect(403);
  });

  it('tổng quan có hoạt động hôm nay', async () => {
    const d = (await ctx.http().get(`/api/properties/${P}/dashboard`).expect(200)).body;
    expect(d.activity).toMatchObject({ waitlist: expect.any(Number), fullDays: expect.any(Number) });
    expect(d.activity.newBookings).toBeGreaterThanOrEqual(0);
  });
});
