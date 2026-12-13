import { makeApp, room, window } from './helpers';

describe('Folio: tách net / phí phục vụ / VAT, giảm trừ không sửa dòng cũ', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let folioId: string;
  beforeAll(async () => {
    ctx = await makeApp();
    const r = await room(ctx.prisma, 'LE_LODGE', 'T01');
    const res = await ctx.http().post('/api/reservations').send({ propertyId: 'LE_LODGE', guest: { fullName: 'Lê C' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201);
    folioId = res.body.folios[0].id;
  });
  afterAll(async () => ctx.app.close());

  it('ghi tiền phòng 1.134.000 ⇒ 1.000.000 + 50.000 + 84.000, USALI ROOMS, TK 5113', async () => {
    const l = await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'ROOM', gross: '1134000', description: 'Tiền phòng đêm 1' }).expect(201);
    expect(l.body).toMatchObject({ net: '1000000', serviceCharge: '50000', vat: '84000', gross: '1134000', usaliDept: 'ROOMS', revenueAccount: '5113', vatBp: 800, serviceChargeBp: 500 });
  });

  it('đồ uống có cồn dùng VAT 10%; bồi thường không phí phục vụ, không VAT, TK 711', async () => {
    const a = await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'FB_ALCOHOL', gross: '1155000', description: 'Rượu vang' }).expect(201);
    expect(a.body).toMatchObject({ net: '1000000', serviceCharge: '50000', vat: '105000', usaliDept: 'FB' });
    const d = await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'DAMAGE', gross: '300000', description: 'Vỡ cốc' }).expect(201);
    expect(d.body).toMatchObject({ net: '300000', serviceCharge: '0', vat: '0', revenueAccount: '711', usaliDept: 'MISC' });
  });

  it('giảm trừ tạo dòng âm mới, không vượt quá phần còn lại', async () => {
    const l = await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'SPA', gross: '567000', description: 'Massage 60′' }).expect(201);
    const r1 = await ctx.http().post(`/api/folio-lines/${l.body.id}/rebate`).send({ reason: 'Khách phàn nàn', amount: '113400' }).expect(201);
    expect(r1.body).toMatchObject({ type: 'REBATE', gross: '-113400', reversalOfId: l.body.id });
    expect(BigInt(r1.body.net) + BigInt(r1.body.serviceCharge) + BigInt(r1.body.vat)).toBe(-113400n);
    await ctx.http().post(`/api/folio-lines/${l.body.id}/rebate`).send({ reason: 'Quá số còn lại', amount: '500000' }).expect(400);
    await ctx.http().post(`/api/folio-lines/${l.body.id}/rebate`).send({ reason: 'Hoàn phần còn lại' }).expect(201);
    const orig = await ctx.prisma.folioLine.findUniqueOrThrow({ where: { id: l.body.id } });
    expect(orig.gross).toBe(567000n); // dòng gốc không bị sửa
  });

  it('sau Night Audit, giảm trừ thành ADJUSTMENT ở ngày kinh doanh mới', async () => {
    const l = await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'MINIBAR', gross: '113400', description: 'Minibar' }).expect(201);
    const audit = await ctx.prisma.nightAudit.create({ data: { propertyId: 'LE_LODGE', businessDate: new Date('2026-12-01T00:00:00Z'), status: 'COMPLETED' } });
    await ctx.prisma.folioLine.update({ where: { id: l.body.id }, data: { nightAuditId: audit.id } });
    const adj = await ctx.http().post(`/api/folio-lines/${l.body.id}/rebate`).send({ reason: 'Ghi nhầm (ghi rõ lý do)' }).expect(201);
    expect(adj.body.type).toBe('ADJUSTMENT');
    expect(await ctx.prisma.auditLog.count({ where: { entityId: adj.body.id, sensitive: true } })).toBe(1);
  });

  it('tổng folio cộng đúng', async () => {
    const f = await ctx.http().get(`/api/folios/${folioId}`).expect(200);
    const t = f.body.totals;
    expect(BigInt(t.net) + BigInt(t.serviceCharge) + BigInt(t.vat)).toBe(BigInt(t.gross));
    expect(t.balance).toBe(t.gross);
  });

  it('nhật ký in folio giao khách: ghi mỗi lần in, chỉ đếm bản chốt để ghi "bản in lại"', async () => {
    const prints = async () => (await ctx.http().get(`/api/folios/${folioId}/prints`).expect(200)).body;
    expect(await prints()).toMatchObject({ final: false, finalPrints: 0, last: null });
    await ctx.http().post(`/api/folios/${folioId}/prints`).send({ lang: 'both' }).expect(201);
    expect((await prints()).finalPrints).toBe(0); // folio đang mở: bảng kê, chưa phải bản chốt
    await ctx.http().post(`/api/folios/${folioId}/prints`).send({ lang: 'fr' }).expect(400);
    await ctx.prisma.folio.update({ where: { id: folioId }, data: { status: 'CLOSED' } });
    try {
      const r = await ctx.http().post(`/api/folios/${folioId}/prints`).send({ lang: 'vi' }).expect(201);
      expect(r.body).toMatchObject({ final: true, finalPrints: 1 });
      expect(r.body.last.actor).toBeTruthy();
      const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'folio.print', entityId: folioId }, orderBy: { id: 'desc' } });
      expect(log.after).toEqual({ final: true, lang: 'vi' });
      const f = await ctx.http().get(`/api/folios/${folioId}`).expect(200);
      expect(f.body).toMatchObject({ billTo: null, einvoice: { einvoiceLookupCode: null } });
    } finally {
      await ctx.prisma.folio.update({ where: { id: folioId }, data: { status: 'OPEN' } });
    }
  });

  it('từ chối số thập phân và bộ phận lạ', async () => {
    await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'ROOM', gross: '1000.5', description: 'x' }).expect(400);
    await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'CASINO', gross: '1000', description: 'x' }).expect(400);
  });
});
