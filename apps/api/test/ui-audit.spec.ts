import { addDays, fromDbDate } from '@lc/shared';
import { client, login, makeApp } from './helpers';

const P = 'LE_GARDEN';
const PW = 'MatKhau@123';

/**
 * Rà giao diện 13/12 (8 phân hệ, trang chủ lễ tân, chi tiết đặt phòng): nhóm cảnh báo trên chuông, trễ Night Audit,
 * cờ ô phòng, kiểm giấy tờ khi nhận phòng, spa hôm nay, huỷ trả phòng ghi lý do, cờ đã xuất hoá đơn.
 */
describe('Rà giao diện 13/12', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let bd: string;
  const env: Record<string, string | undefined> = {};
  const setEnv = (k: string, v: string | undefined) => {
    if (!(k in env)) env[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  };
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const used = new Set<string>();
  /** Phòng trống 2 đêm từ ngày kinh doanh, chưa dùng trong bộ này, đặt sẵn trạng thái đã kiểm để nhận phòng được */
  const book = async (guest: Record<string, unknown>) => {
    const busy = new Set((await ctx.prisma.roomNight.findMany({ where: { propertyId: P, night: { gte: new Date(bd + 'T00:00:00Z'), lte: new Date(addDays(bd, 1) + 'T00:00:00Z') } }, select: { roomId: true } })).map((n) => n.roomId));
    const room = (await ctx.prisma.room.findMany({ where: { propertyId: P, isActive: true, kind: 'STANDARD' }, orderBy: { number: 'desc' } })).find((x) => !busy.has(x.id) && !used.has(x.id));
    if (!room) throw new Error('Hết phòng trống cho bộ test');
    used.add(room.id);
    await ctx.prisma.room.update({ where: { id: room.id }, data: { hkStatus: 'INSPECTED' } });
    return (await ctx.http().post('/api/reservations').send({ propertyId: P, guest, checkIn: bd, checkOut: addDays(bd, 2), adults: 1, rooms: [{ roomId: room.id, ratePerNight: '1000000' }] }).expect(201)).body as { id: string; code: string };
  };

  beforeAll(async () => {
    ctx = await makeApp();
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    await ctx.http().post('/api/users').send({ username: 'ui.fo', fullName: 'Lễ tân Garden', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'ui.mg', fullName: 'Quản lý Garden', password: PW, roles: [{ role: 'MANAGER', propertyId: P }] }).expect(201);
  });
  afterAll(async () => {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await ctx.app.close();
  });

  it('chuông và trang chủ lễ tân: mục nào cũng có nhóm; ngày kinh doanh chậm hơn hôm nay thì báo Trễ Night Audit (khẩn)', async () => {
    const fo = await as('ui.fo');
    const items = (await fo.get(`/api/properties/${P}/inbox`).expect(200)).body.items as { key: string; category: string; count: number }[];
    for (const i of items) expect(['URGENT', 'OPS', 'SYSTEM']).toContain(i.category);

    // lùi ngày kinh doanh 3 ngày (giả lập quên chạy Night Audit), xong trả lại
    const prop = await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } });
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    await ctx.prisma.property.update({ where: { id: P }, data: { businessDate: new Date(addDays(today, -3) + 'T00:00:00Z') } });
    try {
      const late = (await fo.get(`/api/properties/${P}/inbox`).expect(200)).body.items as { key: string; category: string; count: number }[];
      const na = late.find((i) => i.key === 'na-late');
      expect(na).toMatchObject({ category: 'URGENT' });
      expect(na!.count).toBeGreaterThanOrEqual(2);
      const ws = (await fo.get(`/api/properties/${P}/workspace/fo`).expect(200)).body as { tasks: { key: string; category: string }[]; stats: { key: string; label: string }[] };
      expect(ws.tasks.find((t) => t.key === 'na-late')).toMatchObject({ category: 'URGENT' });
      for (const t of ws.tasks) expect(['URGENT', 'OPS', 'SYSTEM']).toContain(t.category);
      expect(ws.stats.find((s) => s.key === 'inhouse')?.label).toBe('Đang ở');
    } finally {
      await ctx.prisma.property.update({ where: { id: P }, data: { businessDate: prop.businessDate } });
    }
  });

  it('nhận phòng thiếu giấy tờ: mặc định cho nhận và ghi nhật ký; bật chặn thì lễ tân bị chặn, quản lý ghi lý do để cho nhận', async () => {
    const fo = await as('ui.fo');
    const mg = await as('ui.mg');
    setEnv('CHECKIN_ID_GUARD', undefined);
    const r1 = await book({ fullName: 'Khách thiếu giấy tờ một' });
    await fo.post(`/api/reservations/${r1.id}/check-in`).expect(201);
    const log = await ctx.prisma.auditLog.findFirst({ where: { action: 'reservation.check_in_missing_id', entityId: r1.id } });
    expect(log).not.toBeNull();

    setEnv('CHECKIN_ID_GUARD', 'on');
    const r2 = await book({ fullName: 'Khách thiếu giấy tờ hai' });
    expect((await fo.post(`/api/reservations/${r2.id}/check-in`).expect(409)).body.code).toBe('CHECKIN_ID_MISSING');
    await fo.post(`/api/reservations/${r2.id}/check-in`).send({ idReason: 'Khách quên ví, gửi ảnh sau' }).expect(403);
    await mg.post(`/api/reservations/${r2.id}/check-in`).send({ idReason: 'ngắn' }).expect(400);
    await mg.post(`/api/reservations/${r2.id}/check-in`).send({ idReason: 'Khách quên ví, gửi ảnh CCCD sau' }).expect(201);

    // đủ giấy tờ thì không hỏi
    const r3 = await book({ fullName: 'Khách đủ giấy tờ', nationality: 'VN', idType: 'CCCD', idNumber: '079912345678' });
    await fo.post(`/api/reservations/${r3.id}/check-in`).expect(201);
    setEnv('CHECKIN_ID_GUARD', undefined);
  });

  it('sơ đồ phòng gắn cờ VIP, còn nợ, thiếu khai báo cho phòng đang ở', async () => {
    const a = ctx.http();
    const r = await book({ fullName: 'Khách VIP Garden' });
    const g = await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: r.id }, select: { guestId: true } });
    await ctx.prisma.guest.update({ where: { id: g.guestId }, data: { vip: 'V1' } });
    await a.post(`/api/reservations/${r.id}/check-in`).expect(201);
    const folio = await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: r.id } });
    await a.post(`/api/folios/${folio.id}/charges`).send({ department: 'MINIBAR', gross: '120000', description: 'Nước suối' }).expect(201);
    const hs = (await a.get(`/api/properties/${P}/hotel-status`).expect(200)).body as { rooms: { reservationId: string | null; flags: string[] }[] };
    const tile = hs.rooms.find((x) => x.reservationId === r.id);
    expect(tile?.flags).toEqual(expect.arrayContaining(['VIP', 'BALANCE', 'RESIDENCE']));
  });

  it('spa hôm nay: số lịch, % phòng trị liệu, kỹ thuật viên trong ca', async () => {
    const s = (await ctx.http().get('/api/properties/LE_HARMONY/spa/today').expect(200)).body;
    expect(s).toMatchObject({ propertyId: 'LE_HARMONY', appointments: expect.any(Number), inProgress: expect.any(Number), rooms: expect.any(Number), utilizationPct: expect.any(Number), therapistsOnDuty: expect.any(Number) });
    expect(s.utilizationPct).toBeGreaterThanOrEqual(0);
    expect(s.utilizationPct).toBeLessThanOrEqual(100);
  });

  it('chi tiết đặt phòng: chưa xuất hoá đơn thì einvoiced = false; huỷ trả phòng ghi lý do vào nhật ký', async () => {
    const a = ctx.http();
    const r = await book({ fullName: 'Khách huỷ trả phòng', nationality: 'VN', idType: 'CCCD', idNumber: '079912345679' });
    await a.post(`/api/reservations/${r.id}/check-in`).expect(201);
    await a.post(`/api/reservations/${r.id}/check-out`).send({ payments: [], waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    const ov = (await a.get(`/api/reservations/${r.id}/overview`).expect(200)).body;
    expect(ov).toMatchObject({ status: 'CHECKED_OUT', einvoiced: false });
    expect(ov.actions.edit).toBe(false);
    await a.post(`/api/reservations/${r.id}/undo-check-out`).send({ reason: 'Khách quay lại ở thêm' }).expect(201);
    const log = await ctx.prisma.auditLog.findFirst({ where: { action: 'reservation.undo_check_out', entityId: r.id }, orderBy: { id: 'desc' } });
    expect(log?.after).toMatchObject({ reason: 'Khách quay lại ở thêm' });
  });
});
