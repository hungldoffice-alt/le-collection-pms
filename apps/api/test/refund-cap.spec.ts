import { addDays, fromDbDate } from '@lc/shared';
import { client, login, makeApp } from './helpers';

type Ctx = Awaited<ReturnType<typeof makeApp>>;
type Http = ReturnType<typeof client>;
type GridRoom = { id: string; kind: string; nights: { state: string }[] };

/**
 * Chính sách hoàn tiền (chủ dự án duyệt 26/12/2026): không hoàn vượt số tiền thật folio đã nhận, có trừ khoản đã huỷ và đã hoàn;
 * lý do từ 10 ký tự cho mọi hình thức; hai lệnh hoàn cùng lúc không cùng lọt; hoàn ở đúng folio đã thu; vẫn do một người làm.
 */
describe('BUS-02: hoàn tiền không vượt số đã thu', () => {
  let ctx: Ctx;
  let admin: Http;
  let fo: Http;
  let bd: string;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  const REASON = 'Khách đổi hình thức thanh toán';
  const collected = async (folioId: string) => (await ctx.prisma.payment.aggregate({ where: { folioId }, _sum: { amount: true } }))._sum.amount ?? 0n;
  const rejected = (status: number) => status >= 400 && status < 500;
  /** Đặt phòng mới, folio đã thu 100.000 đ tiền mặt */
  let n = 0;
  const mkFolio = async () => {
    // mỗi folio một đêm riêng trong tương lai, để đêm nay còn phòng trống cho mục (10)
    const ci = addDays(bd as never, 10 + ++n);
    const co = addDays(ci as never, 1);
    const g = (await admin.get(`/api/properties/${P}/grid?from=${ci}&to=${co}`).expect(200)).body;
    const free = (g.rooms as GridRoom[]).find((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE'))!;
    const res = (await admin.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Hoàn Tiền' }, checkIn: ci, checkOut: co, rooms: [{ roomId: free.id, ratePerNight: '1000000' }] }).expect(201)).body;
    const f = res.folios[0].id as string;
    await admin.post(`/api/folios/${f}/payments`).send({ method: 'CASH', amount: '100000' }).expect(201);
    return f;
  };
  beforeAll(async () => {
    ctx = await makeApp();
    admin = ctx.http();
    const u = await admin.post('/api/users').send({ username: 'reg.fo', fullName: 'Lễ tân thử', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] });
    if (u.status !== 201) throw new Error(JSON.stringify(u.body));
    fo = client(ctx.app, await login(ctx.app, 'reg.fo', PW));
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
  });
  afterAll(async () => ctx.app.close());

  it('(1) hoàn chuyển khoản 5.000.000 đ khi mới thu 100.000 đ phải bị từ chối', async () => {
    const f = await mkFolio();
    const r = await fo.post(`/api/folios/${f}/payments`).send({ method: 'BANK_TRANSFER', amount: '-5000000', reference: 'CK hoàn', reason: REASON });
    expect(rejected(r.status)).toBe(true);
    expect(await collected(f)).toBe(100000n);
  });

  it('(2) hoàn tiền mặt 5.000.000 đ có ghi lý do cũng phải bị từ chối', async () => {
    const f = await mkFolio();
    const r = await fo.post(`/api/folios/${f}/payments`).send({ method: 'CASH', amount: '-5000000', reason: REASON });
    expect(rejected(r.status)).toBe(true);
    expect(await collected(f)).toBe(100000n);
  });

  it('(3) hoàn một phần 40.000 đ rồi hoàn nốt 60.000 đ thì được', async () => {
    const f = await mkFolio();
    await fo.post(`/api/folios/${f}/payments`).send({ method: 'CASH', amount: '-40000', reason: REASON }).expect(201);
    expect(await collected(f)).toBe(60000n);
    await fo.post(`/api/folios/${f}/payments`).send({ method: 'CASH', amount: '-60000', reason: REASON }).expect(201);
    expect(await collected(f)).toBe(0n);
  });

  it('(4) đã hoàn hết thì hoàn thêm 1.000 đ bị từ chối', async () => {
    const f = await mkFolio();
    await fo.post(`/api/folios/${f}/payments`).send({ method: 'CASH', amount: '-100000', reason: REASON }).expect(201);
    const r = await fo.post(`/api/folios/${f}/payments`).send({ method: 'CASH', amount: '-1000', reason: REASON });
    expect(rejected(r.status)).toBe(true);
    expect(await collected(f)).toBe(0n);
  });

  it('(5) hoàn bằng chuyển khoản, thẻ, ví cũng cần lý do từ 10 ký tự', async () => {
    const f = await mkFolio();
    for (const method of ['BANK_TRANSFER', 'CARD', 'EWALLET', 'VIETQR', 'CASH']) {
      await fo.post(`/api/folios/${f}/payments`).send({ method, amount: '-1000' }).expect(400);
      await fo.post(`/api/folios/${f}/payments`).send({ method, amount: '-1000', reason: 'ngắn' }).expect(400);
    }
    const p = (await fo.post(`/api/folios/${f}/payments`).send({ method: 'BANK_TRANSFER', amount: '-1000', reason: REASON }).expect(201)).body;
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'folio.refund', entityId: p.id } });
    expect((log.after as { reason?: string }).reason).toBe(REASON);
    expect(log.sensitive).toBe(true);
  });

  it('(6) hai lệnh hoàn 80.000 đ gửi cùng lúc trên folio đã thu 100.000 đ: đúng một lệnh thành công', async () => {
    const f = await mkFolio();
    const send = () => fo.post(`/api/folios/${f}/payments`).send({ method: 'CASH', amount: '-80000', reason: REASON });
    const rs = await Promise.all([send(), send(), send()]);
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await collected(f)).toBe(20000n);
  });

  it('(7) tiền thu ở folio này không hoàn được ở folio khác của cùng đặt phòng', async () => {
    const f = await mkFolio();
    const resId = (await ctx.prisma.folio.findUniqueOrThrow({ where: { id: f } })).reservationId!;
    const f2 = (await admin.post(`/api/reservations/${resId}/folios`).send({ label: 'Công ty' }).expect(201)).body.id as string;
    const r = await fo.post(`/api/folios/${f2}/payments`).send({ method: 'CASH', amount: '-50000', reason: REASON });
    expect(r.status).toBe(409);
    expect(r.body.message).toContain('đúng folio đã thu tiền');
    expect(await collected(f2)).toBe(0n);
  });

  it('(8) khoản thu đã huỷ không còn được tính; câu báo nêu số còn hoàn được', async () => {
    const f = await mkFolio();
    const p2 = (await admin.post(`/api/folios/${f}/payments`).send({ method: 'CARD', amount: '300000' }).expect(201)).body;
    await admin.post(`/api/folios/${f}/payments/${p2.id}/void`).send({ reason: 'Quẹt nhầm thẻ của khách khác' }).expect(201);
    const r = await fo.post(`/api/folios/${f}/payments`).send({ method: 'CASH', amount: '-100001', reason: REASON });
    expect(r.status).toBe(409);
    expect(r.body.message).toContain('100.000 đ');
    await fo.post(`/api/folios/${f}/payments`).send({ method: 'CASH', amount: '-100000', reason: REASON }).expect(201);
  });

  it('(9) chuyển công nợ không phải tiền đã thu, không làm tăng số được hoàn', async () => {
    const f = await mkFolio();
    const agent = await ctx.prisma.salesAgent.create({ data: { code: `REG${Date.now() % 100000}`, name: 'Đại lý thử hoàn tiền', kind: 'TA' } });
    await admin.post(`/api/folios/${f}/payments`).send({ method: 'CITY_LEDGER', amount: '500000', agentId: agent.id }).expect(201);
    const r = await fo.post(`/api/folios/${f}/payments`).send({ method: 'CASH', amount: '-200000', reason: REASON });
    expect(r.status).toBe(409);
    await fo.post(`/api/folios/${f}/payments`).send({ method: 'BANK_TRANSFER', amount: '-100000', reason: REASON }).expect(201);
  });

  it('(10) folio điều chỉnh sau trả phòng: hoàn được trong số đặt phòng đã thu, không hơn', async () => {
    const co = addDays(bd as never, 1);
    const g = (await admin.get(`/api/properties/${P}/grid?from=${bd}&to=${co}`).expect(200)).body;
    const free = (g.rooms as GridRoom[]).filter((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE')).reverse()[0];
    const res = (await admin.post('/api/reservations').send({ propertyId: P, walkIn: true, guest: { fullName: 'Khách Hoàn Sau Trả Phòng' }, checkIn: bd, checkOut: co, rooms: [{ roomId: free.id }] }).expect(201)).body;
    const main = res.folios[0].id as string;
    await admin.post(`/api/folios/${main}/charges`).send({ department: 'MINIBAR', gross: '300000', description: 'Minibar' }).expect(201);
    await admin.post(`/api/reservations/${res.id}/check-out`).send({ payments: [{ folioId: main, method: 'CASH', amount: '300000' }], waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    const adj = (await admin.post(`/api/reservations/${res.id}/adjustment-folios`).send({ reason: 'Tính dư minibar, hoàn lại khách' }).expect(201)).body;
    await admin.post(`/api/folios/${adj.id}/adjustments`).send({ department: 'MINIBAR', gross: '-100000', description: 'minibar ghi dư' }).expect(201);
    const over = await admin.post(`/api/folios/${adj.id}/payments`).send({ method: 'CASH', amount: '-300001', reason: REASON });
    expect(over.status).toBe(409);
    await admin.post(`/api/folios/${adj.id}/payments`).send({ method: 'CASH', amount: '-100000', reason: REASON }).expect(201);
    await admin.post(`/api/folios/${adj.id}/close-adjustment`).expect(201);
  });
});
