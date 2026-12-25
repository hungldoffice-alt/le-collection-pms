import { addDays } from '@lc/shared';
import { makeApp } from './helpers';

type GridRoom = { id: string; number: string; kind: string; nights: { state: string }[] };
type Warning = { kind: string; items: { id: string; ref: string; text: string }[] };

/** Hotel Status (house count) và kiểm tra trước Night Audit theo Smile PMS. */
describe('Hotel Status và kiểm tra trước Night Audit', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  let bd: string;
  beforeAll(async () => {
    ctx = await makeApp();
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  it('house count khớp danh sách phòng; khách đang ở hiện số người', async () => {
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${bd}&to=${addDays(bd, 1)}`).expect(200)).body;
    // phòng cuối danh sách: tránh phòng cố định mà các bộ test khác dùng
    const room = (g.rooms as GridRoom[]).filter((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE')).reverse()[0];
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Giá Không' }, checkIn: bd, checkOut: addDays(bd, 1), adults: 3, children: 1, rooms: [{ roomId: room.id, ratePerNight: '0' }] }).expect(201)).body;
    await ctx.prisma.room.update({ where: { id: room.id }, data: { hkStatus: 'INSPECTED' } });
    await ctx.http().post(`/api/reservations/${res.id}/check-in`).expect(201);

    const hs = (await ctx.http().get(`/api/properties/${P}/hotel-status`).expect(200)).body;
    expect(hs.businessDate).toBe(bd);
    const s = hs.summary;
    expect(s.total).toBe(hs.rooms.length);
    expect(s.vacantClean + s.vacantDirty + s.occupied + s.outOfOrder + s.outOfService).toBeGreaterThanOrEqual(s.total - s.outOfService);
    expect(s.occupiedClean + s.occupiedDirty).toBe(s.occupied);
    // công suất đêm nay cùng số với Trang chủ lễ tân (gồm khách sắp đến)
    const ws = (await ctx.http().get(`/api/properties/${P}/workspace/FO`).expect(200)).body;
    const occ = ws.stats.find((x: { key: string }) => x.key === 'occ');
    expect(occ).toMatchObject({ value: String(s.occupancyPct) });
    expect(occ.sub).toContain(`${s.sold}/${s.sellable} `);
    const mine = hs.rooms.find((r: { id: string }) => r.id === room.id);
    expect(mine).toMatchObject({ reservationId: res.id, inHouse: { adults: 3, children: 1, checkOut: addDays(bd, 1) } });
    expect(s.guests.adults).toBeGreaterThanOrEqual(3);

    // giá 0 và khách trả phòng ngày mai còn nợ: cảnh báo nhưng không chặn
    let pv = (await ctx.http().get(`/api/properties/${P}/night-audit/preview`).expect(200)).body;
    const zero = (pv.warnings as Warning[]).find((w) => w.kind === 'ZERO_RATE');
    expect(zero?.items.map((x) => x.ref)).toContain(res.code);
    expect(pv.warningCount).toBeGreaterThan(0);

    const folio = await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: res.id } });
    await ctx.http().post(`/api/folios/${folio.id}/charges`).send({ department: 'FB_FOOD', gross: '150000', description: 'Ăn tối' }).expect(201);
    pv = (await ctx.http().get(`/api/properties/${P}/night-audit/preview`).expect(200)).body;
    const due = (pv.warnings as Warning[]).find((w) => w.kind === 'DUE_OUT_BALANCE');
    expect(due?.items.find((x) => x.ref === res.code)?.text).toContain('150.000');

    // dọn: huỷ trong ngày dòng phí rồi trả phòng
    const line = await ctx.prisma.folioLine.findFirstOrThrow({ where: { folioId: folio.id } });
    await ctx.http().post(`/api/folio-lines/${line.id}/rebate`).send({ reason: 'dọn dữ liệu thử' }).expect(201);
    await ctx.http().post(`/api/reservations/${res.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    pv = (await ctx.http().get(`/api/properties/${P}/night-audit/preview`).expect(200)).body;
    expect(((pv.warnings as Warning[]).find((w) => w.kind === 'ZERO_RATE')?.items ?? []).map((x) => x.ref)).not.toContain(res.code);
  });

  it('phòng báo hỏng có mã lệnh hỏng để trả lại phục vụ ngay trên sơ đồ phòng', async () => {
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${bd}&to=${addDays(bd, 1)}`).expect(200)).body;
    const room = (g.rooms as GridRoom[]).filter((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE')).reverse()[1];
    const ooo = (await ctx.http().post(`/api/rooms/${room.id}/out-of-order`).send({ from: bd, to: addDays(bd, 1), reason: 'Hỏng điều hoà' }).expect(201)).body;
    let hs = (await ctx.http().get(`/api/properties/${P}/hotel-status`).expect(200)).body;
    let mine = hs.rooms.find((r: { id: string }) => r.id === room.id);
    expect(mine).toMatchObject({ frontStatus: 'OUT_OF_ORDER', outOfOrderId: ooo.id, departing: null });
    await ctx.http().post(`/api/out-of-orders/${ooo.id}/return`).expect(201);
    hs = (await ctx.http().get(`/api/properties/${P}/hotel-status`).expect(200)).body;
    mine = hs.rooms.find((r: { id: string }) => r.id === room.id);
    expect(mine.frontStatus).toBe('VACANT');
    expect(mine.outOfOrderId).toBeNull();
  });
});
