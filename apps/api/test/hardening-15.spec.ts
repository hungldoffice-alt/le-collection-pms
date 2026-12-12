import { addDays } from '@lc/shared';
import { evaluateUtility } from '../src/finance/utility-anomaly';
import { nextTier, upgradePrice } from '../src/upsell/upsell';
import { client, login, makeApp, room, window } from './helpers';

/** Gia cố đợt 15 (Phase 53–56): điều chuyển tài sản, khấu hao dưới GOP, cảnh báo điện nước, mời nâng hạng, pháp nhân theo cơ sở */
describe('Gia cố đợt 15', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'h15.fo', fullName: 'h15.fo', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: 'LE_BOUTIQUE' }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'h15.mg', fullName: 'h15.mg', password: PW, roles: [{ role: 'MANAGER', propertyId: 'LE_BOUTIQUE' }] }).expect(201);
  });
  afterAll(async () => {
    delete process.env.UPSELL_BUFFER_ROOMS;
    await ctx.app.close();
  });

  it('P53: điều chuyển tài sản: bút toán chuyển nguyên giá, hao mòn giữa hai cơ sở; khấu hao TSCĐ nằm dưới GOP', async () => {
    const a = ctx.http();
    const asset = (await a.post('/api/assets').send({ code: 'T-H15-AC', name: 'Máy lạnh trung tâm', kind: 'FIXED_TANGIBLE', propertyId: 'LE_LODGE', usaliDept: 'ROOMS', expenseAccount: '6424', cost: '1200000', months: 12, acquiredOn: '2032-01-05', source: 'CASH', category: 'FFE', serialNo: 'SN-001', warrantyExpiresAt: '2034-01-05' }).expect(201)).body;
    await a.post('/api/assets').send({ code: 'T-H15-BAD', name: 'Sai nhóm', kind: 'TOOL', propertyId: 'LE_LODGE', expenseAccount: '6423', cost: '1', months: 1, acquiredOn: '2032-01-05', source: 'CASH', category: 'XYZ' }).expect(400);
    const id = asset.id ?? (await ctx.prisma.asset.findFirstOrThrow({ where: { code: 'T-H15-AC' } })).id;
    await a.post('/api/assets/depreciation').send({ period: '2032-01', propertyId: 'LE_LODGE' }).expect(201);
    // P&L toàn chuỗi: khấu hao TSCĐ tách khỏi GOP
    const pnl = (await a.get('/api/reports/chain-pnl?from=2032-01-01&to=2032-01-31').expect(200)).body;
    const lodge = pnl.rows.find((r: { line: string }) => r.line.startsWith('Le Lodge')) as Record<string, string>;
    expect(lodge.dep).toBe('100000');
    expect(BigInt(lodge.afterDep)).toBe(BigInt(lodge.gop) - 100000n);
    expect(BigInt(lodge.fixed)).toBe(0n);
    // đã khấu hao kỳ 01: không chuyển trong tháng 01
    expect((await a.post(`/api/assets/${id}/transfer`).send({ toPropertyId: 'LE_GARDEN', date: '2032-01-20', reason: 'Chuyển sang Garden' }).expect(409)).body.message).toMatch(/Đã ghi khấu hao kỳ 2032-01/);
    await a.post(`/api/assets/${id}/transfer`).send({ toPropertyId: 'LE_LODGE', date: '2032-02-01', reason: 'Chuyển chính nó' }).expect(400);
    const t = (await a.post(`/api/assets/${id}/transfer`).send({ toPropertyId: 'LE_GARDEN', date: '2032-02-01', reason: 'Chuyển sang Garden' }).expect(200)).body;
    expect(t).toMatchObject({ propertyId: 'LE_GARDEN', accumulated: '100000', bookValue: '1100000' });
    const lines = await ctx.prisma.glLine.findMany({ where: { entry: { sourceRef: `TRANSFER:${id}:2032-02-01` } } });
    const net = (pid: string, acc: string) => lines.filter((l) => l.propertyId === pid && l.accountCode.startsWith(acc)).reduce((s, l) => s + l.debit - l.credit, 0n);
    expect(net('LE_GARDEN', '211')).toBe(1_200_000n);
    expect(net('LE_LODGE', '211')).toBe(-1_200_000n);
    expect(net('LE_GARDEN', '214')).toBe(-100_000n);
    expect(net('LE_LODGE', '214')).toBe(100_000n);
    expect(await ctx.prisma.assetTransfer.count({ where: { assetId: id } })).toBe(1);
    // khấu hao tháng sau tính cho Garden
    const r2 = (await a.post('/api/assets/depreciation').send({ period: '2032-02', propertyId: 'LE_GARDEN' }).expect(201)).body;
    expect(r2.runs[0].assets).toBeGreaterThanOrEqual(1);
  });

  it('P54: tiêu thụ trên mỗi đêm phòng có khách / mỗi ngày tăng quá ngưỡng thì cảnh báo, kỹ thuật ghi kết quả', async () => {
    const cfg = { spikePct: 20, baselineReadings: 4, minBaseline: 2, webhook: null };
    const hist = [{ usage: 100, orn: 10, days: 7 }, { usage: 110, orn: 11, days: 7 }];
    // 10 / đêm phòng có khách như trước: không cảnh báo dù tổng tăng
    expect(evaluateUtility({ usage: 200, orn: 20, days: 7 }, hist, cfg)).toBeNull();
    expect(evaluateUtility({ usage: 150, orn: 10, days: 7 }, hist, cfg)).toMatchObject({ basis: 'ORN', increasePct: 50 });
    expect(evaluateUtility({ usage: 150, orn: 10, days: 7 }, hist.slice(0, 1), cfg)).toBeNull(); // chưa đủ kỳ so sánh
    expect(evaluateUtility({ usage: 140, orn: 0, days: 7 }, hist, cfg)).toMatchObject({ basis: 'DAY' }); // không có khách: so theo ngày (20 / ngày so với 15)

    const P = 'LE_HARMONY'; // spa, không có phòng: so theo ngày
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    const add = (d: number, reading: string) => ctx.http().post(`/api/properties/${P}/utility-readings`).send({ meter: 'WATER', meterCode: 'H15', readingDate: addDays(bd as never, d), reading });
    for (const [d, r] of [[-10, '1000'], [-8, '1100'], [-6, '1200'], [-4, '1300']] as const) expect((await add(d, r).expect(201)).body.alert).toBeNull();
    const spike = (await add(-2, '1500').expect(201)).body; // 100 / ngày so với 50 / ngày
    expect(spike.alert).toMatchObject({ basis: 'DAY', roomNights: 0, increasePct: '100' });
    await ctx.http().post(`/api/properties/${P}/utility-readings`).send({ meter: 'FUEL', meterCode: 'GEN1', readingDate: bd, reading: '10' }).expect(201);
    const list = (await ctx.http().get(`/api/properties/${P}/utility-alerts`).expect(200)).body;
    expect(list.map((x: { id: string }) => x.id)).toContain(spike.alert.id);
    await ctx.http().post(`/api/utility-alerts/${spike.alert.id}/ack`).send({ note: 'Rò van bể nước, đã thay' }).expect(200);
    await ctx.http().post(`/api/utility-alerts/${spike.alert.id}/ack`).send({ note: 'Lần hai' }).expect(400);
    expect((await ctx.http().get(`/api/properties/${P}/utility-alerts`).expect(200)).body.map((x: { id: string }) => x.id)).not.toContain(spike.alert.id);
  });

  it('P55: mời nâng hạng: chỉ khi hạng cao còn trống; khách nhận qua link thì đổi phòng và ghi phụ thu vào folio trong một giao dịch', async () => {
    expect(upgradePrice(1_500_000n, 2_800_000n, 50, 10_000n)).toBe(650_000n);
    expect(upgradePrice(1_500_000n, 2_812_345n, 50, 10_000n)).toBe(660_000n);
    expect(upgradePrice(2_800_000n, 1_500_000n, 50, 10_000n)).toBe(0n);
    expect(nextTier({ id: 'a', baseRate: 1n }, [{ id: 'a', baseRate: 1n }, { id: 'c', baseRate: 9n }, { id: 'b', baseRate: 5n }])?.id).toBe('b');

    const fo = client(ctx.app, await login(ctx.app, 'h15.fo', PW));
    const w = window(2);
    const dlx = await room(ctx.prisma, 'LE_BOUTIQUE', '103');
    const res = (await fo.post('/api/reservations').send({ propertyId: 'LE_BOUTIQUE', guest: { fullName: 'Khách nâng hạng' }, ...w, rooms: [{ roomId: dlx.id }] }).expect(201)).body;
    // còn 2 Suite trống, giữ lại 2: không mời
    expect((await fo.post('/api/properties/LE_BOUTIQUE/upgrade-offers/generate').send({ reservationId: res.id }).expect(200)).body.created).toBe(0);
    process.env.UPSELL_BUFFER_ROOMS = '0';
    const g = (await fo.post('/api/properties/LE_BOUTIQUE/upgrade-offers/generate').send({ reservationId: res.id }).expect(200)).body;
    expect(g.created).toBe(1);
    expect(g.offers[0]).toMatchObject({ from: 'Deluxe', to: 'Suite', pricePerNight: '650000' });
    expect((await fo.post('/api/properties/LE_BOUTIQUE/upgrade-offers/generate').send({ reservationId: res.id }).expect(200)).body.created).toBe(0); // mỗi phòng mời một lần
    const token = g.offers[0].token as string;
    const pub = client(ctx.app);
    const view = (await pub.get(`/api/upgrade/${token}`).expect(200)).body;
    expect(view).toMatchObject({ from: 'Deluxe', to: 'Suite', nights: 2, total: '1300000', status: 'OFFERED' });
    expect(JSON.stringify(view)).not.toContain('Khách nâng hạng'); // không lộ tên khách
    await pub.get('/api/upgrade/khong-co-ma-nay-1234567890123456').expect(404);
    const acc = (await pub.post(`/api/upgrade/${token}/accept`).expect(200)).body;
    expect(['301', '302']).toContain(acc.room);
    const rr = await ctx.prisma.reservationRoom.findFirstOrThrow({ where: { reservationId: res.id }, include: { room: { include: { roomType: true } }, nights: true } });
    expect(rr.room.roomType.code).toBe('STE');
    expect(rr.nights.every((n) => n.roomId === rr.roomId)).toBe(true);
    expect(rr.nights).toHaveLength(2);
    const line = await ctx.prisma.folioLine.findFirstOrThrow({ where: { folio: { reservationId: res.id }, department: 'ROOM_UPGRADE' } });
    expect(line.gross).toBe(1_300_000n);
    expect(line.revenueAccount).toBe('5113');
    await pub.post(`/api/upgrade/${token}/accept`).expect(409);
    // lễ tân không tự ghi bộ phận nâng hạng bằng tay
    await ctx.http().post(`/api/folios/${line.folioId}/charges`).send({ department: 'ROOM_UPGRADE', gross: '1000', description: 'tay' }).expect(400);
    const list = (await fo.get('/api/properties/LE_BOUTIQUE/upgrade-offers').expect(200)).body;
    expect(list.find((o: { code: string }) => o.code === res.code)).toMatchObject({ status: 'ACCEPTED', acceptedBy: 'GUEST', token: null });
  });

  it('P56: pháp nhân riêng: mặc định công ty chính; gắn cơ sở thì bản in, VietQR, hoá đơn theo pháp nhân đó; chỉ quản trị chuỗi', async () => {
    const a = ctx.http();
    const mg = client(ctx.app, await login(ctx.app, 'h15.mg', PW));
    const def = (await a.get('/api/print-header?propertyId=LE_JARDIN').expect(200)).body;
    const body = { code: 'H15_JARDIN', name: 'Công ty TNHH Jardin Thử', taxCode: '0312345678', address: 'Phú Quốc, An Giang', bankBin: '970436', bankAccountNo: '0011223344', bankAccountName: 'CTY JARDIN THU' };
    await mg.post('/api/config/organizations').send(body).expect(403);
    await a.post('/api/config/organizations').send({ ...body, taxCode: '123' }).expect(400);
    await a.post('/api/config/organizations').send({ ...body, bankAccountNo: undefined }).expect(400); // có BIN thì phải có số tài khoản
    const org = (await a.post('/api/config/organizations').send(body).expect(201)).body;
    await a.post('/api/config/organizations').send({ ...body, code: 'H15_DUP' }).expect(409);
    await a.put('/api/config/properties/LE_JARDIN/organization').send({ organizationId: org.id, reason: 'x' }).expect(400);
    await mg.put('/api/config/properties/LE_JARDIN/organization').send({ organizationId: org.id, reason: 'Hợp đồng thuê vận hành' }).expect(403);
    await a.put('/api/config/properties/LE_JARDIN/organization').send({ organizationId: org.id, reason: 'Hợp đồng thuê vận hành' }).expect(200);
    const hdr = (await a.get('/api/print-header?propertyId=LE_JARDIN').expect(200)).body;
    expect(hdr.company).toMatchObject({ name: 'Công ty TNHH Jardin Thử', taxCode: '0312345678' });
    expect((await a.get('/api/print-header?propertyId=LE_BOUTIQUE').expect(200)).body.company.name).toBe(def.company.name);
    const list = (await a.get('/api/config/organizations').expect(200)).body;
    expect(list.organizations.find((o: { id: string }) => o.id === org.id).properties.map((p: { id: string }) => p.id)).toEqual(['LE_JARDIN']);
    expect(list.company.properties.map((p: { id: string }) => p.id)).not.toContain('LE_JARDIN');
    // VietQR của folio Jardin thu vào tài khoản pháp nhân riêng
    const { legalEntityFor } = await import('../src/common/legal-entity');
    expect((await legalEntityFor(ctx.prisma, 'LE_JARDIN')).bank).toEqual({ bankBin: '970436', accountNo: '0011223344', accountName: 'CTY JARDIN THU' });
    expect((await legalEntityFor(ctx.prisma, 'LE_JARDIN')).einvoiceReady).toBe(false);
    // về công ty chính
    await a.put('/api/config/properties/LE_JARDIN/organization').send({ organizationId: null, reason: 'Thử xong, trả về công ty chính' }).expect(200);
    expect((await legalEntityFor(ctx.prisma, 'LE_JARDIN')).organizationId).toBeNull();
    expect(await ctx.prisma.auditLog.count({ where: { action: 'property.organization', entityId: 'LE_JARDIN' } })).toBe(2);
  });
});
