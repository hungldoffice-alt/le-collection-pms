import { ReservationsService } from '../src/reservations/reservations.service';
import { defaultOptionUntil, latestOption } from '../src/common/tentative';
import { makeApp, room, window } from './helpers';

describe('Đặt phòng chờ xác nhận (TENTATIVE do nhân viên tạo)', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => (ctx = await makeApp()));
  afterAll(async () => ctx.app.close());

  const book = (roomId: string, w: { checkIn: string; checkOut: string }, extra: Record<string, unknown> = {}, propertyId = 'LE_GARDEN') =>
    ctx.http().post('/api/reservations').send({ propertyId, guest: { fullName: 'Khách Chờ Xác Nhận' }, ...w, rooms: [{ roomId }], ...extra });

  it('hạn giữ mặc định: +24 giờ, không muộn hơn 18:00 ngày đến; đến hôm nay sau 17:00 thì đến 23:59', () => {
    const now = new Date('2026-12-13T03:00:00Z'); // 10:00 giờ VN
    expect(defaultOptionUntil('2026-12-20', now).toISOString()).toBe('2026-12-14T03:00:00.000Z');
    expect(defaultOptionUntil('2026-12-13', now).toISOString()).toBe('2026-12-13T11:00:00.000Z'); // 18:00 VN
    expect(defaultOptionUntil('2026-12-13', new Date('2026-12-13T10:30:00Z')).toISOString()).toBe(latestOption('2026-12-13').toISOString());
  });

  it('tạo chờ xác nhận: giữ phòng thật, có hạn giữ và lý do; không nhận phòng được; xác nhận thì thành CONFIRMED', async () => {
    const r = await room(ctx.prisma, 'LE_GARDEN', 'G02');
    const w = window(2);
    const a = await book(r.id, w, { tentative: true, tentativeReason: 'Chờ đặt cọc' }).expect(201);
    expect(a.body.status).toBe('TENTATIVE');
    expect(a.body.tentativeReason).toBe('Chờ đặt cọc');
    expect(new Date(a.body.optionUntil).getTime()).toBeGreaterThan(Date.now());
    expect(a.body.holdExpiresAt).toBeNull();
    await book(r.id, w).expect(409); // phòng đang được giữ
    const ci = await ctx.http().post(`/api/reservations/${a.body.id}/check-in`).send({}).expect(409);
    expect(ci.body.code).toBe('RES_TENTATIVE');
    const ov = await ctx.http().get(`/api/reservations/${a.body.id}/overview`).expect(200);
    expect(ov.body.tentative).toMatchObject({ reason: 'Chờ đặt cọc', online: false, expired: false });
    expect(ov.body.actions).toMatchObject({ confirm: true, changeOption: true, checkIn: false, cancel: true });
    const c = await ctx.http().post(`/api/reservations/${a.body.id}/confirm`).send({ note: 'Khách gọi chốt' }).expect(201);
    expect(c.body).toMatchObject({ status: 'CONFIRMED', optionUntil: null });
    expect(c.body.confirmedBy).toBeTruthy();
    expect(await ctx.prisma.auditLog.count({ where: { entityId: a.body.id, action: 'reservation.confirm' } })).toBe(1);
    await ctx.http().post(`/api/reservations/${a.body.id}/confirm`).send({}).expect(201); // bấm lại không lỗi
  });

  it('mặc định vẫn là Đã xác nhận khi không chọn chờ xác nhận; khách vãng lai không chờ xác nhận được', async () => {
    const w = window(1);
    const a = await book((await room(ctx.prisma, 'LE_GARDEN', 'G03')).id, w).expect(201);
    expect(a.body.status).toBe('CONFIRMED');
    expect(a.body.confirmedAt).toBeTruthy();
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: 'LE_GARDEN' } })).businessDate.toISOString().slice(0, 10);
    const walk = await book((await room(ctx.prisma, 'LE_GARDEN', 'G04')).id, { checkIn: bd, checkOut: new Date(Date.parse(bd) + 864e5).toISOString().slice(0, 10) }, { walkIn: true, tentative: true });
    expect(walk.status).toBe(400);
  });

  it('nhận cọc thì tự xác nhận', async () => {
    const w = window(2);
    const a = await book((await room(ctx.prisma, 'LE_GARDEN', 'G01')).id, w, { tentative: true }).expect(201);
    expect(a.body.tentativeReason).toBe('Chờ khách xác nhận');
    await ctx.http().post(`/api/folios/${a.body.folios[0].id}/payments`).send({ method: 'CASH', amount: '500000', isDeposit: true }).expect(201);
    const r = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: a.body.id } });
    expect(r.status).toBe('CONFIRMED');
    expect(r.optionUntil).toBeNull();
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { entityId: a.body.id, action: 'reservation.confirm' } });
    expect((log.after as { via: string }).via).toBe('payment');
  });

  it('đổi hạn giữ chỗ: trong giới hạn ngày đến; quá hạn mặc định chỉ cảnh báo, không tự huỷ', async () => {
    const r = await room(ctx.prisma, 'LE_GARDEN', 'G02');
    const w = window(2);
    const a = await book(r.id, w, { tentative: true }).expect(201);
    const ok = new Date(Date.now() + 3 * 3_600_000).toISOString();
    const x = await ctx.http().post(`/api/reservations/${a.body.id}/option`).send({ optionUntil: ok, reason: 'Chờ duyệt giá' }).expect(201);
    expect(x.body).toMatchObject({ tentativeReason: 'Chờ duyệt giá' });
    const late = new Date(latestOption(w.checkIn).getTime() + 3_600_000).toISOString();
    await ctx.http().post(`/api/reservations/${a.body.id}/option`).send({ optionUntil: late }).expect(400);
    await book(r.id, w, { tentative: true, optionUntil: late }).expect(400);

    await ctx.prisma.reservation.update({ where: { id: a.body.id }, data: { optionUntil: new Date(Date.now() - 60_000) } });
    const svc = ctx.app.get(ReservationsService);
    expect(await svc.releaseExpiredTentatives()).toBe(0);
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: a.body.id } })).status).toBe('TENTATIVE');
    const ov = await ctx.http().get(`/api/reservations/${a.body.id}/overview`).expect(200);
    expect(ov.body.tentative.expired).toBe(true);
    const list = await ctx.http().get(`/api/properties/LE_GARDEN/reservations?status=TENTATIVE&size=200`).expect(200);
    expect(list.body.rows.find((row: { id: string }) => row.id === a.body.id)).toMatchObject({ tentativeReason: 'Chờ duyệt giá' });

    // bật tự nhả (TENTATIVE_AUTO_RELEASE=true / force): huỷ, trả phòng
    expect(await svc.releaseExpiredTentatives(new Date(), true)).toBeGreaterThanOrEqual(1);
    const after = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: a.body.id } });
    expect(after.status).toBe('CANCELLED');
    expect(after.cancelReason).toMatch(/Quá hạn giữ chỗ/);
    await book(r.id, w).expect(201);
  });

  it('Night Audit nhắc đặt phòng chờ xác nhận đến ngày mai (không chặn, không tự huỷ)', async () => {
    const p = await ctx.prisma.property.findUniqueOrThrow({ where: { id: 'LE_LODGE' } });
    const d = (n: number) => new Date(p.businessDate.getTime() + n * 864e5).toISOString().slice(0, 10);
    const rooms = await ctx.prisma.room.findMany({ where: { propertyId: 'LE_LODGE', roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(d(1)), lt: new Date(d(2)) } } } }, take: 1 });
    const a = await book(rooms[0].id, { checkIn: d(1), checkOut: d(2) }, { tentative: true, tentativeReason: 'Chờ đại lý / công ty xác nhận' }, 'LE_LODGE').expect(201);
    const pv = await ctx.http().get(`/api/properties/LE_LODGE/night-audit/preview`).expect(200);
    const w = pv.body.warnings.find((x: { kind: string }) => x.kind === 'TENTATIVE_ARRIVAL');
    expect(w.items.map((i: { id: string }) => i.id)).toContain(a.body.id);
    expect(pv.body.pendingArrivals.map((i: { id: string }) => i.id)).not.toContain(a.body.id);
  });
});
