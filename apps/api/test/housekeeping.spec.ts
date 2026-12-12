import { addDays, fromDbDate } from '@lc/shared';
import { io } from 'socket.io-client';
import { client, login, makeApp, room } from './helpers';

describe('Buồng phòng: bảng phòng, trạng thái dọn, phân công, báo hỏng', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let hk: ReturnType<typeof client>;
  let hkToken: string;
  let hkUserId: string;
  let foUserId: string;
  let bd: string;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';

  beforeAll(async () => {
    ctx = await makeApp();
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    hkUserId = (await ctx.http().post('/api/users').send({ username: 'hk.btq', fullName: 'Chị Lan buồng phòng', password: PW, roles: [{ role: 'HOUSEKEEPING', propertyId: P }] }).expect(201)).body.id;
    foUserId = (await ctx.http().post('/api/users').send({ username: 'fo.hk.btq', fullName: 'Lễ tân', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201)).body.id;
    hkToken = await login(ctx.app, 'hk.btq', PW);
    hk = client(ctx.app, hkToken);
  });
  afterAll(async () => ctx.app.close());

  it('phòng có khách đến hôm nay mà còn bẩn được ưu tiên dọn trước', async () => {
    const r101 = await room(ctx.prisma, P, '101');
    await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách đến hôm nay' }, checkIn: bd, checkOut: addDays(bd, 2), rooms: [{ roomId: r101.id }] }).expect(201);
    await ctx.prisma.room.update({ where: { id: r101.id }, data: { hkStatus: 'DIRTY' } });
    const b = await hk.get(`/api/properties/${P}/housekeeping`).expect(200);
    expect(b.body.businessDate).toBe(bd);
    expect(b.body.rooms[0]).toMatchObject({ number: '101', frontStatus: 'ARRIVAL', hkStatus: 'DIRTY', priority: 1, guest: 'Khách đến hôm nay' });
    expect(b.body.rooms.some((r: { number: string }) => r.number === 'V1')).toBe(false);
    await hk.get('/api/properties/LE_GARDEN/housekeeping').expect(403);
  });

  it('thẻ phòng hiện yêu cầu đang mở của khách (buồng phòng, kỹ thuật), không hiện yêu cầu đã xong hay nhà hàng', async () => {
    const r = await room(ctx.prisma, P, '102');
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách cần khăn' }, checkIn: bd, checkOut: addDays(bd, 1), rooms: [{ roomId: r.id }] }).expect(201)).body;
    await ctx.prisma.reservation.update({ where: { id: res.id }, data: { status: 'CHECKED_IN' } });
    const base = { propertyId: P, roomId: r.id, reservationId: res.id };
    const towels = await ctx.prisma.guestRequest.create({ data: { ...base, kind: 'HOUSEKEEPING', preset: 'TOWELS', message: '2 khăn lớn' } });
    await ctx.prisma.guestRequest.create({ data: { ...base, kind: 'MAINTENANCE', message: 'Điều hoà kêu to' } });
    await ctx.prisma.guestRequest.create({ data: { ...base, kind: 'FNB', message: 'Gọi món' } });
    await ctx.prisma.guestRequest.create({ data: { ...base, kind: 'HOUSEKEEPING', message: 'Đã xong rồi', status: 'DONE' } });
    const b = (await hk.get(`/api/properties/${P}/housekeeping`).expect(200)).body;
    const card = b.rooms.find((x: { number: string }) => x.number === '102');
    expect(card.requests).toEqual([
      expect.objectContaining({ id: towels.id, kind: 'HOUSEKEEPING', status: 'NEW', text: 'Thêm khăn tắm', note: '2 khăn lớn' }),
      expect.objectContaining({ kind: 'MAINTENANCE', text: 'Điều hoà kêu to', note: null }),
    ]);
    await hk.post(`/api/guest-requests/${towels.id}/status`).send({ status: 'DONE' }).expect(200);
    const after = (await hk.get(`/api/properties/${P}/housekeeping`).expect(200)).body.rooms.find((x: { number: string }) => x.number === '102');
    expect(after.requests).toHaveLength(1);
    await hk.post('/api/lost-items').send({ propertyId: P, location: 'Phòng 102', roomNumber: '102', description: 'Sạc điện thoại trắng' }).expect(201);
  });

  it('chuyển trạng thái đúng quy trình; buồng phòng không tạm ngừng phòng được', async () => {
    const r = await room(ctx.prisma, P, '101');
    await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEANING' }).expect(201);
    await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'INSPECTED' }).expect(409); // phải sạch trước
    await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEAN' }).expect(201);
    const ok = await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'INSPECTED', note: 'Đã kiểm minibar' }).expect(201);
    expect(ok.body.hkStatus).toBe('INSPECTED');
    await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'OUT_OF_SERVICE' }).expect(403);
    await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'OUT_OF_ORDER' }).expect(400);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'room.hk_status', entityId: r.id }, orderBy: { at: 'desc' } });
    expect(log).toMatchObject({ actor: 'hk.btq' });
  });

  it('hoàn tác lần đổi vừa rồi của chính mình, không hoàn tác thay người khác', async () => {
    const r = await room(ctx.prisma, P, '101'); // đang INSPECTED sau bài trên
    await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEAN' }).expect(409); // quy trình thường không cho
    await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEAN', revert: true }).expect(201);
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: r.id } })).hkStatus).toBe('CLEAN');
    const last = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'room.hk_status', entityId: r.id }, orderBy: { id: 'desc' } });
    expect(last.after).toMatchObject({ hkStatus: 'CLEAN', revert: true });
    // lần đổi gần nhất giờ là lần hoàn tác (CLEAN), không phải về DIRTY được bằng revert
    await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'DIRTY', revert: true }).expect(409);
    // người khác (admin) không hoàn tác thay được
    await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'INSPECTED' }).expect(201);
    await ctx.http().post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEAN', revert: true }).expect(409);
  });

  it('phân công phòng cho nhân viên buồng phòng; xem phòng của mình', async () => {
    const [a, b] = [await room(ctx.prisma, P, '102'), await room(ctx.prisma, P, '103')];
    await hk.post(`/api/properties/${P}/housekeeping/assign`).send({ roomIds: [a.id], userId: hkUserId }).expect(403);
    await ctx.http().post(`/api/properties/${P}/housekeeping/assign`).send({ roomIds: [a.id, b.id], userId: foUserId }).expect(400);
    await ctx.http().post(`/api/properties/${P}/housekeeping/assign`).send({ roomIds: [a.id, b.id], userId: hkUserId }).expect(201);
    const mine = await hk.get(`/api/properties/${P}/housekeeping?mine=1`).expect(200);
    expect(mine.body.rooms.map((r: { number: string }) => r.number).sort()).toEqual(['102', '103']);
    expect(mine.body.rooms[0].assignedTo).toMatchObject({ id: hkUserId, name: 'Chị Lan buồng phòng' });
    // danh sách nhân viên buồng phòng kèm khối lượng được giao; lễ tân không nằm trong danh sách
    const staff = (await hk.get(`/api/properties/${P}/housekeeping/staff`).expect(200)).body as { id: string; rooms: number }[];
    expect(staff.find((s) => s.id === hkUserId)?.rooms).toBe(2);
    expect(staff.some((s) => s.id === foUserId)).toBe(false);
    // nhân viên chỉ có chức danh buồng phòng (không gán vai trò trực tiếp) vẫn được giao phòng
    const pos = await ctx.prisma.position.create({ data: { code: `HK-T${Date.now() % 100000}`, name: 'Buồng phòng thử', department: 'Buồng phòng', roles: ['HOUSEKEEPING'], perms: ['HK.STATUS'] } });
    const u = await ctx.prisma.user.create({ data: { username: `hk.pos${Date.now() % 100000}`, fullName: 'Chức danh buồng phòng', passwordHash: 'x', positions: { create: { positionId: pos.id, propertyId: P } } } });
    await ctx.http().post(`/api/properties/${P}/housekeeping/assign`).send({ roomIds: [b.id], userId: u.id }).expect(201);
    const staff2 = (await ctx.http().get(`/api/properties/${P}/housekeeping/staff`).expect(200)).body as { id: string; rooms: number }[];
    expect(staff2.find((s) => s.id === u.id)?.rooms).toBe(1);
  });

  it('báo hỏng khoá bán phòng theo ngày; sửa xong thì mở bán lại và phòng về DIRTY', async () => {
    const r = await room(ctx.prisma, P, '203');
    await hk.post(`/api/rooms/${r.id}/out-of-order`).send({ from: bd, to: addDays(bd, 3), reason: 'Hỏng điều hoà' }).expect(403);
    const o = await ctx.http().post(`/api/rooms/${r.id}/out-of-order`).send({ from: bd, to: addDays(bd, 3), reason: 'Hỏng điều hoà' }).expect(201);
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: r.id } })).hkStatus).toBe('OUT_OF_ORDER');
    await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách X' }, checkIn: addDays(bd, 1), checkOut: addDays(bd, 2), rooms: [{ roomId: r.id }] }).expect(409);
    const grid = await ctx.http().get(`/api/properties/${P}/grid?from=${bd}&to=${addDays(bd, 3)}`).expect(200);
    expect(grid.body.rooms.find((x: { number: string }) => x.number === '203').nights.map((n: { state: string }) => n.state)).toEqual(['OUT_OF_ORDER', 'OUT_OF_ORDER', 'OUT_OF_ORDER']);
    const board = await hk.get(`/api/properties/${P}/housekeeping`).expect(200);
    expect(board.body.rooms.find((x: { number: string }) => x.number === '203').frontStatus).toBe('OUT_OF_ORDER');
    expect(board.body.summary.outOfOrder).toBe(1);
    // trùng với phòng đang có khách thì không báo hỏng được
    const r101 = await room(ctx.prisma, P, '101');
    await ctx.http().post(`/api/rooms/${r101.id}/out-of-order`).send({ from: bd, to: addDays(bd, 1), reason: 'Thử' }).expect(409);

    const back = await ctx.http().post(`/api/out-of-orders/${o.body.id}/return`).expect(201);
    expect(back.body.freedNights).toBe(3);
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: r.id } })).hkStatus).toBe('DIRTY');
    await ctx.http().post(`/api/out-of-orders/${o.body.id}/return`).expect(409);
    await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Y' }, checkIn: addDays(bd, 1), checkOut: addDays(bd, 2), rooms: [{ roomId: r.id }] }).expect(201);
  });

  it('lễ tân thấy trạng thái phòng đổi ngay qua WebSocket', async () => {
    await ctx.app.listen(0);
    const port = (ctx.app.getHttpServer().address() as { port: number }).port;
    const s = io(`http://127.0.0.1:${port}/realtime`, { transports: ['websocket'], auth: { token: ctx.adminToken } });
    try {
      expect((await s.timeout(5000).emitWithAck('subscribe', { rooms: [`property:${P}`] })).joined).toEqual([`property:${P}`]);
      const got = new Promise<Record<string, unknown>>((res) => s.once('room.status', res));
      const r = await room(ctx.prisma, P, '202');
      await ctx.prisma.room.update({ where: { id: r.id }, data: { hkStatus: 'DIRTY' } });
      await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEANING' }).expect(201);
      expect(await got).toMatchObject({ roomId: r.id, number: '202', hkStatus: 'CLEANING', by: 'Chị Lan buồng phòng' });
    } finally {
      s.close();
    }
    const hs = io(`http://127.0.0.1:${port}/realtime`, { transports: ['websocket'], auth: { token: hkToken } });
    try {
      expect((await hs.timeout(5000).emitWithAck('subscribe', { rooms: [`property:${P}`, 'property:LE_GARDEN'] })).joined).toEqual([`property:${P}`]);
    } finally {
      hs.close();
    }
  });
});
