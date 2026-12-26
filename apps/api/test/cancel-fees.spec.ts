import { addDays } from '@lc/shared';
import { client, login, makeApp } from './helpers';

/** Phí huỷ / không đến theo chính sách mã giá */
describe('Phí huỷ và phí không đến', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  let bd: string;
  let fo: ReturnType<typeof client>;
  let flex: string;
  let nrf: string;
  let rooms: { id: string }[];
  let n = 0;
  const book = async (checkIn: string, nights: number, ratePlanId: string) => {
    const r = rooms[n++ % rooms.length];
    return (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: `Khách phí ${n}` }, checkIn, checkOut: addDays(checkIn, nights), adults: 2, ratePlanId, rooms: [{ roomId: r.id }] }).expect(201)).body;
  };
  const feeLines = (resId: string) => ctx.prisma.folioLine.findMany({ where: { department: 'CANCEL_FEE', folio: { reservationId: resId } } });

  beforeAll(async () => {
    ctx = await makeApp();
    const a = ctx.http();
    await a.post('/api/users').send({ username: 'fee.fo', fullName: 'Lễ tân Garden', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    fo = client(ctx.app, await login(ctx.app, 'fee.fo', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    const s = Date.now() % 100000;
    flex = (await a.post(`/api/properties/${P}/rate-plans`).send({ code: `FLX${s}`, name: 'Linh hoạt', refundable: true, cancelFreeDays: 3, cancelFeeNights: 1, noShowFeeNights: 2 }).expect(201)).body.id;
    nrf = (await a.post(`/api/properties/${P}/rate-plans`).send({ code: `NR${s}`, name: 'Không hoàn huỷ', refundable: false }).expect(201)).body.id;
    rooms = await ctx.prisma.room.findMany({ where: { propertyId: P, isActive: true, kind: 'STANDARD' }, orderBy: { number: 'desc' }, take: 6 });
  });
  afterAll(async () => ctx.app.close());

  it('huỷ sớm miễn phí; huỷ muộn thu đêm đầu, lễ tân không giảm được, phí ghi folio không VAT', async () => {
    const early = await book(addDays(bd, 150), 2, flex);
    const q0 = (await fo.get(`/api/reservations/${early.id}/cancel-fee?kind=CANCEL`).expect(200)).body;
    expect(q0).toMatchObject({ free: true, amount: '0', nights: 0 });
    await fo.post(`/api/reservations/${early.id}/cancel`).send({ reason: 'đổi lịch', feeAmount: '0' }).expect(201);
    expect(await feeLines(early.id)).toHaveLength(0);

    const late = await book(addDays(bd, 1), 3, flex);
    const q = (await fo.get(`/api/reservations/${late.id}/cancel-fee?kind=CANCEL`).expect(200)).body;
    const rate = (await ctx.prisma.reservationRoom.findFirstOrThrow({ where: { reservationId: late.id }, include: { nightRates: true } }));
    const first = rate.nightRates.sort((x, y) => +x.night - +y.night)[0]?.rate ?? rate.ratePerNight;
    expect(q).toMatchObject({ free: false, nights: 1, amount: first.toString() });
    await fo.post(`/api/reservations/${late.id}/cancel`).send({ reason: 'khách bận', feeAmount: '1' }).expect(403);
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: late.id } })).status).toBe('CONFIRMED');
    await fo.post(`/api/reservations/${late.id}/cancel`).send({ reason: 'khách bận', feeAmount: q.amount }).expect(201);
    const [line] = await feeLines(late.id);
    expect(line).toMatchObject({ gross: BigInt(q.amount), net: BigInt(q.amount), vat: 0n, serviceCharge: 0n, revenueAccount: '711' });
  });

  it('giá không hoàn huỷ thu cả kỳ; quản lý được miễn phí', async () => {
    const r = await book(addDays(bd, 160), 3, nrf);
    const q = (await ctx.http().get(`/api/reservations/${r.id}/cancel-fee?kind=CANCEL`).expect(200)).body;
    expect(q.nights).toBe(3);
    expect(BigInt(q.amount)).toBeGreaterThan(0n);
    await ctx.http().post(`/api/reservations/${r.id}/cancel`).send({ reason: 'quản lý miễn phí', feeAmount: '0' }).expect(201);
    expect(await feeLines(r.id)).toHaveLength(0);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'reservation.cancel', entityId: r.id } });
    expect(log.after).toMatchObject({ fee: '0', policyFee: q.amount });
  });

  // 26/12/2026 (QĐ-04): trước đây bỏ trống phí thì đánh dấu được mà không thu. Nay chính sách có phí mà thiếu số phí thì bị từ chối.
  it('không đến thu theo số đêm của chính sách; bỏ trống phí thì bị từ chối, đặt phòng còn nguyên', async () => {
    const r = await book(bd, 3, flex);
    const q = (await fo.get(`/api/reservations/${r.id}/cancel-fee?kind=NO_SHOW`).expect(200)).body;
    expect(q.nights).toBe(2);
    await fo.post(`/api/reservations/${r.id}/no-show`).send({ reason: 'không liên lạc được', feeAmount: q.amount }).expect(201);
    expect((await feeLines(r.id))[0].gross).toBe(BigInt(q.amount));

    const r2 = await book(bd, 1, flex);
    const miss = await fo.post(`/api/reservations/${r2.id}/no-show`).send({}).expect(400);
    expect(miss.body.message).toMatch(/Chưa đánh dấu không đến được: chính sách thu/);
    expect(await feeLines(r2.id)).toHaveLength(0);
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: r2.id } })).status).toBe('CONFIRMED');
  });
});
