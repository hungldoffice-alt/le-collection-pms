import { addDays } from '@lc/shared';
import { client, login, makeApp } from './helpers';

/** Phiếu ăn sáng: nhà hàng soát theo phòng, vượt tiêu chuẩn thì tính vào folio */
describe('Ăn sáng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_LODGE';
  const PW = 'MatKhau@123';
  let bd: string;
  let fnb: ReturnType<typeof client>;
  let bb: string;
  let ro: string;
  const stay = async (ratePlanId: string | undefined, roomNo: number, adults: number, children = 0) => {
    const a = ctx.http();
    const rooms = await ctx.prisma.room.findMany({ where: { propertyId: P, isActive: true }, orderBy: { number: 'asc' } });
    const room = rooms[roomNo];
    const r = (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: `Khách ăn sáng ${roomNo}` }, checkIn: bd, checkOut: addDays(bd, 2), adults, children, ...(ratePlanId ? { ratePlanId } : { rooms: undefined }), rooms: [{ roomId: room.id, ...(ratePlanId ? {} : { ratePerNight: '1000000' }) }] }).expect(201)).body;
    await a.post(`/api/reservations/${r.id}/check-in`).expect(201);
    // giả lập khách đã ở đêm hôm trước
    await ctx.prisma.reservation.update({ where: { id: r.id }, data: { checkIn: new Date(addDays(bd, -1) + 'T00:00:00Z') } });
    return r;
  };

  beforeAll(async () => {
    ctx = await makeApp();
    const a = ctx.http();
    await a.post('/api/users').send({ username: 'bf.fnb', fullName: 'Nhà hàng Lodge', password: PW, roles: [{ role: 'FNB', propertyId: P }] }).expect(201);
    fnb = client(ctx.app, await login(ctx.app, 'bf.fnb', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    const s = Date.now() % 100000;
    bb = (await a.post(`/api/properties/${P}/rate-plans`).send({ code: `BF${s}`, name: 'Kèm ăn sáng', mealPlan: 'BB' }).expect(201)).body.id;
    await a.put(`/api/rate-plans/${bb}/packages`).send({ packages: [{ department: 'FB_FOOD', name: 'Ăn sáng', adultAmount: '150000', childAmount: '75000' }] }).expect(200);
    ro = (await a.post(`/api/properties/${P}/rate-plans`).send({ code: `RO${s}`, name: 'Chỉ phòng', mealPlan: 'RO' }).expect(201)).body.id;
  });
  afterAll(async () => ctx.app.close());

  it('danh sách sáng nay theo tiêu chuẩn; soát đủ thì không tính tiền, vượt thì ghi folio theo giá gói', async () => {
    const r = await stay(bb, 0, 2, 1);
    const l = (await fnb.get(`/api/properties/${P}/breakfast`).expect(200)).body;
    expect(l.date).toBe(bd);
    const row = l.rows.find((x: { reservationId: string }) => x.reservationId === r.id);
    expect(row).toMatchObject({ included: true, entitled: { adults: 2, children: 1 }, served: { adults: 0, children: 0 } });

    const c1 = (await fnb.post(`/api/properties/${P}/breakfast/checks`).send({ reservationId: r.id, date: bd, adults: 2, children: 1 }).expect(201)).body;
    expect(c1).toMatchObject({ extraAdults: 0, extraChildren: 0, extraAmount: '0', folioLineId: null });
    // quay lại thêm 1 người lớn: vượt tiêu chuẩn, tính 150.000 vào folio
    const c2 = (await fnb.post(`/api/properties/${P}/breakfast/checks`).send({ reservationId: r.id, date: bd, adults: 1 }).expect(201)).body;
    expect(c2).toMatchObject({ extraAdults: 1, extraAmount: '150000' });
    const line = await ctx.prisma.folioLine.findUniqueOrThrow({ where: { id: c2.folioLineId } });
    expect(line).toMatchObject({ department: 'FB_FOOD', gross: 150000n });
    // lượt đã tính tiền không bỏ được; lượt không tính tiền thì bỏ được
    await fnb.delete(`/api/breakfast-checks/${c2.id}`).expect(409);
    await fnb.delete(`/api/breakfast-checks/${c1.id}`).expect(200);
  });

  it('giá chỉ phòng: ăn sáng tính tiền, cần giá nếu không có gói; ngày ngoài hôm nay/hôm qua bị từ chối', async () => {
    const r = await stay(ro, 1, 2);
    const row = (await fnb.get(`/api/properties/${P}/breakfast`).expect(200)).body.rows.find((x: { reservationId: string }) => x.reservationId === r.id);
    expect(row).toMatchObject({ included: false, entitled: { adults: 0, children: 0 } });
    await fnb.post(`/api/properties/${P}/breakfast/checks`).send({ reservationId: r.id, date: bd, adults: 2 }).expect(400);
    const c = (await fnb.post(`/api/properties/${P}/breakfast/checks`).send({ reservationId: r.id, date: bd, adults: 2, extraPrice: '120000' }).expect(201)).body;
    expect(c).toMatchObject({ extraAdults: 2, extraAmount: '240000' });
    await fnb.post(`/api/properties/${P}/breakfast/checks`).send({ reservationId: r.id, date: addDays(bd, 1), adults: 1, extraPrice: '1' }).expect(400);
  });

  it('phiếu in cho khách: mỗi buổi sáng một phiếu, đánh dấu đã dùng', async () => {
    const r = await stay(bb, 2, 2);
    await fnb.post(`/api/properties/${P}/breakfast/checks`).send({ reservationId: r.id, date: bd, adults: 2 }).expect(201);
    const v = (await ctx.http().get(`/api/reservations/${r.id}/breakfast-vouchers`).expect(200)).body;
    expect(v.included).toBe(true);
    expect(v.vouchers.map((x: { date: string; used: boolean }) => [x.date, x.used])).toEqual([[bd, true], [addDays(bd, 1), false], [addDays(bd, 2), false]]);
  });
});
