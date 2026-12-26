import { addDays, fromDbDate } from '@lc/shared';
import { AnomalyService } from '../src/security/anomaly.service';
import { client, login, makeApp } from './helpers';

type Http = ReturnType<typeof client>;
type GridRoom = { id: string; kind: string; nights: { state: string }[] };

/**
 * Cảnh báo hoàn tiền theo số tiền (chủ dự án duyệt 26/12/2026): đặt theo từng cơ sở, MẶC ĐỊNH TẮT, chỉ báo chứ không chặn.
 * Máy chủ không tự đặt mức nào; con số do chủ dự án và kế toán trưởng chốt, quản trị nhập.
 */
describe('Cảnh báo hoàn tiền theo số tiền', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let admin: Http;
  let fo: Http;
  let mg: Http;
  let anomaly: AnomalyService;
  let folioId: string;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  const REASON = 'Khách trả dư, hoàn lại';
  const pay = (body: Record<string, unknown>) => fo.post(`/api/folios/${folioId}/payments`).send(body);
  const refund = (amount: string, method = 'CASH') => pay({ method, amount: `-${amount}`, reason: REASON }).expect(201);
  const set = (h: Http, body: Record<string, unknown>) => h.put(`/api/config/properties/${P}/refund-alert`).send({ reason: 'Theo số đã chốt với kế toán', ...body });
  const alerts = async () => {
    await anomaly.scan();
    return ctx.prisma.securityAlert.findMany({ where: { kind: { in: ['REFUND_AMOUNT', 'REFUND_SHIFT_TOTAL'] } }, orderBy: { createdAt: 'asc' } });
  };
  const kinds = async () => (await alerts()).map((a) => a.kind).sort();

  beforeAll(async () => {
    ctx = await makeApp();
    admin = ctx.http();
    anomaly = ctx.app.get(AnomalyService);
    await admin.post('/api/users').send({ username: 'ht.fo', fullName: 'Lễ tân hoàn', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    await admin.post('/api/users').send({ username: 'ht.mg', fullName: 'Quản lý', password: PW, roles: [{ role: 'MANAGER', propertyId: P }] }).expect(201);
    fo = client(ctx.app, await login(ctx.app, 'ht.fo', PW));
    mg = client(ctx.app, await login(ctx.app, 'ht.mg', PW));
    const bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    const to = addDays(bd as never, 1);
    const g = (await admin.get(`/api/properties/${P}/grid?from=${bd}&to=${to}`).expect(200)).body;
    const free = (g.rooms as GridRoom[]).find((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE'))!;
    const res = (await admin.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Hoàn Tiền' }, checkIn: bd, checkOut: to, rooms: [{ roomId: free.id, ratePerNight: '1800000' }] }).expect(201)).body;
    folioId = (await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: res.id } })).id;
    await pay({ method: 'CASH', amount: '20000000' }).expect(201);
  });
  afterAll(async () => ctx.app.close());

  it('(1) mặc định tắt: chưa đặt mức thì hoàn bao nhiêu cũng không có cảnh báo này', async () => {
    const rows = (await admin.get('/api/security/refund-alert').expect(200)).body as { singleLimit: string | null; shiftLimit: string | null }[];
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.every((r) => r.singleLimit === null && r.shiftLimit === null)).toBe(true);
    await refund('5000000');
    expect(await alerts()).toEqual([]);
  });

  it('(2) chỉ quản trị đặt được mức; quản lý xem được; lễ tân không xem được; lý do bắt buộc; ghi nhật ký', async () => {
    await set(mg, { singleLimit: '1000000' }).expect(403);
    await set(fo, { singleLimit: '1000000' }).expect(403);
    await fo.get('/api/security/refund-alert').expect(403);
    await set(admin, { singleLimit: '0' }).expect(400);
    await admin.put(`/api/config/properties/${P}/refund-alert`).send({ singleLimit: '1000000' }).expect(400);
    await set(admin, { singleLimit: '1000000' }).expect(200);
    const rows = (await mg.get('/api/security/refund-alert').expect(200)).body as { id: string; singleLimit: string | null }[];
    expect(rows.filter((r) => r.singleLimit !== null).map((r) => r.id)).toEqual([P]);
    // mức không lộ cho lễ tân qua API cơ sở
    expect(JSON.stringify((await fo.get(`/api/properties/${P}`).expect(200)).body)).not.toMatch(/refundAlert|singleLimit/);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'security.refund_alert_set', propertyId: P } })).toBe(1);
  });

  it('(3) một khoản: dưới mức không báo, đúng bằng mức thì báo; hoàn vẫn thành công; quét lại không báo trùng', async () => {
    await refund('999999');
    expect(await alerts()).toEqual([]);
    await refund('1000000');
    const a = await alerts();
    expect(a.map((x) => x.kind)).toEqual(['REFUND_AMOUNT']);
    expect(a[0]).toMatchObject({ actor: 'ht.fo', propertyId: P, severity: 'HIGH' });
    expect(a[0].title).toContain('1.000.000');
    expect(await alerts()).toHaveLength(1);
  });

  it('(4) tổng trong ca: cộng dồn từ lúc mở ca, chạm mức thì báo một lần cho cả ca', async () => {
    await set(admin, { shiftLimit: '1500000' }).expect(200); // không gửi mức một khoản = tắt mức đó
    await fo.post(`/api/properties/${P}/shifts`).send({ openingFloat: '0' }).expect(201);
    await refund('800000');
    expect(await kinds()).toEqual(['REFUND_AMOUNT']); // các khoản hoàn trước khi mở ca không tính vào ca này
    await refund('700000');
    await refund('100000');
    const a = (await alerts()).filter((x) => x.kind === 'REFUND_SHIFT_TOTAL');
    expect(a).toHaveLength(1);
    expect(a[0].title).toContain('trong ca');
  });

  it('(5) huỷ phiếu thu ghi nhầm không tính là hoàn tiền', async () => {
    await set(admin, { singleLimit: '1000000' }).expect(200);
    const before = (await alerts()).length;
    const p = (await pay({ method: 'CASH', amount: '3000000' }).expect(201)).body as { id: string };
    await admin.post(`/api/folios/${folioId}/payments/${p.id}/void`).send({ reason: 'Ghi nhầm khoản thu' }).expect((r) => { if (r.status >= 300) throw new Error(`${r.status} ${JSON.stringify(r.body)}`); });
    expect(await alerts()).toHaveLength(before);
  });

  it('(6) tắt lại (để trống cả hai) thì không báo nữa', async () => {
    await set(admin, {}).expect(200);
    const before = (await alerts()).length;
    await refund('2000000');
    expect(await alerts()).toHaveLength(before);
  });
});
