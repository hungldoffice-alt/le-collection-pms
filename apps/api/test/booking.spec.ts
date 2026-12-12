import { addDays } from '@lc/shared';
import { BookingService } from '../src/booking/booking.service';
import { makeApp, room, window } from './helpers';

process.env.VIETQR_ACCOUNT_NO = process.env.VIETQR_ACCOUNT_NO || '0123456789';

describe('Đặt phòng online: giữ phòng 10 phút', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let tentType: string;
  const P = 'LE_LODGE';
  const hold = (w: { checkIn: string; checkOut: string }, roomTypeId = tentType, propertyId = P) => ctx.anon().post('/api/booking/holds').send({ propertyId, roomTypeId, ...w });
  const guest = { fullName: 'Trần Thị Online', phone: '0901234567', email: 'khach@example.com' };

  beforeAll(async () => {
    ctx = await makeApp();
    tentType = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: P, code: 'TNT' } })).id;
  });
  afterAll(async () => ctx.app.close());

  it('không cần đăng nhập; giữ đồng thời 5 lần khi chỉ còn 3 lều thì đúng 3 lần thành công', async () => {
    const w = window(2);
    const av = await ctx.anon().get(`/api/booking/availability?propertyId=${P}&checkIn=${w.checkIn}&checkOut=${w.checkOut}`).expect(200);
    expect(av.body.find((t: { code: string }) => t.code === 'TNT')).toMatchObject({ available: 3, nights: 2, total: '2400000' });
    const rs = await Promise.all(Array.from({ length: 5 }, () => hold(w)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(3);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(2);
    const ok = rs.find((r) => r.status === 201)!;
    expect(ok.body).toMatchObject({ nights: 2, total: '2400000', reservationCode: expect.stringMatching(/^LDG-/) });
    expect(new Date(ok.body.expiresAt).getTime() - Date.now()).toBeGreaterThan(590_000);
    const av2 = await ctx.anon().get(`/api/booking/availability?propertyId=${P}&checkIn=${w.checkIn}&checkOut=${w.checkOut}`).expect(200);
    expect(av2.body.find((t: { code: string }) => t.code === 'TNT')).toBeUndefined();
    const res = await ctx.prisma.reservation.findFirstOrThrow({ where: { code: ok.body.reservationCode } });
    expect(res).toMatchObject({ status: 'TENTATIVE', channel: 'WEB' });
  });

  it('xác nhận: cần đồng ý xử lý dữ liệu; thành CONFIRMED kèm mã VietQR tổng tiền', async () => {
    const w = window(1);
    const h = await hold(w).expect(201);
    await ctx.anon().get(`/api/booking/holds/${h.body.holdToken}`).expect(200);
    await ctx.anon().post(`/api/booking/holds/${h.body.holdToken}/confirm`).send({ guest, consent: false }).expect(400);
    const c = await ctx.anon().post(`/api/booking/holds/${h.body.holdToken}/confirm`).send({ guest, consent: true }).expect(200);
    expect(c.body).toMatchObject({ reservationCode: h.body.reservationCode, status: 'CONFIRMED', total: '1200000', payment: { amount: '1200000', paymentRef: expect.stringMatching(/^LC/) } });
    const r = await ctx.prisma.reservation.findFirstOrThrow({ where: { code: h.body.reservationCode }, include: { guest: true } });
    // Phase 37: chờ thanh toán VietQR có hạn (BOOKING_PAYMENT_TTL_MINUTES, mặc định 20 phút)
    expect(r.holdExpiresAt).not.toBeNull();
    expect(c.body.payBy).toBeDefined();
    expect(r.guest).toMatchObject({ fullName: guest.fullName, phone: guest.phone });
    expect(r.guest.consentAt).not.toBeNull();
    // mã giữ chỗ dùng một lần
    await ctx.anon().post(`/api/booking/holds/${h.body.holdToken}/confirm`).send({ guest, consent: true }).expect(410);
  });

  it('quá hạn thì không xác nhận được, tác vụ dọn nhả phòng; khách tự huỷ cũng nhả', async () => {
    const w = window(1);
    const h = await hold(w).expect(201);
    const r = await ctx.prisma.reservation.findFirstOrThrow({ where: { code: h.body.reservationCode } });
    await ctx.prisma.reservation.update({ where: { id: r.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await ctx.anon().post(`/api/booking/holds/${h.body.holdToken}/confirm`).send({ guest, consent: true }).expect(410);
    const n = await ctx.app.get(BookingService).sweep();
    expect(n).toBeGreaterThanOrEqual(1);
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('CANCELLED');
    expect(await ctx.prisma.roomNight.count({ where: { reservationRoom: { reservationId: r.id } } })).toBe(0);

    const h2 = await hold(w).expect(201);
    await ctx.anon().post(`/api/booking/holds/${h2.body.holdToken}/release`).expect(200);
    const r2 = await ctx.prisma.reservation.findFirstOrThrow({ where: { code: h2.body.reservationCode } });
    expect(r2.status).toBe('CANCELLED');
    await ctx.anon().get(`/api/booking/holds/${h2.body.holdToken}`).expect(410);
    await ctx.anon().get('/api/booking/holds/khong-co-ma').expect(410);
  });

  it('villa nguyên căn: bỏ qua căn có phòng con đã bán, giữ căn còn trống', async () => {
    const w = window(1);
    const child = await room(ctx.prisma, 'LE_JARDIN', 'V1-R2');
    await ctx.http().post('/api/reservations').send({ propertyId: 'LE_JARDIN', guest: { fullName: 'Khách phòng lẻ' }, ...w, rooms: [{ roomId: child.id }] }).expect(201);
    const whole = await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: 'LE_JARDIN', code: 'VWH' } });
    const h = await hold(w, whole.id, 'LE_JARDIN').expect(201);
    const r = await ctx.prisma.reservation.findFirstOrThrow({ where: { code: h.body.reservationCode }, include: { rooms: { include: { room: true } } } });
    expect(r.rooms[0].room.number).toBe('V2');
    await hold(w, whole.id, 'LE_JARDIN').expect(409);
  });

  it('giới hạn tần suất giữ phòng theo IP', async () => {
    process.env.HOLD_RATE_LIMIT = '0';
    try {
      const w = window(1);
      const r = await hold({ checkIn: w.checkIn, checkOut: addDays(w.checkIn, 1) }).expect(409);
      expect(r.body.message).toContain('Quá nhiều');
    } finally {
      delete process.env.HOLD_RATE_LIMIT;
    }
  });
});
