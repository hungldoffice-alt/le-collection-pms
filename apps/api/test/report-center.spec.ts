import { ReportMailerService } from '../src/reports/report-mailer.service';
import { isDue, periodRange, ReportSchedulesService } from '../src/reports/report-schedules.service';
import { suggestStep } from '../src/reports/rms';
import { client, login, makeApp, window } from './helpers';

/** Trung tâm báo cáo: báo cáo quản lý, kinh doanh và email báo cáo nhanh */
describe('Trung tâm báo cáo', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  let w: { checkIn: string; checkOut: string };
  let resv: { id: string; code: string };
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
    resv = (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách báo cáo', nationality: 'FR' }, ...w, adults: 3, channel: 'Booking.com', rooms: two.map((r) => ({ roomId: r.id, ratePerNight: '2000000' })) }).expect(201)).body;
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
  it('lịch sử đổi giá và báo cáo kiểm soát (ghi đè giá, huỷ) lấy từ nhật ký thao tác', async () => {
    const a = ctx.http();
    const day = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const q = `propertyId=${P}&from=${day}&to=${day}`;
    // đổi giá theo ngày trên một bảng giá
    const rr = await ctx.prisma.reservationRoom.findFirst({ where: { reservationId: resv.id }, include: { room: true } });
    const plan = await ctx.prisma.ratePlan.findFirst({ where: { propertyId: P } });
    await a.put(`/api/rate-plans/${plan!.id}/daily-prices`).send({ roomTypeId: rr!.room.roomTypeId, from: w.checkIn, to: w.checkIn, price: '2500000' }).expect(200);
    const h = (await a.get(`/api/reports/rate-history?${q}`).expect(200)).body;
    expect(h.rows[0]).toMatchObject({ action: 'Đổi giá theo ngày', plan: plan!.code });
    expect(h.rows[0].detail).toContain('2.500.000');

    // ghi đè giá phòng của đặt phòng, kèm lý do
    await a.post(`/api/reservations/${resv.id}/rate`).send({ reservationRoomId: rr!.id, ratePerNight: '1500000', reason: 'Khách quen giảm giá' }).expect(201);
    const o = (await a.get(`/api/reports/control-overrides?${q}`).expect(200)).body;
    expect(o.rows[0]).toMatchObject({ action: 'Ghi đè giá phòng', ref: resv.code, who: 'Khách báo cáo', before: '2.000.000', after: '1.500.000', change: -25, reason: 'Khách quen giảm giá' });

    // huỷ đặt phòng: hiện trong Sửa, huỷ và hoàn tiền; mặc định kỳ là ngày kinh doanh
    await a.post(`/api/reservations/${resv.id}/cancel`).send({ reason: 'Khách đổi kế hoạch' }).expect(201);
    const v = (await a.get(`/api/reports/control-voids?${q}`).expect(200)).body;
    expect(v.rows[0]).toMatchObject({ action: 'Huỷ đặt phòng', ref: resv.code, reason: 'Khách đổi kế hoạch' });
    const d = (await a.get(`/api/reports/control-voids?propertyId=${P}`).expect(200)).body;
    expect(d.params.from).toBe(d.params.to);

    // lễ tân không xem được báo cáo kiểm soát
    const fo = client(ctx.app, await login(ctx.app, 'rc.fo', PW));
    await fo.get(`/api/reports/control-voids?${q}`).expect(403);
    await fo.get(`/api/reports/rate-history?${q}`).expect(403);
  });
  it('lịch gửi báo cáo theo người dùng: kỳ số liệu, đến hạn, gửi một lần mỗi ngày, mất quyền thì báo lỗi', async () => {
    expect(periodRange('PREV_DAY', '2027-03-10' as never)).toEqual({ from: '2027-03-09', to: '2027-03-09', date: '2027-03-09' });
    expect(periodRange('PREV_MONTH', '2027-03-10' as never)).toMatchObject({ from: '2027-02-01', to: '2027-02-28' });
    expect(periodRange('MONTH_TO_DATE', '2027-03-01' as never)).toMatchObject({ from: '2027-02-01', to: '2027-02-28' });
    // 2027-03-08 là thứ Hai; 08:30 giờ VN = 01:30 UTC
    const mon = new Date('2027-03-08T01:30:00Z');
    const base = { isActive: true, hour: 8, lastSentOn: null, weekday: null, monthDay: null };
    expect(isDue({ ...base, frequency: 'DAILY' }, mon)).toBe(true);
    expect(isDue({ ...base, frequency: 'DAILY', hour: 9 }, mon)).toBe(false);
    expect(isDue({ ...base, frequency: 'WEEKLY', weekday: 1 }, mon)).toBe(true);
    expect(isDue({ ...base, frequency: 'WEEKLY', weekday: 2 }, mon)).toBe(false);
    expect(isDue({ ...base, frequency: 'MONTHLY', monthDay: 31 }, new Date('2027-02-28T03:00:00Z'))).toBe(true);
    expect(isDue({ ...base, frequency: 'DAILY', lastSentOn: new Date('2027-03-08T00:00:00Z') }, mon)).toBe(false);

    const a = ctx.http();
    await a.post('/api/me/report-schedules').send({ reportKey: 'forecast', email: 'gm@example.com' }).expect(400); // thiếu cơ sở
    await a.post('/api/me/report-schedules').send({ reportKey: 'forecast', propertyId: P, email: 'sai' }).expect(400);
    const s = (await a.post('/api/me/report-schedules').send({ reportKey: 'forecast', propertyId: P, period: 'NEXT_30_DAYS', hour: 6, email: 'gm@example.com, ke.toan@example.com' }).expect(201)).body;
    expect((await a.get('/api/me/report-schedules').expect(200)).body[0]).toMatchObject({ id: s.id, title: 'Dự báo công suất', periodLabel: 'Hôm nay đến 30 ngày tới' });
    expect((await a.post(`/api/me/report-schedules/${s.id}/send`).expect(201)).body.ok).toBe(true);

    const svc = ctx.app.get(ReportSchedulesService);
    const sent: string[] = [];
    jest.spyOn(svc.email, 'send').mockImplementation(async (to: string) => { sent.push(to); return { ok: true }; });
    const now = new Date(Date.now());
    const first = await svc.tick(new Date(Math.max(now.getTime(), Date.parse(new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10) + 'T23:30:00Z') - 7 * 3600_000)));
    expect(first.sent).toBeGreaterThanOrEqual(1);
    expect(sent).toContain('gm@example.com, ke.toan@example.com');
    const again = await svc.tick(new Date(now.getTime() + 60_000));
    expect(again.sent).toBe(0); // một lần mỗi ngày

    // lễ tân không đặt được báo cáo không có quyền; không sửa / xoá được lịch của người khác
    const fo = client(ctx.app, await login(ctx.app, 'rc.fo', PW));
    await fo.post('/api/me/report-schedules').send({ reportKey: 'flash', email: 'fo@example.com' }).expect(400);
    await fo.delete(`/api/me/report-schedules/${s.id}`).expect(404);
    await a.patch(`/api/me/report-schedules/${s.id}`).send({ frequency: 'WEEKLY' }).expect(400);
    await a.patch(`/api/me/report-schedules/${s.id}`).send({ frequency: 'WEEKLY', weekday: 5 }).expect(200);
    await a.delete(`/api/me/report-schedules/${s.id}`).expect(200);
  });
  it('RMS: quy tắc gợi ý giá, báo cáo gợi ý giá và hiệu quả so cùng kỳ', async () => {
    expect(suggestStep(92, 0, 30)).toMatchObject({ pct: 20 });
    expect(suggestStep(70, 30, 30)).toMatchObject({ pct: 11 });
    expect(suggestStep(20, 0, 5)).toMatchObject({ pct: -10 });
    expect(suggestStep(35, 0, 10)).toMatchObject({ pct: -5 });
    expect(suggestStep(50, 0, 60)).toMatchObject({ pct: 0, reason: 'giữ giá' });

    const a = ctx.http();
    const r = (await a.get(`/api/reports/rate-suggestions?propertyId=${P}&from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    expect(r.rows.length).toBeGreaterThan(0);
    const row = r.rows[0];
    expect(row).toEqual(expect.objectContaining({ date: w.checkIn, type: expect.any(String), price: expect.any(String), suggested: expect.any(String), reason: expect.any(String) }));
    expect(Number(row.suggested) % 10_000 === 0 || row.suggested === row.price).toBe(true);
    await a.get(`/api/reports/rate-suggestions?propertyId=${P}&from=${w.checkIn}&to=2099-01-01`).expect(400);

    const p = (await a.get(`/api/reports/revenue-pace?propertyId=${P}&from=${w.checkIn}&to=${w.checkOut}`).expect(200)).body;
    expect(p.rows).toHaveLength(4);
    expect(p.rows[0]).toMatchObject({ kind: 'Trên sổ' });
    expect(p.totals.date).toBe('Cả kỳ');

    const fo = client(ctx.app, await login(ctx.app, 'rc.fo', PW));
    await fo.get(`/api/reports/rate-suggestions?propertyId=${P}`).expect(403);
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
