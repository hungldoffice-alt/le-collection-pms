import { addDays } from '@lc/shared';
import { makeApp, window } from './helpers';

type Row = { line: number; fullName: string; roomType: string | null; roomNumber: string | null; rate: string | null; error: string | null; reservation?: { id: string; code: string } | null };
type GridRoom = { id: string; number: string; roomType: { id: string; code: string }; nights: { state: string }[] };

/** Đoàn: rooming list tạo hàng loạt đặt phòng trong khối phòng, tự xếp phòng; nhận và trả phòng cả đoàn. */
describe('Đoàn và rooming list', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_LODGE';
  let tnt: string;
  beforeAll(async () => {
    ctx = await makeApp();
    tnt = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: P, code: 'TNT' } })).id;
  });
  afterAll(async () => ctx.app.close());

  const newEvent = async (start: string, end: string, rooms: number) => {
    const e = (await ctx.http().post(`/api/properties/${P}/events`).send({ name: 'Đoàn công ty XYZ', kind: 'INCENTIVE', contactName: 'Chị Hoa', pax: 10, startDate: start, endDate: end }).expect(201)).body;
    await ctx.http().put(`/api/events/${e.id}/blocks`).send({ roomTypeId: tnt, from: start, to: addDays(end, -1), rooms, rate: '900000' }).expect(200);
    await ctx.http().post(`/api/events/${e.id}/status`).send({ status: 'TENTATIVE' }).expect(201);
    return e.id as string;
  };

  it('xem trước xếp phòng, báo lỗi từng dòng, tạo cả đoàn trong một lần', async () => {
    const w = window(2);
    const ev = await newEvent(w.checkIn, w.checkOut, 3);
    const rows = [
      { fullName: 'Nguyễn Văn An', roomType: 'tnt', adults: 2 },
      { fullName: 'Trần Thị Bình', roomType: 'Glamping Tent', roomNumber: 'T02' },
      { fullName: 'Lê Văn Cường', roomType: 'TNT', nationality: 'vn' },
    ];
    // dòng sai hạng phòng và dòng vượt số phòng: báo lỗi, không tạo gì
    const bad = (await ctx.http().post(`/api/events/${ev}/rooming-list`).send({ rows: [...rows, { fullName: 'Khách Thừa', roomType: 'TNT' }, { fullName: 'Sai Hạng', roomType: 'XYZ' }] }).expect(201)).body;
    expect(bad.created).toBe(false);
    expect(bad.rows.find((r: Row) => r.fullName === 'Sai Hạng').error).toContain('Không có hạng phòng');
    expect(bad.rows.find((r: Row) => r.fullName === 'Khách Thừa').error).toBeTruthy();
    expect(await ctx.prisma.reservation.count({ where: { eventId: ev } })).toBe(0);

    const dry = (await ctx.http().post(`/api/events/${ev}/rooming-list`).send({ rows, dryRun: true }).expect(201)).body;
    expect(dry).toMatchObject({ created: false, errors: 0 });
    const numbers = dry.rows.map((r: Row) => r.roomNumber);
    expect(numbers[1]).toBe('T02');
    expect(new Set(numbers).size).toBe(3);
    expect(dry.rows.every((r: Row) => r.rate === '900000' && r.roomType === 'TNT')).toBe(true);

    const ok = (await ctx.http().post(`/api/events/${ev}/rooming-list`).send({ rows }).expect(201)).body;
    expect(ok.created).toBe(true);
    expect(ok.rows.every((r: Row) => r.reservation?.code)).toBe(true);
    const list = await ctx.prisma.reservation.findMany({ where: { eventId: ev }, include: { rooms: true, guest: true } });
    expect(list).toHaveLength(3);
    expect(list.every((r) => r.channel === 'GROUP' && r.rooms[0].ratePerNight === 900000n)).toBe(true);
    expect(list.find((r) => r.guest.fullName === 'Lê Văn Cường')?.guest.nationality).toBe('VN');
    const blocks = (await ctx.http().get(`/api/events/${ev}/blocks`).expect(200)).body;
    expect(blocks[0]).toMatchObject({ picked: 3, outstanding: 0 });

    // phiếu đăng ký theo đoàn: mỗi phòng một mục, số dòng = số khách, chỗ chưa có tên là null, không lộ giấy tờ
    const card = (await ctx.http().get(`/api/properties/${P}/group-registration?eventId=${ev}`).expect(200)).body;
    expect(card).toMatchObject({ event: { name: 'Đoàn công ty XYZ', contactName: 'Chị Hoa' }, checkIn: w.checkIn, checkOut: w.checkOut, mixedDates: false });
    expect(card.rooms).toHaveLength(3);
    const an = card.rooms.find((x: { guests: ({ fullName: string } | null)[] }) => x.guests[0]?.fullName === 'Nguyễn Văn An');
    expect(an).toMatchObject({ ratePerNight: '900000', guests: [{ fullName: 'Nguyễn Văn An' }, null] });
    expect(JSON.stringify(card)).not.toMatch(/idNumber|dateOfBirth/);
    // chọn tay hai đặt phòng; đặt phòng của cơ sở khác không lọt vào, thiếu lựa chọn hoặc mã sai thì báo lỗi
    const two = list.slice(0, 2).map((r) => r.id).join(',');
    expect((await ctx.http().get(`/api/properties/${P}/group-registration?ids=${two}`).expect(200)).body).toMatchObject({ event: null, codes: list.slice(0, 2).map((r) => r.code).sort() });
    await ctx.http().get(`/api/properties/LE_GARDEN/group-registration?ids=${two}`).expect(404);
    await ctx.http().get(`/api/properties/LE_GARDEN/group-registration?eventId=${ev}`).expect(404);
    await ctx.http().get(`/api/properties/${P}/group-registration`).expect(400);
    await ctx.http().get(`/api/properties/${P}/group-registration?ids=abc`).expect(400);
    for (const r of list) await ctx.http().post(`/api/reservations/${r.id}/cancel`).send({ reason: 'dọn dữ liệu thử' }).expect(201);
  });

  it('nhận phòng và trả phòng cả đoàn trong ngày kinh doanh', async () => {
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${bd}&to=${addDays(bd, 1)}`).expect(200)).body;
    const free = (g.rooms as GridRoom[]).filter((r) => r.roomType.code === 'TNT' && r.nights.every((n) => n.state === 'FREE'));
    expect(free.length).toBeGreaterThan(0);
    const n = Math.min(2, free.length);
    const ev = await newEvent(bd, addDays(bd, 1), n);
    const rows = free.slice(0, n).map((r, i) => ({ fullName: `Khách Đoàn ${i + 1}`, roomType: 'TNT', roomNumber: r.number }));
    const ok = (await ctx.http().post(`/api/events/${ev}/rooming-list`).send({ rows }).expect(201)).body;
    expect(ok.created).toBe(true);

    const ci = (await ctx.http().post(`/api/events/${ev}/check-in`).send({}).expect(201)).body;
    expect(ci.done).toHaveLength(n);
    expect(ci.failed).toEqual([]);
    // gọi lại: không còn ai để nhận phòng
    expect((await ctx.http().post(`/api/events/${ev}/check-in`).send({}).expect(201)).body.done).toEqual([]);

    // một phòng còn nợ: trả phòng cả đoàn báo lỗi riêng phòng đó
    const ids = ok.rows.map((r: Row) => r.reservation!.id);
    const folio = await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: ids[0] } });
    await ctx.http().post(`/api/folios/${folio.id}/charges`).send({ department: 'FB_FOOD', gross: '100000', description: 'Ăn sáng' }).expect(201);
    // kiểm toán đêm chưa chạy: cả đoàn bị chặn tới khi ghi và thu tiền phòng
    const early = (await ctx.http().post(`/api/events/${ev}/check-out`).send({ reservationIds: ids }).expect(201)).body;
    expect(early.done).toEqual([]);
    expect(early.failed[0].error).toContain('chưa ghi');
    for (const id of ids) await ctx.http().post(`/api/reservations/${id}/room-night-charge`).send({ mode: 'FULL' }).expect(201);
    for (const f of await ctx.prisma.folio.findMany({ where: { reservationId: { in: ids } } })) await ctx.http().post(`/api/folios/${f.id}/payments`).send({ method: 'CASH', amount: '900000' }).expect(201);
    const co = (await ctx.http().post(`/api/events/${ev}/check-out`).send({ reservationIds: ids }).expect(201)).body;
    expect(co.failed.map((f: { code: string }) => f.code)).toEqual([ok.rows[0].reservation.code]);
    expect(co.done).toHaveLength(n - 1);
    const line = await ctx.prisma.folioLine.findFirstOrThrow({ where: { folioId: folio.id, department: 'FB_FOOD' } });
    await ctx.http().post(`/api/folio-lines/${line.id}/rebate`).send({ reason: 'dọn dữ liệu thử' }).expect(201);
    expect((await ctx.http().post(`/api/events/${ev}/check-out`).send({ reservationIds: ids }).expect(201)).body.done).toHaveLength(1);
  });
});
