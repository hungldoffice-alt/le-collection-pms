import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { makeApp } from './helpers';

type Ctx = Awaited<ReturnType<typeof makeApp>>;
type GridRoom = { id: string; number: string; kind: string; nights: { state: string }[] };

/** Khách trả phòng trước kiểm toán đêm: tiền phòng chưa vào folio thì không được trả phòng im lặng. */
describe('Tiền phòng khi trả phòng trước kiểm toán đêm', () => {
  let ctx: Ctx;
  let bd: string;
  const P = 'LE_BOUTIQUE';
  const RATE = 2_800_000n;
  beforeAll(async () => {
    ctx = await makeApp();
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
  });
  afterAll(async () => ctx.app.close());

  const stay = async (nights = 1, rate = RATE, extra: Record<string, unknown> = {}) => {
    const co = addDays(bd, nights);
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${bd}&to=${co}`).expect(200)).body;
    const free = (g.rooms as GridRoom[]).find((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE'))!;
    await ctx.prisma.room.update({ where: { id: free.id }, data: { hkStatus: 'CLEAN' } });
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Tiền Phòng' }, checkIn: bd, checkOut: co, rooms: [{ roomId: free.id, ratePerNight: rate.toString() }], ...extra }).expect(201)).body;
    await ctx.http().post(`/api/reservations/${res.id}/check-in`).send({}).expect(201);
    return { id: res.id as string, folio: res.folios[0].id as string, rr: res.rooms[0].id as string };
  };
  const out = (id: string, body: Record<string, unknown> = {}) => ctx.http().post(`/api/reservations/${id}/check-out`).send(body);
  const charge = (id: string, body: Record<string, unknown>) => ctx.http().post(`/api/reservations/${id}/room-night-charge`).send(body);
  const balance = async (f: string) => (await ctx.http().get(`/api/folios/${f}`).expect(200)).body.totals.balance as string;
  const pay = (folioId: string, amount: string) => ({ payments: [{ folioId, method: 'CASH', amount }] });

  it('chỉ thu minibar thì bị chặn và không ghi khoản thu nào; thu đủ rồi mới trả phòng được', async () => {
    const s = await stay();
    await ctx.http().post(`/api/folios/${s.folio}/charges`).send({ department: 'MINIBAR', gross: '120000', description: 'Minibar' }).expect(201);
    const no = await out(s.id, pay(s.folio, '120000')).expect(409);
    expect(no.body).toMatchObject({ code: 'ROOM_NIGHT_PENDING', nights: [{ date: bd, amount: RATE.toString() }] });
    expect(await ctx.prisma.payment.count({ where: { folioId: s.folio } })).toBe(0);
    expect((await ctx.http().get(`/api/reservations/${s.id}/overview`).expect(200)).body.pendingNights).toEqual([{ date: bd, amount: RATE.toString() }]);

    await charge(s.id, { mode: 'FULL' }).expect(201);
    expect(await balance(s.folio)).toBe((RATE + 120000n).toString());
    expect((await ctx.http().get(`/api/reservations/${s.id}/overview`).expect(200)).body.pendingNights).toEqual([]);
    await charge(s.id, { mode: 'FULL' }).expect(409); // không ghi hai lần
    await out(s.id, pay(s.folio, '120000')).expect(409); // còn nợ tiền phòng
    await out(s.id, pay(s.folio, (RATE + 120000n).toString())).expect(201);
  });

  it('thu một phần: bắt buộc lý do, nhỏ hơn tiền phòng, ghi nhật ký nhạy cảm', async () => {
    const s = await stay();
    await charge(s.id, { mode: 'PARTIAL', amount: '1400000' }).expect(400);
    await charge(s.id, { mode: 'PARTIAL', amount: '1400000', reason: 'ngắn' }).expect(400);
    await charge(s.id, { mode: 'PARTIAL', amount: RATE.toString(), reason: 'Khách dùng phòng nửa ngày' }).expect(400);
    await charge(s.id, { mode: 'PARTIAL', amount: '0', reason: 'Khách dùng phòng nửa ngày' }).expect(400);
    await charge(s.id, { mode: 'PARTIAL', amount: '1400000', reason: 'Khách dùng phòng nửa ngày' }).expect(201);
    expect(await balance(s.folio)).toBe('1400000');
    await out(s.id, pay(s.folio, '1400000')).expect(201);
    expect(await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'reservation.room_night_charge', entityId: s.id } })).toMatchObject({ sensitive: true, after: { mode: 'PARTIAL', due: RATE.toString(), charged: '1400000', reason: 'Khách dùng phòng nửa ngày' } });
  });

  it('miễn: bắt buộc lý do, số tiền miễn vào nhật ký', async () => {
    const s = await stay();
    await out(s.id, { waiveRoomNightReason: 'ngắn' }).expect(400);
    await out(s.id, { waiveRoomNightReason: '              ' }).expect(409);
    await out(s.id, { waiveRoomNightReason: 'Khách đi sớm vì chuyến bay đổi giờ' }).expect(201);
    expect(await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'reservation.check_out', entityId: s.id } })).toMatchObject({ sensitive: true, after: { roomNightsWaived: bd, waivedAmount: RATE.toString(), waiveReason: 'Khách đi sớm vì chuyến bay đổi giờ' } });
  });

  it('phòng giá 0 trả phòng như cũ, không hỏi', async () => {
    const s = await stay(1, 0n);
    await out(s.id).expect(201);
  });

  it('kiểm toán đêm trễ: đêm đã qua theo lịch cũng phải thu; đêm chưa tới thì không', async () => {
    const s = await stay(3);
    const { pendingStayNights } = await import('../src/reservations/stay-night');
    const due = async (today: string) => (await pendingStayNights(ctx.prisma, s.id, bd, today)).map((n) => n.date);
    expect(await due(bd)).toEqual([bd]);
    expect(await due(addDays(bd, 2))).toEqual([bd, addDays(bd, 1)]);
    await out(s.id, { waiveRoomNightReason: 'Dọn dữ liệu kiểm thử' }).expect(201);
  });

  // để cuối: chạy kiểm toán đêm làm ngày kinh doanh đổi
  it('huỷ trả phòng rồi ở lại: kiểm toán đêm không ghi trùng đêm đã thu đủ, và thay khoản thu một phần bằng đủ đêm', async () => {
    const full = await stay(2);
    const part = await stay(2);
    await charge(full.id, { mode: 'FULL' }).expect(201);
    await charge(part.id, { mode: 'PARTIAL', amount: '1000000', reason: 'Khách dùng phòng nửa ngày' }).expect(201);
    await out(full.id, pay(full.folio, RATE.toString())).expect(201);
    await out(part.id, pay(part.folio, '1000000')).expect(201);
    for (const s of [full, part]) await ctx.http().post(`/api/reservations/${s.id}/undo-check-out`).send({ reason: 'Khách ở lại' }).expect(201);

    const pre = (await ctx.http().get(`/api/properties/${P}/night-audit/preview`).expect(200)).body;
    expect(pre.pendingDepartures).toEqual([]);
    await ctx.http().post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }).expect(201);
    expect(await ctx.prisma.folioLine.count({ where: { sourceKey: `ROOM:${full.rr}:${bd}` } })).toBe(1);
    expect(await balance(full.folio)).toBe('0');
    expect(await balance(part.folio)).toBe((RATE - 1000000n).toString());

    // sáng hôm sau đêm cũ đã ghi, chỉ còn đêm mới của ngày kinh doanh mới
    const next = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    expect(toDbDate(next) > toDbDate(bd)).toBe(true);
    expect((await out(full.id).expect(409)).body.nights.map((n: { date: string }) => n.date)).toEqual([next]);
  });
});
