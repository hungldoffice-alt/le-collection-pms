import { addDays } from '@lc/shared';
import request from 'supertest';
import { AnomalyService, isQuietHour } from '../src/security/anomaly.service';
import { client, login, makeApp, window } from './helpers';

// Phase 155: bộ này kiểm luồng hợp đồng giá / hạn mức cũ; kiểm soát hợp đồng điện tử được kiểm ở hardening-40
process.env.ECONTRACT_GUARD = 'off';

/** Gia cố đợt 7 (Phase 21–24): chặn ghi nợ đối tác quá hạn, phiếu bảo trì, cảnh báo bất thường */
describe('Gia cố đợt 7', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const P = 'LE_JARDIN';
  const PW = 'MatKhau@123';
  let bd: string;
  let mg: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;
  let anomaly: AnomalyService;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'h7.fo', fullName: 'Lễ tân', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'h7.mg', fullName: 'Quản lý', password: PW, roles: [{ role: 'MANAGER', propertyId: P }] }).expect(201);
    fo = client(ctx.app, await login(ctx.app, 'h7.fo', PW));
    mg = client(ctx.app, await login(ctx.app, 'h7.mg', PW));
    bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    anomaly = ctx.app.get(AnomalyService);
  });
  afterAll(async () => ctx.app.close());

  const freeRoom = async (ci: string, co: string) =>
    ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(ci + 'T00:00:00Z'), lt: new Date(co + 'T00:00:00Z') } } } }, orderBy: { number: 'desc' } });
  const booking = async (name: string, ci?: string, co?: string) => {
    const w = ci && co ? { checkIn: ci, checkOut: co } : window(1);
    const r = await freeRoom(w.checkIn, w.checkOut);
    return (await ctx.http().post('/api/reservations').send({ propertyId: P, guest: { fullName: name }, ...w, rooms: [{ roomId: r.id, ratePerNight: '1000000' }] }).expect(201)).body as { id: string; code: string; folios: { id: string }[]; rooms: { roomId: string }[] };
  };

  it('P21: đối tác có hạn mức mà còn hoá đơn quá hạn thì không chuyển thêm công nợ', async () => {
    const c = (await ctx.http().post('/api/ar/companies').send({ code: 'CTY-H7', name: 'Công ty H7', taxCode: '0312345679', paymentTermDays: 15, creditLimit: '50000000' }).expect(201)).body;
    const r1 = await booking('Khách H7 1');
    const p1 = (await ctx.http().post(`/api/folios/${r1.folios[0].id}/payments`).send({ method: 'CITY_LEDGER', amount: '1000000', agentId: c.id }).expect(201)).body;
    // hoá đơn đến hạn từ trước ngày kinh doanh
    await ctx.prisma.arInvoice.update({ where: { paymentId: p1.id }, data: { dueDate: new Date(addDays(bd, -1) + 'T00:00:00Z') } });
    const r2 = await booking('Khách H7 2');
    const e = await ctx.http().post(`/api/folios/${r2.folios[0].id}/payments`).send({ method: 'CITY_LEDGER', amount: '1000000', agentId: c.id }).expect(409);
    expect(e.body.message).toContain('quá hạn');
    const q = (await ctx.http().get(`/api/properties/${P}/city-ledger-queue?all=1`).expect(200)).body;
    expect(q.agents.find((a: { id: string }) => a.id === c.id)).toMatchObject({ overdue: '1000000', blocked: true });
    // đối tác không đặt hạn mức (OTA) thì không áp dụng
    await ctx.http().patch(`/api/ar/accounts/${c.id}`).send({ creditLimit: null }).expect(200);
    await ctx.http().post(`/api/folios/${r2.folios[0].id}/payments`).send({ method: 'CITY_LEDGER', amount: '1000000', agentId: c.id }).expect(201);
  });

  it('P22: tạm ngừng cần lý do + ngày xong; báo hỏng liệt kê đặt phòng vướng; nhắc quá hạn', async () => {
    const room = await freeRoom(bd, addDays(bd, 1));
    await fo.post(`/api/rooms/${room.id}/hk-status`).send({ status: 'OUT_OF_SERVICE', note: 'Hỏng điều hoà' }).expect(400);
    await fo.post(`/api/rooms/${room.id}/hk-status`).send({ status: 'OUT_OF_SERVICE', until: addDays(bd, 2) }).expect(400);
    await fo.post(`/api/rooms/${room.id}/hk-status`).send({ status: 'OUT_OF_SERVICE', note: 'Hỏng điều hoà', until: addDays(bd, 2) }).expect(201);
    expect(await ctx.prisma.room.findUniqueOrThrow({ where: { id: room.id } })).toMatchObject({ oosReason: 'Hỏng điều hoà' });
    // quá ngày dự kiến xong
    await ctx.prisma.room.update({ where: { id: room.id }, data: { oosUntil: new Date(addDays(bd, -1) + 'T00:00:00Z') } });
    const od = (await mg.get(`/api/properties/${P}/maintenance/overdue`).expect(200)).body as { kind: string; room: string }[];
    expect(od).toContainEqual(expect.objectContaining({ kind: 'OOS', room: room.number }));
    const ws = (await mg.get(`/api/properties/${P}/workspace/hk`).expect(200)).body as { tasks: { key: string; count: number }[] };
    expect(ws.tasks.find((t) => t.key === 'maint-overdue')!.count).toBeGreaterThanOrEqual(1);
    await fo.post(`/api/rooms/${room.id}/hk-status`).send({ status: 'DIRTY' }).expect(201);
    expect(await ctx.prisma.room.findUniqueOrThrow({ where: { id: room.id } })).toMatchObject({ oosReason: null, oosUntil: null });

    // báo hỏng đè lên đặt phòng: 409 kèm danh sách
    const w = window(2);
    const r = await booking('Khách vướng báo hỏng', w.checkIn, w.checkOut);
    const rid = r.rooms?.[0]?.roomId ?? (await ctx.prisma.reservationRoom.findFirstOrThrow({ where: { reservationId: r.id } })).roomId;
    const e = await ctx.http().post(`/api/rooms/${rid}/out-of-order`).send({ from: w.checkIn, to: w.checkOut, reason: 'Thấm trần', ticketRef: 'KT-001' }).expect(409);
    expect(e.body.conflicts).toEqual([expect.objectContaining({ code: r.code, nights: [w.checkIn, addDays(w.checkIn, 1)] })]);
    // báo hỏng có số phiếu sửa
    const w2 = window(1);
    const free = await freeRoom(w2.checkIn, w2.checkOut);
    await ctx.http().post(`/api/rooms/${free.id}/out-of-order`).send({ from: w2.checkIn, to: w2.checkOut, reason: 'Thay bồn cầu', ticketRef: 'KT-002' }).expect(201);
    expect((await ctx.prisma.roomOutOfOrder.findFirstOrThrow({ where: { roomId: free.id } })).ticketRef).toBe('KT-002');
  });

  it('P23: cảnh báo sai mật khẩu, thiết bị lạ, huỷ / hoàn dồn dập, xuất dữ liệu ngoài giờ; quản lý xử lý', async () => {
    await anomaly.scan(); // bỏ qua nhật ký trước đó
    const srv = () => request(ctx.app.getHttpServer());
    for (let i = 0; i < 5; i++) await srv().post('/api/auth/login').send({ username: 'h7.fo', password: 'sai' }).expect(401);
    await srv().post('/api/auth/login').set('User-Agent', 'May-quen').send({ username: 'h7.mg', password: PW }).expect(200);
    await srv().post('/api/auth/login').set('User-Agent', 'May-la').send({ username: 'h7.mg', password: PW }).expect(200);
    await srv().post('/api/auth/login').set('User-Agent', 'May-quen').send({ username: 'h7.mg', password: PW }).expect(200);
    const now = new Date();
    for (let i = 0; i < 5; i++) await ctx.prisma.auditLog.create({ data: { actor: 'h7.cashier', propertyId: P, action: i % 2 ? 'folio.refund' : 'fnb.item.void', entity: 'payment', at: new Date(now.getTime() - (5 - i) * 60_000) } });
    const night = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 16)); // 23h giờ Việt Nam
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3)); // 10h
    await ctx.prisma.auditLog.create({ data: { actor: 'h7.fo', propertyId: P, action: 'residence.export', entity: 'residence', at: night } });
    await ctx.prisma.auditLog.create({ data: { actor: 'h7.fo', propertyId: P, action: 'residence.export', entity: 'residence', at: day } });
    expect(isQuietHour(night, [22, 6])).toBe(true);
    expect(isQuietHour(day, [22, 6])).toBe(false);

    const res = await anomaly.scan();
    // h7.mg đã đăng nhập ở beforeAll (không có User-Agent) nên cả "May-quen" lần đầu và "May-la" đều là máy lạ; lần quay lại "May-quen" thì không
    expect(res.alerts).toBe(5);
    expect((await anomaly.scan()).alerts).toBe(0); // không tạo trùng
    const list = (await mg.get('/api/security/alerts?open=1').expect(200)).body as { id: string; kind: string; actor: string }[];
    expect(list.map((a) => `${a.kind}:${a.actor}`).sort()).toEqual(['LOGIN_FAILED_REPEAT:h7.fo', 'LOGIN_NEW_DEVICE:h7.mg', 'LOGIN_NEW_DEVICE:h7.mg', 'OFF_HOURS_SENSITIVE:h7.fo', 'VOID_REFUND_BURST:h7.cashier']);
    await fo.get('/api/security/alerts').expect(403);
    const bo = (await mg.get(`/api/properties/${P}/workspace/bo`).expect(200)).body as { tasks: { key: string; count: number }[] };
    expect(bo.tasks.find((t) => t.key === 'security-alerts')!.count).toBe(5);
    await mg.post(`/api/security/alerts/${list[0].id}/ack`).send({ note: 'Đã gọi xác minh' }).expect(200);
    expect((await mg.get('/api/security/alerts?open=1').expect(200)).body).toHaveLength(4);
    expect(await ctx.prisma.auditLog.findFirst({ where: { action: 'security.alert_ack', entityId: list[0].id } })).toBeTruthy();
  });
});
