import { addDays, fromDbDate } from '@lc/shared';
import { client, login, makeApp } from './helpers';

type Ctx = Awaited<ReturnType<typeof makeApp>>;
type Http = ReturnType<typeof client>;
type GridRoom = { id: string; kind: string; nights: { state: string }[] };
type Row = { user: string; kind: string; amount: string; reference: string };

/**
 * Tiền mặt thu ngoài ca, bước 1 (chủ dự án duyệt 26/12/2026): chỉ nhắc và báo cáo, KHÔNG chặn.
 * Báo cáo và số đếm cuối ca phải khớp nhau: khoản nào không vào ca thì có trong báo cáo, khoản nào vào ca thì không.
 */
describe('Báo cáo tiền mặt thu ngoài ca', () => {
  let ctx: Ctx;
  let admin: Http;
  let fo: Http;
  let folioId: string;
  let bd: string;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  const pay = (h: Http, body: Record<string, unknown>) => h.post(`/api/folios/${folioId}/payments`).send(body);
  const report = async () => (await admin.get(`/api/reports/cash-outside-shift?propertyId=${P}&from=${bd}&to=${bd}`).expect(200)).body as { rows: Row[]; totals: { amount: string }; subtitle: string };
  const refs = async () => (await report()).rows.map((r) => r.reference);

  beforeAll(async () => {
    ctx = await makeApp();
    admin = ctx.http();
    for (const u of ['ca.mot', 'ca.hai']) await admin.post('/api/users').send({ username: u, fullName: u, password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    fo = client(ctx.app, await login(ctx.app, 'ca.mot', PW));
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    const to = addDays(bd as never, 1);
    const g = (await admin.get(`/api/properties/${P}/grid?from=${bd}&to=${to}`).expect(200)).body;
    const free = (g.rooms as GridRoom[]).find((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE'))!;
    const res = (await admin.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Trả Tiền Mặt' }, checkIn: bd, checkOut: to, rooms: [{ roomId: free.id, ratePerNight: '1800000' }] }).expect(201)).body;
    folioId = (await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: res.id } })).id;
  });
  afterAll(async () => ctx.app.close());

  it('(1) chưa mở ca vẫn thu được tiền mặt, và khoản đó có trong báo cáo', async () => {
    await pay(fo, { method: 'CASH', amount: '100000', reference: 'truoc-ca' }).expect(201);
    expect(await refs()).toEqual(['truoc-ca']);
  });

  it('(2) chuyển khoản không phải tiền mặt nên không vào báo cáo', async () => {
    await pay(fo, { method: 'BANK_TRANSFER', amount: '50000', reference: 'chuyen-khoan' }).expect(201);
    expect(await refs()).toEqual(['truoc-ca']);
  });

  it('(3) trong ca thì không vào báo cáo, và số đếm cuối ca có khoản đó; ca của người khác không tính thay', async () => {
    const sh = (await fo.post(`/api/properties/${P}/shifts`).send({ openingFloat: '0' }).expect(201)).body;
    await pay(fo, { method: 'CASH', amount: '200000', reference: 'trong-ca' }).expect(201);
    const other = client(ctx.app, await login(ctx.app, 'ca.hai', PW));
    await pay(other, { method: 'CASH', amount: '300000', reference: 'nguoi-khac' }).expect(201);
    expect(await refs()).toEqual(['truoc-ca', 'nguoi-khac']);
    const cur = (await fo.get(`/api/properties/${P}/shifts/current`).expect(200)).body;
    expect(cur.totals.cashIn).toBe('200000');
    await fo.post(`/api/cashier-shifts/${sh.id}/close`).send({ countedCash: '200000' }).expect(201);
  });

  it('(4) sau khi đóng ca: khoản trong ca vẫn không vào báo cáo, khoản hoàn mới thì có và mang số âm', async () => {
    await pay(fo, { method: 'CASH', amount: '-40000', reference: 'hoan-sau-ca', reason: 'Khách trả dư, hoàn tiền mặt' }).expect(201);
    const r = await report();
    expect(r.rows.map((x) => x.reference)).toEqual(['truoc-ca', 'nguoi-khac', 'hoan-sau-ca']);
    expect(r.rows[2]).toMatchObject({ user: 'ca.mot', kind: 'Hoàn tiền', amount: '-40000' });
    expect(r.totals.amount).toBe('360000');
    expect(r.subtitle).toContain('3 trên 4');
  });

  it('(5) khoản do hệ thống hoặc đợt nhập dữ liệu ghi (không phải tài khoản nhân viên) không vào báo cáo', async () => {
    await ctx.prisma.payment.create({ data: { folioId, propertyId: P, businessDate: new Date(`${bd}T00:00:00Z`), method: 'CASH', amount: 1000n, reference: 'nhap-du-lieu', createdBy: 'dong-bo-asta' } });
    expect(await refs()).not.toContain('nhap-du-lieu');
  });

  it('(6) lễ tân thường không xem được sổ của cơ sở khác', async () => {
    await fo.get(`/api/reports/cash-outside-shift?propertyId=LE_GARDEN&from=${bd}&to=${bd}`).expect(403);
  });
});
