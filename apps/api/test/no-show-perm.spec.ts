import { LEAN_POSITION_TEMPLATES, POSITION_TEMPLATES, addDays, expandPerms, fromDbDate } from '@lc/shared';
import { client, login, makeApp } from './helpers';

type Ctx = Awaited<ReturnType<typeof makeApp>>;
type Http = ReturnType<typeof client>;
type GridRoom = { id: string; kind: string; nights: { state: string }[] };

/**
 * Tách quyền đánh không đến khỏi quyền huỷ (chủ dự án duyệt 26/12/2026).
 * - Quyền riêng FO.RES.NOSHOW: đánh không đến từng đặt phòng mà không huỷ được đặt phòng.
 * - Người đang có quyền huỷ (FO.RES.CANCEL) vẫn đánh không đến như trước: không ai mất việc đang làm được.
 * - Không chức danh mẫu nào được cấp sẵn quyền mới mà trước đó chưa có quyền huỷ: quản trị tự cấp trên màn hình.
 * - Báo cáo sáng "Không đến: phí đã thu và chưa thu" để quản lý xem các đặt phòng chốt ngày không thu phí.
 */
describe('Quyền riêng đánh không đến và báo cáo phí không đến', () => {
  let ctx: Ctx;
  let admin: Http;
  let night: Http; // chỉ có quyền đánh không đến
  let plain: Http; // lễ tân không có quyền huỷ lẫn quyền đánh không đến
  let legacy: Http; // tài khoản theo vai trò, không gắn chức danh
  let bd: string;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  const RATE = 1_800_000n;
  const book = async () => {
    const to = addDays(bd as never, 2);
    const g = (await admin.get(`/api/properties/${P}/grid?from=${bd}&to=${to}`).expect(200)).body;
    const free = (g.rooms as GridRoom[]).find((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE'))!;
    return (await admin.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Không Đến' }, checkIn: bd, checkOut: to, rooms: [{ roomId: free.id, ratePerNight: RATE.toString() }] }).expect(201)).body as { id: string; code: string };
  };
  const feeCharged = async (reservationId: string) => (await ctx.prisma.folioLine.aggregate({ where: { folio: { reservationId }, department: 'CANCEL_FEE' }, _sum: { gross: true } }))._sum.gross ?? 0n;
  const quote = async (id: string) => (await admin.get(`/api/reservations/${id}/cancel-fee?kind=NO_SHOW`).expect(200)).body.amount as string;
  const status = async (id: string) => (await ctx.prisma.reservation.findUniqueOrThrow({ where: { id } })).status;
  const account = async (username: string, code: string, perms: string[]) => {
    const pos = (await admin.post('/api/positions').send({ code, name: `Thử ${code}`, department: 'Thử', roles: ['FRONT_OFFICE'], perms }).expect(201)).body;
    await admin.post('/api/users').send({ username, fullName: `Thử ${code}`, password: PW, positions: [{ positionId: pos.id, propertyId: P }] }).expect(201);
    return client(ctx.app, await login(ctx.app, username, PW));
  };
  beforeAll(async () => {
    ctx = await makeApp();
    admin = ctx.http();
    night = await account('ns.night', 'NS-ONLY', ['FO.RES.NOSHOW']);
    plain = await account('ns.plain', 'NS-NONE', ['FO.RES.EDIT']);
    await admin.post('/api/users').send({ username: 'ns.legacy', fullName: 'Lễ tân theo vai trò', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    legacy = client(ctx.app, await login(ctx.app, 'ns.legacy', PW));
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
  });
  afterAll(async () => ctx.app.close());

  it('(1) người chỉ có quyền đánh không đến: đánh được, thu đủ phí chính sách', async () => {
    const r = await book();
    const fee = await quote(r.id);
    await night.post(`/api/reservations/${r.id}/no-show`).send({ reason: 'Khách không đến, đã gọi hai lần', feeAmount: fee }).expect(201);
    expect(await status(r.id)).toBe('NO_SHOW');
    expect(await feeCharged(r.id)).toBe(BigInt(fee));
  });

  it('(2) quyền đánh không đến không kèm quyền huỷ, và không kèm quyền miễn phí', async () => {
    const r = await book();
    await night.post(`/api/reservations/${r.id}/cancel`).send({ reason: 'Thử huỷ bằng quyền không đến', feeAmount: await quote(r.id) }).expect(403);
    await night.post(`/api/reservations/${r.id}/no-show`).send({ reason: 'Khách không đến', feeAmount: '0' }).expect(403);
    expect(await status(r.id)).toBe('CONFIRMED');
  });

  it('(3) lễ tân không có cả hai quyền vẫn bị từ chối, câu báo không lộ mã quyền', async () => {
    const r = await book();
    const res = await plain.post(`/api/reservations/${r.id}/no-show`).send({ reason: 'Khách không đến', feeAmount: await quote(r.id) }).expect(403);
    expect(res.body.message).not.toMatch(/FO\.RES/);
    expect(await status(r.id)).toBe('CONFIRMED');
  });

  it('(4) người đang có quyền huỷ (tài khoản theo vai trò) vẫn đánh không đến như trước', async () => {
    const r = await book();
    await legacy.post(`/api/reservations/${r.id}/no-show`).send({ reason: 'Khách không đến', feeAmount: await quote(r.id) }).expect(201);
    expect(await status(r.id)).toBe('NO_SHOW');
  });

  it('(5) không chức danh mẫu nào tự có quyền mới khi trước đó chưa có quyền huỷ', () => {
    for (const t of [...POSITION_TEMPLATES, ...LEAN_POSITION_TEMPLATES]) {
      const codes = expandPerms(t.perms);
      if (codes.includes('FO.RES.NOSHOW')) expect(`${t.code}: ${codes.includes('FO.RES.CANCEL')}`).toBe(`${t.code}: true`);
    }
  });

  it('(6) báo cáo sáng: đặt phòng chốt ngày đánh không đến, không cọc hiện "Chưa thu phí"; đặt phòng đã thu hiện số phí', async () => {
    const bulk = await book();
    await admin.post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }).expect(201);
    expect(await status(bulk.id)).toBe('NO_SHOW');
    const rep = (await admin.get(`/api/reports/no-show-fees?propertyId=${P}&from=${bd}&to=${bd}`).expect(200)).body as { rows: { code: string; fee: string; how: string; note: string; by: string }[]; subtitle: string };
    const row = rep.rows.find((x) => x.code === bulk.code)!;
    expect(row).toMatchObject({ how: 'Khi chốt ngày', note: 'Chưa thu phí' });
    expect(BigInt(row.fee)).toBe(0n);
    const paid = rep.rows.filter((x) => x.note === 'Đã ghi phí');
    expect(paid.length).toBe(2); // mục (1) và (4)
    expect(paid.every((x) => x.how === 'Từng đặt phòng' && BigInt(x.fee) > 0n)).toBe(true);
    expect(paid.map((x) => x.by).sort()).toEqual(['ns.legacy', 'ns.night']);
    expect(rep.subtitle).toContain('chưa thu phí');
    // người chỉ xem báo cáo không sửa gì: số phí trên folio không đổi sau khi chạy báo cáo
    expect(await feeCharged(bulk.id)).toBe(0n);
  });
});
