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
    // mã VietQR hết hạn cùng lúc với giữ phòng, không dùng hạn 30 phút của mã thu tại quầy
    const pub = (await ctx.anon().get(`/api/payment-requests/${c.body.payment.paymentRef}`).expect(200)).body;
    expect(pub.expiresAt).toBe(c.body.payBy);
    expect(pub.expiresAt).toBe(r.holdExpiresAt!.toISOString());
    expect(pub).toMatchObject({ reservationCode: h.body.reservationCode, holdsRoom: true });
    expect(pub.folioId).toBeUndefined();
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

  it('Le Circle: khách cũ đặt lại qua web được ghi hạng vào đặt phòng, giá web không tự trừ', async () => {
    const old = await ctx.prisma.guest.create({ data: { fullName: 'Lê Văn Hội Viên', phone: '0907777001' } });
    const d = (n: number) => new Date(Date.now() - n * 86_400_000);
    // 2 lần lưu trú đã trả phòng, tổng 11 đêm → Gold (≥ 10 đêm); 1 lần nội bộ không tính
    for (const [i, a, b, house] of [[1, 60, 55, false], [2, 30, 24, false], [3, 20, 10, true]] as const)
      await ctx.prisma.reservation.create({ data: { code: `LC-CIRCLE-${i}-${Date.now()}`, propertyId: P, guestId: old.id, status: 'CHECKED_OUT', checkIn: d(a), checkOut: d(b), houseUse: house } });
    const w = window(1);
    const h = await hold(w).expect(201);
    const c = await ctx.anon().post(`/api/booking/holds/${h.body.holdToken}/confirm`).send({ guest: { fullName: 'Lê Văn Hội Viên', phone: '0907777001' }, consent: true, note: 'Tầng cao' }).expect(200);
    expect(c.body.leCircle).toEqual({ tier: 'GOLD', discountBp: 1000 });
    expect(c.body.total).toBe('1200000');
    const r = await ctx.prisma.reservation.findFirstOrThrow({ where: { code: h.body.reservationCode } });
    expect(r.guestId).toBe(old.id);
    expect(r.note).toContain('Tầng cao');
    expect(r.note).toContain('Le Circle Gold −10%');
    const st = await ctx.http().get(`/api/guests/${old.id}/le-circle`).expect(200);
    expect(st.body).toMatchObject({ tier: 'GOLD', stays: 2, nights: 11, next: { tier: 'PLATINUM' } });
    // khách mới: không có hạng
    const h2 = await hold(window(1)).expect(201);
    const c2 = await ctx.anon().post(`/api/booking/holds/${h2.body.holdToken}/confirm`).send({ guest: { fullName: 'Khách Hoàn Toàn Mới', phone: '0907777999' }, consent: true }).expect(200);
    expect(c2.body.leCircle).toBeNull();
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
