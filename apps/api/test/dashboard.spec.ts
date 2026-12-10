import { addDays } from '@lc/shared';
import { makeApp } from './helpers';

/** Báo cáo tổng quan: công suất, ADR, nguồn khách tính từ đêm chiếm phòng; huỷ thì không còn tính. Lịch phòng trả thêm thông tin thanh booking. */
describe('Báo cáo tổng quan và lịch phòng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_LODGE';
  beforeAll(async () => (ctx = await makeApp()));
  afterAll(async () => ctx.app.close());

  it('đặt phòng làm tăng đêm phòng, doanh thu và nguồn khách; huỷ thì trả lại', async () => {
    const prop = await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } });
    const bd = prop.businessDate.toISOString().slice(0, 10);
    const checkIn = addDays(bd, 85);
    const checkOut = addDays(bd, 87);
    const grid = (await ctx.http().get(`/api/properties/${P}/grid?from=${checkIn}&to=${checkOut}`).expect(200)).body;
    const free = grid.rooms.find((r: { nights: { state: string }[] }) => r.nights.every((n) => n.state === 'FREE'));
    expect(free).toBeTruthy();

    const before = (await ctx.http().get(`/api/properties/${P}/dashboard?days=90`).expect(200)).body;
    const res = await ctx.http().post('/api/reservations').send({ propertyId: P, channel: 'Kênh thử báo cáo', guest: { fullName: 'Khách Báo Cáo' }, checkIn, checkOut, adults: 2, rooms: [{ roomId: free.id, ratePerNight: '1500000' }] }).expect(201);
    const after = (await ctx.http().get(`/api/properties/${P}/dashboard?days=90`).expect(200)).body;

    expect(after.period.roomNights - before.period.roomNights).toBe(2);
    expect(BigInt(after.period.revenue) - BigInt(before.period.revenue)).toBe(3_000_000n);
    expect(after.sources.find((s: { source: string }) => s.source === 'Kênh thử báo cáo')).toMatchObject({ roomNights: 2, revenue: '3000000' });
    const day = after.forecast.find((f: { date: string }) => f.date === checkIn);
    expect(day.occupied).toBeGreaterThanOrEqual(1);
    expect(day.occupancy).toBeCloseTo((day.occupied / day.available) * 100, 0);

    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${checkIn}&to=${checkOut}`).expect(200)).body;
    const night = g.rooms.find((r: { id: string }) => r.id === free.id).nights[0];
    expect(night.reservation).toMatchObject({ code: res.body.code, status: 'CONFIRMED', source: 'Kênh thử báo cáo', checkIn, checkOut, pax: 2, ratePerNight: '1500000' });

    await ctx.http().post(`/api/reservations/${res.body.id}/cancel`).send({ reason: 'thử báo cáo' }).expect(201);
    const back = (await ctx.http().get(`/api/properties/${P}/dashboard?days=90`).expect(200)).body;
    expect(back.period.roomNights).toBe(before.period.roomNights);
  });

  it('buồng phòng không xem được doanh thu', async () => {
    await ctx.http().post('/api/users').send({ username: 'hk-dash', fullName: 'Buồng phòng', password: 'MatKhau@123', roles: [{ role: 'HOUSEKEEPING', propertyId: P }] }).expect(201);
    const { login, client } = await import('./helpers');
    const hk = client(ctx.app, await login(ctx.app, 'hk-dash', 'MatKhau@123'));
    await hk.get(`/api/properties/${P}/dashboard`).expect(403);
  });
});
