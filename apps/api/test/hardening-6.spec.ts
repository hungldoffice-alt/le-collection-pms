import { addDays } from '@lc/shared';
import { RedisService } from '../src/redis/redis.service';
import { client, login, makeApp } from './helpers';

/** Gia cố đợt 6 (Phase 17–20): giá sàn, báo cáo ngoại lệ, khoá kỳ folio, tình trạng hoá đơn, xoá giấy tờ quá hạn, khoá Night Audit */
describe('Gia cố đợt 6', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  let bd: string;
  let fo: ReturnType<typeof client>;
  let mg: ReturnType<typeof client>;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'h6.fo', fullName: 'Lễ tân', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'h6.mg', fullName: 'Quản lý', password: PW, roles: [{ role: 'MANAGER', propertyId: P }] }).expect(201);
    fo = client(ctx.app, await login(ctx.app, 'h6.fo', PW));
    mg = client(ctx.app, await login(ctx.app, 'h6.mg', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
  });
  afterAll(async () => ctx.app.close());

  const freeRoom = async (ci: string, co: string) =>
    ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(ci + 'T00:00:00Z'), lt: new Date(co + 'T00:00:00Z') } } } }, include: { roomType: true }, orderBy: { number: 'desc' } });

  it('P17: giá dưới sàn cần quản lý duyệt và lý do; báo cáo ngoại lệ liệt kê', async () => {
    const ci = addDays(bd, 10);
    const co = addDays(bd, 12);
    const room = await freeRoom(ci, co);
    const floor = (room.roomType.baseRate * 7n) / 10n;
    await ctx.http().patch(`/api/room-types/${room.roomTypeId}`).send({ minRate: floor.toString() }).expect(200);
    const low = (floor - 1000n).toString();
    // tạo đặt phòng giá tay dưới sàn: lễ tân bị chặn, quản lý phải ghi lý do
    const body = { propertyId: P, guest: { fullName: 'Khách giá thấp' }, checkIn: ci, checkOut: co, rooms: [{ roomId: room.id, ratePerNight: low }] };
    await fo.post('/api/reservations').send(body).expect(403);
    await mg.post('/api/reservations').send(body).expect(400);
    const r = (await mg.post('/api/reservations').send({ ...body, rateFloorReason: 'Khách quen của chủ đầu tư' }).expect(201)).body;
    const log = await ctx.prisma.auditLog.findFirst({ where: { action: 'reservation.rate_floor_override', entityId: r.id } });
    expect(log?.after).toMatchObject({ context: 'create', reason: 'Khách quen của chủ đầu tư', floor: floor.toString() });
    // đổi giá tay dưới sàn
    const rr = await ctx.prisma.reservationRoom.findFirstOrThrow({ where: { reservationId: r.id } });
    await fo.post(`/api/reservations/${r.id}/rate`).send({ reservationRoomId: rr.id, ratePerNight: low, reason: 'Giảm giá cho khách' }).expect(403);
    await fo.post(`/api/reservations/${r.id}/rate`).send({ reservationRoomId: rr.id, ratePerNight: floor.toString(), reason: 'Đúng giá sàn' }).expect(201);
    await mg.post(`/api/reservations/${r.id}/rate`).send({ reservationRoomId: rr.id, ratePerNight: low, reason: 'Ngắn' }).expect(400);
    await mg.post(`/api/reservations/${r.id}/rate`).send({ reservationRoomId: rr.id, ratePerNight: low, reason: 'Khách quen, GM đồng ý qua điện thoại' }).expect(201);
    const rep = (await ctx.http().get(`/api/reports/rate-exceptions?propertyId=${P}&from=${ci}&to=${co}`).expect(200)).body;
    expect(rep.rows.find((x: { code: string; kind: string }) => x.code === r.code && x.kind === 'Dưới giá sàn')).toBeTruthy();
    // bỏ giá sàn
    await ctx.http().patch(`/api/room-types/${room.roomTypeId}`).send({ minRate: '' }).expect(200);
    expect((await ctx.prisma.roomType.findUniqueOrThrow({ where: { id: room.roomTypeId } })).minRate).toBeNull();
  });

  it('P18: kỳ đã khoá sổ thì không ghi thêm vào folio; folio có tình trạng hoá đơn; tổng hợp theo thuế suất', async () => {
    const room = await freeRoom(bd, addDays(bd, 1));
    const r = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách khoá kỳ' }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: room.id }] }).expect(201)).body;
    const folio = await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: r.id } });
    const month = bd.slice(0, 7);
    await ctx.prisma.accountingPeriod.upsert({ where: { month }, create: { month, status: 'CLOSED', closedBy: 'test' }, update: { status: 'CLOSED' } });
    const e = await ctx.http().post(`/api/folios/${folio.id}/charges`).send({ department: 'MINIBAR', gross: '50000', description: 'Nước' }).expect(409);
    expect(e.body.message).toContain('đã khoá sổ');
    await ctx.prisma.accountingPeriod.update({ where: { month }, data: { status: 'OPEN' } });
    await ctx.http().post(`/api/folios/${folio.id}/charges`).send({ department: 'MINIBAR', gross: '50000', description: 'Nước' }).expect(201);
    const f = (await ctx.http().get(`/api/folios/${folio.id}`).expect(200)).body;
    expect(f.einvoice).toMatchObject({ einvoiceStatus: 'NOT_ISSUED', einvoiceNumber: null });
    const tax = (await ctx.http().get(`/api/reports/tax-summary?propertyId=${P}&from=${bd}&to=${bd}`).expect(200)).body;
    expect(tax.rows.some((x: { group: string }) => /^VAT/.test(x.group))).toBe(true);
    expect(BigInt(tax.totals.gross)).toBeGreaterThanOrEqual(50000n);
  });

  it('P19: xoá số giấy tờ quá hạn lưu, giữ họ tên và đặt phòng; chạy thử không xoá', async () => {
    const old = new Date(Date.now() - 900 * 864e5);
    const g = await ctx.prisma.guest.create({ data: { fullName: 'Khách cũ giấy tờ', idType: 'CCCD', idNumber: '079000000001', dateOfBirth: new Date('1990-01-01'), createdAt: old } });
    const keep = await ctx.prisma.guest.create({ data: { fullName: 'Khách mới giấy tờ', idType: 'CCCD', idNumber: '079000000002' } });
    await ctx.prisma.reservation.create({ data: { code: `H6-${Date.now() % 1e6}`, propertyId: P, guestId: g.id, status: 'CHECKED_OUT', checkIn: new Date(old.getTime() - 2 * 864e5), checkOut: old, createdAt: old } });
    await fo.post('/api/privacy/purge-id-documents').send({}).expect(403);
    const dry = (await ctx.http().post('/api/privacy/purge-id-documents').send({ days: 730 }).expect(201)).body;
    expect(dry).toMatchObject({ applied: false });
    expect(dry.guests).toBeGreaterThanOrEqual(1);
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g.id } })).idNumber).toBe('079000000001');
    await ctx.http().post('/api/privacy/purge-id-documents').send({ days: 730, apply: true }).expect(201);
    expect(await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g.id } })).toMatchObject({ idNumber: null, idType: null, dateOfBirth: null, fullName: 'Khách cũ giấy tờ' });
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: keep.id } })).idNumber).toBe('079000000002');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'privacy.id_purge' } })).toBeGreaterThanOrEqual(1);
  });

  it('P20: Night Audit đang chạy (đang giữ khoá) thì lần bấm khác trả 409 ngay', async () => {
    const redis = ctx.app.get(RedisService);
    const release = await redis.tryLock(`night-audit:LE_LODGE:${(await ctx.prisma.property.findUniqueOrThrow({ where: { id: 'LE_LODGE' } })).businessDate.toISOString().slice(0, 10)}`, 30_000);
    expect(release).toBeTruthy();
    const e = await ctx.http().post('/api/properties/LE_LODGE/night-audit').send({ markNoShows: true }).expect(409);
    expect(e.body.message).toContain('đang chạy');
    await release!();
    const r = await ctx.http().post('/api/properties/LE_LODGE/night-audit').send({ markNoShows: true });
    expect(r.body.message ?? '').not.toContain('đang chạy');
  });
});
