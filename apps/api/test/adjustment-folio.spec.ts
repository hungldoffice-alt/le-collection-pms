import { addDays } from '@lc/shared';
import { makeApp } from './helpers';

type GridRoom = { id: string; number: string; kind: string; nights: { state: string }[] };

/** Folio điều chỉnh sau trả phòng: ghi phần chênh mà không mở lại folio đã đóng, không xuất hoá đơn mới. */
describe('Folio điều chỉnh sau trả phòng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  let bd: string;
  beforeAll(async () => {
    ctx = await makeApp();
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const folio = async (id: string) => (await ctx.http().get(`/api/folios/${id}`).expect(200)).body;

  it('chỉ mở cho đặt phòng đã trả phòng; ghi thu thêm và giảm; đóng khi số dư 0, không tự xuất hoá đơn', async () => {
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${bd}&to=${addDays(bd, 1)}`).expect(200)).body;
    const [a] = (g.rooms as GridRoom[]).filter((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE')).reverse();
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, walkIn: true, guest: { fullName: 'Khách Điều Chỉnh' }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: a.id }] }).expect(201)).body;
    const main = res.folios[0].id as string;
    await ctx.http().post(`/api/folios/${main}/charges`).send({ department: 'MINIBAR', gross: '100000', description: 'Bia' }).expect(201);

    // còn ở thì không mở folio điều chỉnh
    await ctx.http().post(`/api/reservations/${res.id}/adjustment-folios`).send({ reason: 'thử khi khách còn ở' }).expect(409);
    await ctx.http().post(`/api/reservations/${res.id}/check-out`).send({ payments: [{ folioId: main, method: 'CASH', amount: '100000' }], waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);

    // lý do quá ngắn bị từ chối
    await ctx.http().post(`/api/reservations/${res.id}/adjustment-folios`).send({ reason: 'ngắn' }).expect(400);
    const adj = (await ctx.http().post(`/api/reservations/${res.id}/adjustment-folios`).send({ reason: 'Khớp ASTA: ăn uống bỏ sót' }).expect(201)).body;
    expect(adj).toMatchObject({ label: 'Điều chỉnh sau trả phòng', status: 'OPEN', adjustmentReason: 'Khớp ASTA: ăn uống bỏ sót' });
    // folio thường không nhận dòng điều chỉnh; folio điều chỉnh nhận cả số âm
    await ctx.http().post(`/api/folios/${main}/adjustments`).send({ department: 'FB_FOOD', gross: '50000', description: 'thử folio đã đóng' }).expect(409);
    await ctx.http().post(`/api/folios/${adj.id}/adjustments`).send({ department: 'FB_FOOD', gross: '330000', description: 'ăn uống bỏ sót' }).expect(201);
    const minus = (await ctx.http().post(`/api/folios/${adj.id}/adjustments`).send({ department: 'ROOM', gross: '-200000', description: 'tiền phòng ghi dư' }).expect(201)).body;
    expect(minus).toMatchObject({ type: 'ADJUSTMENT', gross: '-200000' });
    expect(BigInt(minus.net) + BigInt(minus.serviceCharge) + BigInt(minus.vat)).toBeLessThan(0n);
    await ctx.http().post(`/api/folios/${adj.id}/adjustments`).send({ department: 'ROOM', gross: '0', description: 'không' }).expect(400);

    // còn số dư thì không đóng được; thu đủ rồi đóng, không đặt mốc tự xuất hoá đơn
    await ctx.http().post(`/api/folios/${adj.id}/close-adjustment`).expect(409);
    await ctx.http().post(`/api/folios/${adj.id}/payments`).send({ method: 'BANK_TRANSFER', amount: '130000', reference: 'CK khớp ASTA' }).expect(201);
    expect((await folio(adj.id)).totals.balance).toBe('0');
    await ctx.http().post(`/api/folios/${adj.id}/close-adjustment`).expect(201);
    const closed = await ctx.prisma.folio.findUniqueOrThrow({ where: { id: adj.id } });
    expect(closed).toMatchObject({ status: 'CLOSED', closedAt: null });
    await ctx.http().post(`/api/folios/${adj.id}/adjustments`).send({ department: 'ROOM', gross: '1000', description: 'sau khi đóng' }).expect(409);

    const ov = (await ctx.http().get(`/api/reservations/${res.id}/overview`).expect(200)).body;
    expect(ov.folios.find((f: { id: string }) => f.id === adj.id)).toMatchObject({ adjustment: 'Khớp ASTA: ăn uống bỏ sót', status: 'CLOSED' });
    expect(await ctx.prisma.auditLog.count({ where: { entityId: adj.id, action: { in: ['folio.adjustment_open', 'folio.adjustment_close'] } } })).toBe(2);
  });
});
