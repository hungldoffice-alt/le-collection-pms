import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { flushShadow, registerShadow, unregisterShadow } from '../src/common/shadow-run';
import { LaborForecastService } from '../src/hr/labor-forecast.service';
import { client, login, makeApp } from './helpers';

const P = 'LE_LODGE';
const PW = 'MatKhau@123';

/** Gia cố đợt 27 (Phase 101–104): dự báo nhân sự, ARI so đối thủ, khung giá điện, chạy song song bộ tính mới */
describe('Gia cố đợt 27', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let bd: string;
  beforeAll(async () => {
    ctx = await makeApp();
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    await ctx.http().post('/api/users').send({ username: 'h27.st', fullName: 'h27.st', password: PW, roles: [{ role: 'STOREKEEPER', propertyId: P }] }).expect(201);
  });
  afterAll(async () => {
    delete process.env.SHADOW_RUN_ENGINES;
    await ctx.app.close();
  });

  const freeRoom = async (n: number) => (await ctx.prisma.room.findMany({ where: { propertyId: P, isActive: true, roomType: { isSellable: true }, kind: { not: 'WHOLE_VILLA' } }, orderBy: { number: 'asc' }, take: n + 1 }))[n];

  it('P101: số người cần theo khối lượng việc, lệch > 15% so với lịch phân ca tạo cảnh báo một lần', async () => {
    const a = ctx.http();
    const r1 = await freeRoom(0);
    const r2 = await freeRoom(1);
    await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách H27 A' }, checkIn: addDays(bd, 1), checkOut: addDays(bd, 3), adults: 2, rooms: [{ roomId: r1.id }] }).expect(201);
    await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách H27 B' }, checkIn: addDays(bd, 1), checkOut: addDays(bd, 2), rooms: [{ roomId: r2.id }] }).expect(201);
    const f = (await a.get(`/api/properties/${P}/labor-forecast?days=14`).expect(200)).body;
    expect(f.days).toHaveLength(14);
    const d1 = f.days.find((d: { date: string }) => d.date === addDays(bd, 1));
    expect(d1.load.arrivals).toBeGreaterThanOrEqual(2);
    const d2 = f.days.find((d: { date: string }) => d.date === addDays(bd, 2));
    expect(d2.load.departures).toBeGreaterThanOrEqual(1);
    expect(d2.load.stayovers).toBeGreaterThanOrEqual(1);
    const hk2 = d2.departments.find((x: { department: string }) => x.department === 'HK');
    expect(hk2.recommended).toBeGreaterThanOrEqual(1);
    // xếp 6 buồng phòng ngày đó: thừa người → cảnh báo
    const grade = await ctx.prisma.scGrade.findFirstOrThrow();
    const shift = await ctx.prisma.shift.create({ data: { code: 'H27S', propertyId: P, name: 'Ca sáng H27', startTime: '07:00', endTime: '15:00' } });
    for (let i = 0; i < 6; i++) {
      const e = await ctx.prisma.employee.create({ data: { code: `H27-HK${i}`, fullName: `Buồng phòng H27 ${i}`, propertyId: P, department: 'HK', position: 'Nhân viên', gradeId: grade.id, startDate: toDbDate('2020-01-01') } });
      await ctx.prisma.rosterEntry.create({ data: { employeeId: e.id, date: toDbDate(addDays(bd, 2)), kind: 'SHIFT', shiftId: shift.id } });
    }
    const f2 = (await a.get(`/api/properties/${P}/labor-forecast`).expect(200)).body;
    const hk = f2.days.find((d: { date: string }) => d.date === addDays(bd, 2)).departments.find((x: { department: string }) => x.department === 'HK');
    expect(hk).toMatchObject({ scheduled: 6, rostered: true, flagged: true });
    expect(hk.deviationPct).toBeGreaterThan(15);
    const svc = ctx.app.get(LaborForecastService);
    expect((await svc.scan(P)).created).toBeGreaterThanOrEqual(1);
    expect((await svc.scan(P)).created).toBe(0);
    const alerts = (await a.get(`/api/properties/${P}/hr-alerts`).expect(200)).body;
    expect(alerts.some((x: { kind: string }) => x.kind === 'LABOR_DEVIATION')).toBe(true);
  });

  it('P102: giá đối thủ theo đêm, ARI và cờ ngoài hành lang', async () => {
    const a = ctx.http();
    const r = await freeRoom(2);
    const night = addDays(bd, 5);
    await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách H27 C' }, checkIn: night, checkOut: addDays(night, 1), rooms: [{ roomId: r.id, ratePerNight: '1000000' }] }).expect(201);
    const c1 = (await a.post(`/api/properties/${P}/compset`).send({ name: 'Đối thủ A', reference: 'agoda: hotel-a' }).expect(201)).body;
    const c2 = (await a.post(`/api/properties/${P}/compset`).send({ name: 'Đối thủ B' }).expect(201)).body;
    await a.post(`/api/properties/${P}/compset`).send({ name: 'Đối thủ A' }).expect(409);
    await a.put(`/api/properties/${P}/compset/rates`).send({ rates: [{ compsetId: c1.id, stayDate: night, rate: '1500000' }, { compsetId: c2.id, stayDate: night, rate: '1700000' }] }).expect(200);
    // nhập lại giá mới nhất ghi đè
    await a.put(`/api/properties/${P}/compset/rates`).send({ rates: [{ compsetId: c2.id, stayDate: night, rate: '1500000' }], source: 'CSV' }).expect(200);
    const ari = (await a.get(`/api/properties/${P}/compset/ari?from=${night}&to=${addDays(night, 1)}`).expect(200)).body;
    const d = ari.days.find((x: { date: string }) => x.date === night);
    expect(d).toMatchObject({ compsetAvg: '1500000', compsetCount: 2, status: 'BELOW' });
    expect(d.ari).toBeCloseTo((Number(d.adr) / 1_500_000) * 100, 1);
    expect(ari.outside).toBeGreaterThanOrEqual(1);
    const other = await ctx.prisma.compsetProperty.create({ data: { propertyId: 'LE_BOUTIQUE', name: 'Đối thủ khác cơ sở' } });
    await a.put(`/api/properties/${P}/compset/rates`).send({ rates: [{ compsetId: other.id, stayDate: night, rate: '1000000' }] }).expect(400);
  });

  it('P103: mẻ chạy giờ cao điểm bị đánh dấu và báo; chạy khẩn cần quyền và lý do', async () => {
    const st = client(ctx.app, await login(ctx.app, 'h27.st', PW));
    // thứ Hai 14/12/2026, 17:00-19:00 giờ VN: 90 phút cao điểm
    const body = { plant: 'LAUNDRY', product: 'Ga giường', unit: 'kg', outputQty: '100', startedAt: '2026-12-14T10:00:00Z', endedAt: '2026-12-14T12:00:00Z' };
    const b = (await st.post(`/api/properties/${P}/production-batches`).send(body).expect(201)).body;
    expect(b).toMatchObject({ tariffWindow: 'PEAK', peakMinutes: 90, peakOverrideReason: null });
    expect(b.peakAlertedAt).toBeTruthy();
    await st.post(`/api/properties/${P}/production-batches`).send({ ...body, peakOverrideReason: 'Đoàn 40 khách đến sớm cần ga gấp' }).expect(403);
    const ok = (await ctx.http().post(`/api/properties/${P}/production-batches`).send({ ...body, peakOverrideReason: 'Đoàn 40 khách đến sớm cần ga gấp' }).expect(201)).body;
    expect(ok.peakAlertedAt).toBeNull();
    const night = (await st.post(`/api/properties/${P}/production-batches`).send({ ...body, startedAt: '2026-12-14T18:00:00Z', endedAt: '2026-12-14T21:00:00Z' }).expect(201)).body;
    expect(night.tariffWindow).toBe('OFF_PEAK'); // 01:00-04:00 giờ VN
    await st.post(`/api/properties/${P}/production-batches`).send({ ...body, startedAt: '2026-12-14T18:00:00Z', endedAt: '2026-12-14T21:00:00Z', peakOverrideReason: 'Không cần nhưng vẫn ghi lý do' }).expect(400);
    // công tơ 3 giá
    await ctx.http().post(`/api/properties/${P}/utility-readings`).send({ meter: 'ELECTRIC', readingDate: '2026-12-01', reading: '1000', tariffWindow: 'PEAK' }).then((r) => expect(r.status).toBeLessThan(300));
    await ctx.http().post(`/api/properties/${P}/utility-readings`).send({ meter: 'ELECTRIC', readingDate: '2026-12-10', reading: '1300', tariffWindow: 'PEAK' }).then((r) => expect(r.status).toBeLessThan(300));
    await ctx.http().post(`/api/properties/${P}/utility-readings`).send({ meter: 'WATER', readingDate: '2026-12-10', reading: '5', tariffWindow: 'PEAK' }).expect(400);
    const tou = (await ctx.http().get(`/api/properties/${P}/energy-tou?from=2026-11-15&to=2026-12-31`).expect(200)).body;
    expect(tou.electricity.find((x: { window: string }) => x.window === 'PEAK').usage).toBe('300');
    expect(tou.peakRuns.length).toBeGreaterThanOrEqual(2);
  });

  it('P104: bộ tính mới chạy song song, chỉ ghi chênh lệch, không đổi kết quả trả về', async () => {
    const a = ctx.http();
    registerShadow('pricing', (input) => {
      const x = input as { nights: string[] };
      return x.nights.map((night) => ({ night, rate: 1n, seasonal: false, yieldBp: 0, yieldRuleId: null }));
    });
    registerShadow('einvoice-lines', () => {
      throw new Error('bộ mới chưa xong');
    });
    process.env.SHADOW_RUN_ENGINES = 'pricing';
    const plan = await ctx.prisma.ratePlan.findFirst({ where: { propertyId: P, isActive: true } });
    const r = await freeRoom(0);
    expect(plan).toBeTruthy();
    {
      if (!plan) return;
      const res = (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách H27 D' }, checkIn: addDays(bd, 7), checkOut: addDays(bd, 8), ratePlanId: plan.id, rooms: [{ roomId: r.id }] }).expect(201)).body;
      await flushShadow();
      const diffs = (await a.get('/api/admin/shadow-runs?engine=pricing').expect(200)).body;
      expect(diffs.recent.length).toBeGreaterThanOrEqual(1);
      expect(diffs.recent[0].diffPaths.some((p: string) => p.endsWith('.rate'))).toBe(true);
      const nr = await ctx.prisma.reservationRoom.findFirstOrThrow({ where: { reservationId: res.id } });
      expect(nr.ratePerNight).not.toBe(1n); // kết quả thật không bị bộ mới thay
    }
    // engine không bật: không chạy
    const before = await ctx.prisma.shadowRunDiff.count({ where: { engine: 'einvoice-lines' } });
    const { shadowObserve } = await import('../src/common/shadow-run');
    shadowObserve('einvoice-lines', [], { lines: [] });
    await flushShadow();
    expect(await ctx.prisma.shadowRunDiff.count({ where: { engine: 'einvoice-lines' } })).toBe(before);
    process.env.SHADOW_RUN_ENGINES = '*';
    shadowObserve('einvoice-lines', [], { lines: [] });
    await flushShadow();
    const e = await ctx.prisma.shadowRunDiff.findFirstOrThrow({ where: { engine: 'einvoice-lines' }, orderBy: { id: 'desc' } });
    expect(e.error).toContain('bộ mới chưa xong');
    const sum = (await a.get('/api/admin/shadow-runs').expect(200)).body;
    expect(sum.engines.find((x: { engine: string }) => x.engine === 'einvoice-lines')).toMatchObject({ registered: true, enabled: true });
    unregisterShadow('pricing');
    unregisterShadow('einvoice-lines');
  });
});
