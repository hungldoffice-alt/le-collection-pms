import { toDbDate } from '@lc/shared';
import { makeApp } from './helpers';

/** Hết giảm thuế GTGT (31/12/2026): thuế suất đi theo ngày khách dùng dịch vụ, không theo ngày bấm máy. */
describe('Chuyển thuế GTGT từ 8% sang 10%', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_GARDEN';
  const setDay = (d: string) => ctx.prisma.property.update({ where: { id: P }, data: { businessDate: toDbDate(d) } });
  const used: string[] = [];
  const freeRoom = async () => {
    const r = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P, isActive: true, kind: 'STANDARD', id: { notIn: used } }, orderBy: { number: 'desc' } });
    used.push(r.id);
    return r;
  };
  const prev = process.env.VAT_REDUCTION_UNTIL;
  beforeAll(async () => {
    delete process.env.VAT_REDUCTION_UNTIL; // dùng ngày hết hạn thật
    ctx = await makeApp();
  });
  afterAll(async () => {
    process.env.VAT_REDUCTION_UNTIL = prev;
    await ctx.app.close();
  });
  const charge = async (folioId: string) => (await ctx.http().post(`/api/folios/${folioId}/charges`).send({ department: 'MINIBAR', gross: '113400', description: 'Nước' }).expect(201)).body;

  it('folio: 31/12 ghi 8%, 01/01 ghi 10%; màn cơ sở báo đúng mức đang áp; điều chỉnh kỳ ở cũ vẫn 8%', async () => {
    await setDay('2026-12-31');
    const r = await freeRoom();
    const stay = async (name: string, roomId: string, checkIn: string, checkOut: string) =>
      (await ctx.http().post('/api/reservations').send({ propertyId: P, walkIn: true, guest: { fullName: name }, checkIn, checkOut, rooms: [{ roomId }] }).expect(201)).body;
    const old = await stay('Khách Cuối Năm', r.id, '2026-12-31', '2027-01-01');
    const main = old.folios[0].id as string;
    expect((await charge(main)).vatBp).toBe(800);
    const rate = async () => (await ctx.http().get('/api/config/properties').expect(200)).body.find((p: { id: string }) => p.id === P);
    expect(await rate()).toMatchObject({ defaultVatBp: 800, effectiveVatBp: 800 });
    await ctx.http().post(`/api/reservations/${old.id}/check-out`).send({ payments: [{ folioId: main, method: 'CASH', amount: '113400' }], waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);

    await setDay('2027-01-02');
    expect(await rate()).toMatchObject({ defaultVatBp: 800, effectiveVatBp: 1000 });
    const adj = (await ctx.http().post(`/api/reservations/${old.id}/adjustment-folios`).send({ reason: 'Thu sót đồ uống đêm 31/12' }).expect(201)).body;
    const line = (extra: object = {}) => ctx.http().post(`/api/folios/${adj.id}/adjustments`).send({ department: 'FB_FOOD', gross: '113400', description: 'ăn tối 31/12', ...extra });
    const l = (await line().expect(201)).body;
    // thuế theo kỳ ở, doanh thu ghi vào ngày kinh doanh hiện tại
    expect(l).toMatchObject({ vatBp: 800, net: '100000', serviceCharge: '5000', vat: '8400' });
    expect(l.businessDate.slice(0, 10)).toBe('2027-01-02');
    expect((await line({ serviceDate: '2026-12-31' }).expect(201)).body.vatBp).toBe(800);
    await line({ serviceDate: '2027-01-02' }).expect(400);
    await line({ serviceDate: '2026-12-30' }).expect(400);
    // rượu vẫn 10% ở mọi ngày
    expect((await line({ department: 'FB_ALCOHOL' }).expect(201)).body.vatBp).toBe(1000);

    const cur = await stay('Khách Năm Mới', (await freeRoom()).id, '2027-01-02', '2027-01-03');
    expect((await charge(cur.folios[0].id)).vatBp).toBe(1000);
  });

  it('kỳ ở qua giao thừa: dòng điều chỉnh lấy thuế theo ngày dịch vụ, không chọn thì theo đêm cuối', async () => {
    await setDay('2026-12-31');
    const r = await freeRoom();
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, walkIn: true, guest: { fullName: 'Khách Giao Thừa' }, checkIn: '2026-12-31', checkOut: '2027-01-02', rooms: [{ roomId: r.id }] }).expect(201)).body;
    await setDay('2027-01-02');
    await ctx.prisma.reservation.update({ where: { id: res.id }, data: { status: 'CHECKED_OUT' } });
    const adj = (await ctx.http().post(`/api/reservations/${res.id}/adjustment-folios`).send({ reason: 'Điều chỉnh qua giao thừa' }).expect(201)).body;
    const vat = async (extra: object) => (await ctx.http().post(`/api/folios/${adj.id}/adjustments`).send({ department: 'ROOM', gross: '-100000', description: 'giảm tiền phòng', ...extra }).expect(201)).body.vatBp;
    expect(await vat({})).toBe(1000);
    expect(await vat({ serviceDate: '2026-12-31' })).toBe(800);
  });

  it('đơn mua lập lúc 8%, hoá đơn giao hàng năm 2027 ghi 10%: nhận theo thuế suất trên hoá đơn', async () => {
    await setDay('2027-01-02');
    const a = ctx.http();
    const wh = await ctx.prisma.warehouse.findFirstOrThrow({ where: { propertyId: P } });
    const item = (await a.post('/api/stock-items').send({ code: 'VAT-SW-1', name: 'Gạo thử thuế', unit: 'kg', group: 'FOOD', inventoryAccount: '152' }).expect(201)).body.id;
    const supplierId = (await a.post('/api/accounting/suppliers').send({ code: 'NCC-VATSW', name: 'NCC đổi thuế' }).expect(201)).body.id;
    const po = (await a.post('/api/purchase-orders').send({ supplierId, warehouseId: wh.id, vatRateBp: 800, lines: [{ itemId: item, qty: '10', unitPrice: '200000' }] }).expect(201)).body;
    const got = (await a.post(`/api/purchase-orders/${po.id}/receive`).send({ invoiceSerial: '1C27TAA', invoiceNo: '2701', invoiceDate: '2027-01-02', vatRateBp: 1000, vat: '200000', lines: [{ poLineId: po.lines[0].id, qty: '10' }] }).expect(201)).body;
    expect(got.doc).toMatchObject({ net: '2000000', vat: '200000', vatRateBp: 1000 });
  });
});
