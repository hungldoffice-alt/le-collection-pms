import { fromDbDate } from '@lc/shared';
import { io } from 'socket.io-client';
import { client, login, makeApp, room, window } from './helpers';

/**
 * QR concierge: chỉ phòng có khách đang ở gửi được, không lộ tên khách, nhân viên xử lý, đánh giá thấp báo quản lý.
 * Bộ này kiểm chế độ QR in sẵn trong phòng (CONCIERGE_ROOM_QR=on); QR theo lượt ở (Phase 116) kiểm ở hardening-30.
 */
describe('QR concierge trong phòng', () => {
  const prevRoomQr = process.env.CONCIERGE_ROOM_QR;
  beforeAll(() => {
    process.env.CONCIERGE_ROOM_QR = 'on';
  });
  afterAll(() => {
    if (prevRoomQr === undefined) delete process.env.CONCIERGE_ROOM_QR;
    else process.env.CONCIERGE_ROOM_QR = prevRoomQr;
  });
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let hk: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;
  let spa: ReturnType<typeof client>;
  let fnbOther: ReturnType<typeof client>;
  let token: string;
  let bd: string;
  let resId: string;
  let w: { checkIn: string; checkOut: string };
  const P = 'LE_LODGE';
  const PW = 'MatKhau@123';

  beforeAll(async () => {
    ctx = await makeApp();
    const mk = async (username: string, roles: object[]) => {
      await ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles }).expect(201);
      return client(ctx.app, await login(ctx.app, username, PW));
    };
    hk = await mk('hk.ldg', [{ role: 'HOUSEKEEPING', propertyId: P }]);
    fo = await mk('fo.ldg', [{ role: 'FRONT_OFFICE', propertyId: P }]);
    spa = await mk('spa.hmn', [{ role: 'SPA', propertyId: 'LE_HARMONY' }]);
    fnbOther = await mk('fnb.gdn', [{ role: 'FNB', propertyId: 'LE_GARDEN' }]);
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    const r = await room(ctx.prisma, P, 'T03');
    token = r.qrToken;
    // Khoảng ngày riêng trong tương lai để không đụng test khác; "nhận phòng" bằng cách đặt trạng thái trực tiếp
    w = window(2);
    resId = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Nguyễn Bảo Trâm', phone: '0912345678' }, ...w, rooms: [{ roomId: r.id }] }).expect(201)).body.id;
  });
  afterAll(async () => ctx.app.close());

  it('chưa nhận phòng: xem được thông tin chung, không gửi được yêu cầu; mã sai trả 404', async () => {
    const v = await ctx.anon().get(`/api/concierge/${token}`).expect(200);
    expect(v.body).toMatchObject({ active: false, room: { number: 'T03' }, property: { id: P } });
    await ctx.anon().post(`/api/concierge/${token}/requests`).send({ preset: 'TOWELS' }).expect(409);
    await ctx.anon().get('/api/concierge/khong-hop-le').expect(404);
    await ctx.anon().get('/api/concierge/0123456789abcdef0123').expect(404);
  });

  it('đã nhận phòng: gửi yêu cầu, bấm trùng không tạo thêm, nhân viên nhận realtime; trang khách không có tên khách', async () => {
    await ctx.prisma.reservation.update({ where: { id: resId }, data: { status: 'CHECKED_IN' } });
    const v = await ctx.anon().get(`/api/concierge/${token}`).expect(200);
    expect(v.body).toMatchObject({ active: true, stay: { checkIn: w.checkIn, nights: 2 } });
    expect(JSON.stringify(v.body)).not.toMatch(/Bảo Trâm|0912345678/);

    const hkToken = await login(ctx.app, 'hk.ldg', PW);
    // Vé WebSocket không gọi được REST
    const ticket = (await client(ctx.app, hkToken).post('/api/auth/socket-ticket').expect(200)).body.ticket;
    await client(ctx.app, ticket).get(`/api/properties/${P}/guest-requests`).expect(401);
    await ctx.app.listen(0);
    const url = await ctx.app.getUrl();
    const sock = io(`${url.replace('[::1]', 'localhost')}/realtime`, { transports: ['websocket'], auth: { token: ticket } });
    await new Promise<void>((ok) => sock.on('connect', () => sock.emit('subscribe', { rooms: [`property:${P}`] }, () => ok())));
    const got = new Promise<{ room: string; label: string }>((ok) => sock.on('guest.request', ok));

    const a = await ctx.anon().post(`/api/concierge/${token}/requests`).send({ preset: 'TOWELS', message: '2 khăn lớn', language: 'en' }).expect(201);
    expect(a.body).toMatchObject({ kind: 'HOUSEKEEPING', status: 'NEW', propertyId: P });
    expect(await got).toMatchObject({ room: 'T03', label: 'Thêm khăn tắm' });
    sock.close();
    const dup = await ctx.anon().post(`/api/concierge/${token}/requests`).send({ preset: 'TOWELS', message: '2 khăn lớn' }).expect(201);
    expect(dup.body).toMatchObject({ id: a.body.id, duplicate: true });
    await ctx.anon().post(`/api/concierge/${token}/requests`).send({ preset: 'OTHER' }).expect(400);
    await ctx.anon().post(`/api/concierge/${token}/requests`).send({ preset: 'HACK' }).expect(400);
    await ctx.anon().post(`/api/concierge/${token}/requests`).send({ preset: 'CLEAN_ROOM', preferredTime: '25:00' }).expect(400);
    await ctx.anon().post(`/api/concierge/${token}/requests`).send({ preset: 'LATE_CHECKOUT', preferredTime: '14:00' }).expect(201);
  });

  it('nhân viên xử lý theo quy trình, khách thấy trạng thái; cơ sở khác không xử lý được', async () => {
    const list = (await hk.get(`/api/properties/${P}/guest-requests`).expect(200)).body;
    expect(list.summary).toMatchObject({ open: 2, new: 2, byKind: { HOUSEKEEPING: 1, FRONT_DESK: 1 } });
    const towels = list.items.find((i: { preset: string }) => i.preset === 'TOWELS');
    expect(towels).toMatchObject({ room: 'T03', guest: 'Nguyễn Bảo Trâm', language: 'en' });
    await fnbOther.post(`/api/guest-requests/${towels.id}/status`).send({ status: 'DONE' }).expect(403);
    await hk.post(`/api/guest-requests/${towels.id}/status`).send({ status: 'ACKNOWLEDGED' }).expect(200);
    await hk.post(`/api/guest-requests/${towels.id}/status`).send({ status: 'NEW' }).expect(400);
    await hk.post(`/api/guest-requests/${towels.id}/status`).send({ status: 'DONE', note: 'Đã mang 2 khăn' }).expect(200);
    await hk.post(`/api/guest-requests/${towels.id}/status`).send({ status: 'CANCELLED' }).expect(409);
    const g = (await ctx.anon().get(`/api/concierge/${token}`).expect(200)).body;
    expect(g.requests.find((r: { id: string }) => r.id === towels.id)).toMatchObject({ status: 'DONE', staffNote: 'Đã mang 2 khăn' });
    expect(await ctx.prisma.auditLog.count({ where: { entityId: towels.id, action: 'guest_request.status' } })).toBe(2);
    expect((await hk.get(`/api/properties/${P}/guest-requests`).expect(200)).body.summary.open).toBe(1);
  });

  it('yêu cầu đặt spa hiện ở bảng của Le Harmony và nhân viên spa xử lý được', async () => {
    const s = await ctx.anon().post(`/api/concierge/${token}/requests`).send({ preset: 'SPA_BOOKING', preferredTime: '16:00', message: 'Massage 2 người' }).expect(201);
    const board = (await spa.get('/api/properties/LE_HARMONY/guest-requests').expect(200)).body;
    expect(board.items.map((i: { id: string }) => i.id)).toContain(s.body.id);
    expect(board.items.every((i: { kind: string }) => i.kind === 'SPA')).toBe(true);
    await spa.post(`/api/guest-requests/${s.body.id}/status`).send({ status: 'ACKNOWLEDGED', note: 'Đã giữ 16:00 phòng đôi' }).expect(200);
    await spa.get(`/api/properties/${P}/guest-requests`).expect(403);
  });

  it('đánh giá dưới 4 sao báo quản lý; sửa điểm trong ngày cập nhật, xử lý xong thì ghi nhận', async () => {
    await ctx.anon().post(`/api/concierge/${token}/feedback`).send({ rating: 6 }).expect(400);
    await ctx.anon().post(`/api/concierge/${token}/feedback`).send({ rating: 5 }).expect(200);
    const low = await ctx.anon().post(`/api/concierge/${token}/feedback`).send({ rating: 2, comment: 'Điều hoà ồn' }).expect(200);
    expect(low.body).toMatchObject({ rating: 2, thanks: true });
    expect(await ctx.prisma.stayFeedback.count({ where: { reservationId: resId } })).toBe(1);
    const f = (await fo.get(`/api/properties/${P}/stay-feedback?from=${bd}&to=${bd}&attention=1`).expect(200)).body;
    expect(f.summary).toMatchObject({ responses: 1, average: 2, low: 1, unhandled: 1 });
    await hk.get(`/api/properties/${P}/stay-feedback?from=${bd}&to=${bd}`).expect(403);
    await fo.post(`/api/stay-feedback/${f.items[0].id}/handle`).send({ note: 'Đã đổi phòng, tặng bữa tối' }).expect(200);
    await fo.post(`/api/stay-feedback/${f.items[0].id}/handle`).send({ note: 'lần hai' }).expect(409);
    expect((await fo.get(`/api/properties/${P}/stay-feedback?from=${bd}&to=${bd}&attention=1`).expect(200)).body.items).toHaveLength(0);
    expect((await ctx.anon().get(`/api/concierge/${token}`).expect(200)).body.feedbackToday).toMatchObject({ rating: 2 });
  });

  it('đổi mã QR: mã cũ hết hiệu lực; trả phòng xong không gửi được nữa', async () => {
    const r = await room(ctx.prisma, P, 'T03');
    await fo.get(`/api/properties/${P}/room-qr`).expect(200);
    await fo.post(`/api/rooms/${r.id}/qr/rotate`).expect(403);
    const n = (await ctx.http().post(`/api/rooms/${r.id}/qr/rotate`).expect(200)).body;
    expect(n.qrToken).not.toBe(token);
    await ctx.anon().get(`/api/concierge/${token}`).expect(404);
    token = n.qrToken;
    await ctx.prisma.reservation.update({ where: { id: resId }, data: { status: 'CHECKED_OUT' } });
    await ctx.anon().post(`/api/concierge/${token}/requests`).send({ preset: 'WATER' }).expect(409);
    expect((await ctx.anon().get(`/api/concierge/${token}`).expect(200)).body).toMatchObject({ active: false, requests: [] });
  });

  it('villa nguyên căn: QR ở phòng con nhận yêu cầu của đặt phòng nguyên căn', async () => {
    const jw = window(1);
    const villa = await room(ctx.prisma, 'LE_JARDIN', 'V2');
    const child = await room(ctx.prisma, 'LE_JARDIN', 'V2-R2');
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: 'LE_JARDIN', guest: { fullName: 'Gia đình Smith' }, ...jw, rooms: [{ roomId: villa.id }] }).expect(201)).body;
    await ctx.prisma.reservation.update({ where: { id: res.id }, data: { status: 'CHECKED_IN' } });
    const x = await ctx.anon().post(`/api/concierge/${child.qrToken}/requests`).send({ preset: 'AIRCON' }).expect(201);
    expect(x.body).toMatchObject({ reservationId: res.id, roomId: child.id, kind: 'MAINTENANCE' });
  });
});
