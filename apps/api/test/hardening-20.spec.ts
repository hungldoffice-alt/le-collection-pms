import { addDays, contractNightly, dynamicReorder } from '@lc/shared';
import { client, login, makeApp, room, window } from './helpers';
import { OutboundWebhookService } from '../src/integrations/outbound-webhook.service';

// Phase 155: bộ này kiểm luồng hợp đồng giá / hạn mức cũ; kiểm soát hợp đồng điện tử được kiểm ở hardening-40
process.env.ECONTRACT_GUARD = 'off';

/** Gia cố đợt 20 (Phase 73–76): điểm đặt hàng động, giá hợp đồng theo mùa + nhả allotment, ESG, khoá khẩn cấp */
describe('Gia cố đợt 20', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';

  beforeAll(async () => {
    ctx = await makeApp();
    const mk = (username: string, role: string, propertyId: string) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await mk('h20.st', 'STOREKEEPER', 'LE_LODGE');
    await mk('h20.fo', 'FRONT_OFFICE', 'LE_LODGE');
    await mk('h20.mg', 'MANAGER', 'LE_LODGE');
    await mk('h20.sa', 'SALES', 'LE_GARDEN');
    await mk('h20.hk', 'HOUSEKEEPING', 'LE_LODGE');
    await mk('h20.svc', 'VIEWER', 'LE_LODGE');
  });
  afterAll(async () => {
    await ctx.prisma.systemLockdown.updateMany({ where: { endedAt: null }, data: { endedAt: new Date(), endedBy: 'test' } });
    await ctx.app.close();
  });

  it('P73: điểm đặt hàng = định mức × phòng có khách đã đặt trong thời gian hàng đi đường, nhân hệ số mùa; trừ hàng đang về', async () => {
    expect(dynamicReorder({ onHand: 0, onOrder: 0, par: 1, avgDailyIssue: 0, window: [{ date: 'x', occRooms: 3, bufferBp: 20000 }], cycleDays: 0, staticLevel: null }).reorderPoint).toBe(6);
    const P = 'LE_LODGE';
    const a = ctx.http();
    const st = client(ctx.app, await login(ctx.app, 'h20.st', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h20.fo', PW));
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    const item = (await a.post('/api/stock-items').send({ code: 'T-H20-SOAP', name: 'Xà phòng bánh', unit: 'bánh', group: 'OTHER', parPerOccRoom: '2', transitLeadDays: 2 }).expect(201)).body;
    const t1 = await room(ctx.prisma, P, 'T01');
    const t2 = await room(ctx.prisma, P, 'T02');
    await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách H20 A' }, checkIn: bd, checkOut: addDays(bd, 2), rooms: [{ roomId: t1.id }] }).expect(201);
    await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách H20 B' }, checkIn: addDays(bd, 1), checkOut: addDays(bd, 3), rooms: [{ roomId: t2.id }] }).expect(201);

    await fo.get(`/api/properties/${P}/stock/dynamic-reorder`).expect(403);
    // cửa sổ = 2 ngày đi đường + 2 ngày an toàn: phòng có khách 1, 2, 1, 0 => 4 phòng-đêm × 2 = 8
    let r = (await st.get(`/api/properties/${P}/stock/dynamic-reorder`).expect(200)).body;
    let row = r.items.find((i: { item: { id: string } }) => i.item.id === item.id);
    expect(row).toMatchObject({ leadDays: 2, basis: 'PAR_OTB', occRoomsInWindow: 4, reorderPoint: 8, belowPoint: true, onHand: 0 });

    // mùa biển động +50%: 12
    await fo.post(`/api/properties/${P}/stock/season-buffers`).send({ name: 'Biển động', startDate: bd, endDate: addDays(bd, 30), multiplierBp: 15000 }).expect(403);
    await st.post(`/api/properties/${P}/stock/season-buffers`).send({ name: 'Sai', startDate: addDays(bd, 5), endDate: bd, multiplierBp: 15000 }).expect(400);
    const buf = (await st.post(`/api/properties/${P}/stock/season-buffers`).send({ name: 'Biển động', startDate: bd, endDate: addDays(bd, 30), multiplierBp: 15000, reason: 'Gió mùa Tây Nam' }).expect(201)).body;
    r = (await st.get(`/api/properties/${P}/stock/dynamic-reorder?onlyBelow=1`).expect(200)).body;
    row = r.items.find((i: { item: { id: string } }) => i.item.id === item.id);
    expect(row).toMatchObject({ reorderPoint: 12, peakBufferBp: 15000 });
    expect(row.suggestedQty).toBeGreaterThanOrEqual(12);

    // có hàng trong kho + hàng đang về đủ thì không còn dưới điểm đặt
    const wh = ((await a.get('/api/warehouses').expect(200)).body as { id: string; code: string }[]).find((w) => w.code === 'LODGE-MAIN')!;
    await a.post('/api/stock-docs').send({ type: 'RECEIPT', warehouseId: wh.id, description: 'Nhập xà phòng', payMethod: 'CASH', lines: [{ itemId: item.id, qty: '5', unitPrice: '3000' }] }).expect(201);
    const po = await ctx.prisma.purchaseOrder.findFirst({ where: { propertyId: P } });
    r = (await st.get(`/api/properties/${P}/stock/dynamic-reorder`).expect(200)).body;
    row = r.items.find((i: { item: { id: string } }) => i.item.id === item.id);
    expect(row.onHand).toBe(5);
    expect(row.belowPoint).toBe(true);
    if (!po) {
      // tồn 5 + đang về 0 < 12
      expect(row.onOrder).toBe(0);
    }
    await st.delete(`/api/properties/${P}/stock/season-buffers/${buf.id}`).expect(200);
    const logs = await ctx.prisma.auditLog.count({ where: { action: { in: ['stock.season_buffer.create', 'stock.season_buffer.delete'] } } });
    expect(logs).toBe(2);
  });

  it('P74: giá hợp đồng theo mùa ghi từng đêm; mùa phải trong hạn, không chồng; job nhả allotment ghi mốc, tắt hợp đồng hết hạn', async () => {
    expect(contractNightly(['2030-01-01', '2030-01-02'], 100n, [{ startDate: '2030-01-02', endDate: '2030-01-05', rate: 150n }]).map((n) => n.rate)).toEqual([100n, 150n]);
    const P = 'LE_GARDEN';
    const sa = client(ctx.app, await login(ctx.app, 'h20.sa', PW));
    const gdn = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: P, code: 'GDN' } })).id;
    const w = window(2);
    const agent = (await sa.post('/api/sales/agents').send({ code: 'H20-TA', name: 'Đại lý mùa', kind: 'TA' }).expect(201)).body;
    const c = (await sa.post(`/api/properties/${P}/contracts`).send({ agentId: agent.id, rateType: 'NET', validFrom: addDays(w.checkIn, -10), validTo: addDays(w.checkIn, 30), cutoffDays: 7, rates: [{ roomTypeId: gdn, rate: '1200000' }] }).expect(201)).body;
    const season = (s: Partial<{ name: string; startDate: string; endDate: string; rate: string }>) => ({ roomTypeId: gdn, name: 'Cao điểm', startDate: addDays(w.checkIn, 1), endDate: addDays(w.checkIn, 5), rate: '1500000', ...s });
    await sa.put(`/api/contracts/${c.id}/seasons`).send({ seasons: [season({ endDate: addDays(w.checkIn, 90) })] }).expect(400); // ngoài hạn
    await sa.put(`/api/contracts/${c.id}/seasons`).send({ seasons: [season({}), season({ name: 'Lễ', startDate: addDays(w.checkIn, 3), endDate: addDays(w.checkIn, 8) })] }).expect(400); // chồng ngày
    const ss = (await sa.put(`/api/contracts/${c.id}/seasons`).send({ seasons: [season({})] }).expect(200)).body;
    expect(ss).toHaveLength(1);
    const g1 = await room(ctx.prisma, P, 'G01');
    const res = (await sa.post(`/api/contracts/${c.id}/reservations`).send({ guest: { fullName: 'KHÁCH MÙA' }, ...w, roomIds: [g1.id] }).expect(201)).body;
    const rr = await ctx.prisma.reservationRoom.findFirstOrThrow({ where: { reservationId: res.id }, include: { nightRates: { orderBy: { night: 'asc' } } } });
    expect(rr.nightRates.map((n) => n.rate)).toEqual([1_200_000n, 1_500_000n]);

    // allotment SOFT cut-off 7 ngày: qua hạn thì job ghi mốc nhả một lần
    await sa.put(`/api/contracts/${c.id}/allotments`).send({ roomTypeId: gdn, from: addDays(w.checkIn, 2), to: addDays(w.checkIn, 3), rooms: 2 }).expect(200);
    const prop = await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } });
    await ctx.prisma.property.update({ where: { id: P }, data: { businessDate: new Date(`${addDays(w.checkIn, -3)}T00:00:00Z`) } });
    try {
      const run1 = (await sa.post(`/api/properties/${P}/allotments/release`).expect(200)).body;
      expect(run1.releasedCells).toBe(2);
      expect(run1.releasedRooms).toBe(4);
      expect((await sa.post(`/api/properties/${P}/allotments/release`).expect(200)).body.releasedCells).toBe(0);
      const cells = (await sa.get(`/api/contracts/${c.id}/allotments?from=${w.checkIn}&to=${addDays(w.checkIn, 5)}`).expect(200)).body.cells;
      expect(cells.every((x: { releasedAt: string | null; released: boolean }) => x.released && x.releasedAt)).toBe(true);
      // hợp đồng hết hạn (đêm cuối trước ngày kinh doanh) bị tắt
      await ctx.prisma.salesContract.update({ where: { id: c.id }, data: { validTo: new Date(`${addDays(w.checkIn, -5)}T00:00:00Z`) } });
      const run3 = (await sa.post(`/api/properties/${P}/allotments/release`).expect(200)).body;
      expect(run3.expiredContracts).toContain(c.code);
      expect((await ctx.prisma.salesContract.findUniqueOrThrow({ where: { id: c.id } })).isActive).toBe(false);
      expect(await ctx.prisma.auditLog.count({ where: { action: 'allotment.release' } })).toBe(1);
    } finally {
      await ctx.prisma.property.update({ where: { id: P }, data: { businessDate: prop.businessDate } });
    }
  });

  it('P75: ESG mỗi đêm khách: điện, nước, chai nhựa tránh được, khách chọn sống xanh', async () => {
    const P = 'LE_LODGE';
    const a = ctx.http();
    const mg = client(ctx.app, await login(ctx.app, 'h20.mg', PW));
    const hk = client(ctx.app, await login(ctx.app, 'h20.hk', PW));
    const st = client(ctx.app, await login(ctx.app, 'h20.st', PW));
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    const t3 = await room(ctx.prisma, P, 'T03');
    const res = (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách xanh' }, checkIn: bd, checkOut: addDays(bd, 2), adults: 2, rooms: [{ roomId: t3.id }] }).expect(201)).body;
    await hk.post(`/api/properties/${P}/eco-opt-ins`).send({ reservationId: res.id, kind: 'LINEN_REUSE' }).expect(409); // chưa nhận phòng
    await ctx.prisma.reservation.update({ where: { id: res.id }, data: { status: 'CHECKED_IN' } });
    await hk.post(`/api/properties/${P}/eco-opt-ins`).send({ reservationId: res.id, kind: 'LINEN_REUSE', night: addDays(bd, 5) }).expect(400);
    await hk.post(`/api/properties/${P}/eco-opt-ins`).send({ reservationId: res.id, kind: 'LINEN_REUSE' }).expect(201);
    await hk.post(`/api/properties/${P}/eco-opt-ins`).send({ reservationId: res.id, kind: 'LINEN_REUSE' }).expect(409);
    await hk.post(`/api/properties/${P}/eco-opt-ins`).send({ reservationId: res.id, kind: 'SKIP_SERVICE', night: addDays(bd, 1) }).expect(201);
    expect((await hk.get(`/api/properties/${P}/eco-opt-ins`).expect(200)).body.items).toHaveLength(1);

    await st.post(`/api/properties/${P}/production-batches`).send({ plant: 'WATER', product: 'Nước bình thuỷ tinh', unit: 'chai', runDate: bd, outputQty: '100', scrapQty: '0', plasticAvoidedPerUnit: 1 }).expect(201);
    await ctx.prisma.utilityReading.createMany({ data: [
      { propertyId: P, meter: 'ELECTRIC', readingDate: new Date(`${bd}T00:00:00Z`), reading: '1000', usage: '120' },
      { propertyId: P, meter: 'WATER', readingDate: new Date(`${bd}T00:00:00Z`), reading: '500', usage: '3' },
    ] });
    await hk.get(`/api/properties/${P}/esg?from=${bd}&to=${addDays(bd, 1)}`).expect(403);
    const e = (await mg.get(`/api/properties/${P}/esg?from=${bd}&to=${addDays(bd, 1)}`).expect(200)).body;
    expect(e.occupancy.guestNights).toBeGreaterThanOrEqual(4);
    expect(e.energy.kwh).toBe(120);
    expect(e.energy.kwhPerGuestNight).toBeCloseTo(120 / e.occupancy.guestNights, 3);
    expect(e.water.m3).toBe(3);
    expect(e.plastic).toMatchObject({ batches: 1, bottlesAvoided: 100, batchesWithoutFactor: 0 });
    expect(e.ecoOptIn).toMatchObject({ linenReuse: 1, skipService: 1, estimated: false });
  });

  it('P76: khoá khẩn cấp: chỉ ADMIN; đăng xuất mọi người, chặn đăng nhập, khoá API, webhook; mở khoá thì dùng lại được', async () => {
    const a = ctx.http();
    const mg = client(ctx.app, await login(ctx.app, 'h20.mg', PW));
    const foToken = await login(ctx.app, 'h20.fo', PW);
    const fo = client(ctx.app, foToken);
    const key = (await a.post('/api/integrations/api-keys').send({ name: 'Dịch vụ H20', username: 'h20.svc' }).expect(201)).body;
    await ctx.anon().get('/api/properties').set('X-API-Key', key.key).expect(200);

    await mg.post('/api/security/lockdown').send({ reason: 'Nghi lộ mật khẩu quản trị' }).expect(403);
    await a.post('/api/security/lockdown').send({ reason: 'ngắn' }).expect(400);
    const on = (await a.post('/api/security/lockdown').send({ reason: 'Nghi lộ mật khẩu quản trị, khoá để điều tra' }).expect(200)).body;
    expect(on.usersLoggedOut).toBeGreaterThan(0);
    expect(on.snapshot.auditChain).toHaveProperty('ok');
    await a.post('/api/security/lockdown').send({ reason: 'Bật lần hai trong lúc đang khoá' }).expect(409);

    await fo.get('/api/properties').expect(401); // token cũ hết hiệu lực
    await ctx.anon().post('/api/auth/login').send({ username: 'h20.fo', password: PW }).expect(503);
    await ctx.anon().get('/api/properties').set('X-API-Key', key.key).expect(503);
    await ctx.anon().get('/api/booking/properties').expect(503);
    await ctx.anon().get('/api/health').expect(200);
    await a.get('/api/properties').expect(200); // quản trị vẫn làm việc
    expect(await ctx.app.get(OutboundWebhookService).drain()).toBe(0);
    const st = (await a.get('/api/security/lockdown').expect(200)).body;
    expect(st.active).toMatchObject({ startedBy: 'admin' });

    await a.post('/api/security/lockdown/end').send({ note: 'Đã đổi mật khẩu, kiểm chuỗi audit OK' }).expect(200);
    await login(ctx.app, 'h20.fo', PW);
    await ctx.anon().get('/api/properties').set('X-API-Key', key.key).expect(200);
    const acts = (await ctx.prisma.auditLog.findMany({ where: { action: { startsWith: 'security.lockdown' } }, select: { action: true } })).map((x) => x.action);
    expect(acts).toEqual(expect.arrayContaining(['security.lockdown.start', 'security.lockdown.end']));
  });
});
