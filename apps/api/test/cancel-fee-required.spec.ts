import { addDays, fromDbDate } from '@lc/shared';
import { client, login, makeApp } from './helpers';

type Ctx = Awaited<ReturnType<typeof makeApp>>;
type Http = ReturnType<typeof client>;
type GridRoom = { id: string; kind: string; nights: { state: string }[] };

/**
 * BUS-05 (kế hoạch khắc phục 26/12/2026). Huỷ muộn hoặc đánh dấu không đến mà không gửi trường feeAmount
 * không được trở thành đường miễn phí: hoặc bị từ chối, hoặc thu đúng phí chính sách.
 * Trước bản sửa, mục (1), (2), (6) đỏ: lễ tân không có quyền miễn phí vẫn huỷ được mà folio không có dòng phí nào.
 * Các mục còn lại là cách làm đúng đã có, phải giữ nguyên: thu đủ phí, miễn giảm có quyền, huỷ trong hạn miễn phí,
 * và kiểm toán đêm đánh "không đến" hàng loạt (không cọc thì không thu) theo chính sách QĐ-04 duyệt 26/12/2026.
 */
describe('BUS-05: không bỏ qua phí huỷ khi thiếu trường feeAmount', () => {
  let ctx: Ctx;
  let admin: Http;
  let fo: Http;
  let bd: string;
  const P = 'LE_BOUTIQUE';
  const PW = 'MatKhau@123';
  const RATE = 1_800_000n;
  const book = async (from: string, nights = 2) => {
    const to = addDays(from as never, nights);
    const g = (await admin.get(`/api/properties/${P}/grid?from=${from}&to=${to}`).expect(200)).body;
    const free = (g.rooms as GridRoom[]).find((r) => r.kind === 'STANDARD' && r.nights.every((n) => n.state === 'FREE'))!;
    const res = (await admin.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách Huỷ Muộn' }, checkIn: from, checkOut: to, rooms: [{ roomId: free.id, ratePerNight: RATE.toString() }] }).expect(201)).body;
    return res.id as string;
  };
  const feeCharged = async (reservationId: string) => (await ctx.prisma.folioLine.aggregate({ where: { folio: { reservationId }, department: 'CANCEL_FEE' }, _sum: { gross: true } }))._sum.gross ?? 0n;
  const quote = async (id: string, kind: 'CANCEL' | 'NO_SHOW') => BigInt((await admin.get(`/api/reservations/${id}/cancel-fee?kind=${kind}`).expect(200)).body.amount);
  const status = async (id: string) => (await ctx.prisma.reservation.findUniqueOrThrow({ where: { id } })).status;
  beforeAll(async () => {
    ctx = await makeApp();
    admin = ctx.http();
    const u = await admin.post('/api/users').send({ username: 'reg.fo5', fullName: 'Lễ tân thử', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] });
    if (u.status !== 201) throw new Error(JSON.stringify(u.body));
    fo = client(ctx.app, await login(ctx.app, 'reg.fo5', PW));
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
  });
  afterAll(async () => ctx.app.close());

  it('(1) huỷ muộn không gửi feeAmount: không được huỷ mà không thu phí', async () => {
    const id = await book(bd);
    const policy = await quote(id, 'CANCEL');
    expect(policy).toBeGreaterThan(0n);
    const r = await fo.post(`/api/reservations/${id}/cancel`).send({ reason: 'Khách đổi lịch' });
    const fee = await feeCharged(id);
    // đúng: bị từ chối (đặt phòng còn nguyên), hoặc huỷ và thu đủ phí chính sách
    expect((r.status >= 400 && (await status(id)) === 'CONFIRMED') || fee === policy).toBe(true);
  });

  it('(2) không đến không gửi feeAmount: không được đánh dấu mà không thu phí', async () => {
    const id = await book(bd);
    const policy = await quote(id, 'NO_SHOW');
    expect(policy).toBeGreaterThan(0n);
    const r = await fo.post(`/api/reservations/${id}/no-show`).send({ reason: 'Khách không đến' });
    const fee = await feeCharged(id);
    expect((r.status >= 400 && (await status(id)) === 'CONFIRMED') || fee === policy).toBe(true);
  });

  it('(3) gửi đủ phí chính sách thì huỷ được và folio có dòng phí', async () => {
    const id = await book(bd);
    const policy = await quote(id, 'CANCEL');
    await fo.post(`/api/reservations/${id}/cancel`).send({ reason: 'Khách đổi lịch', feeAmount: policy.toString() }).expect(201);
    expect(await feeCharged(id)).toBe(policy);
  });

  it('(4) gửi phí 0 khi không có quyền miễn phí thì bị từ chối', async () => {
    const id = await book(bd);
    await fo.post(`/api/reservations/${id}/cancel`).send({ reason: 'Khách đổi lịch', feeAmount: '0' }).expect(403);
    expect(await status(id)).toBe('CONFIRMED');
  });

  it('(5) huỷ trong hạn miễn phí, không gửi feeAmount, vẫn huỷ được và không có phí', async () => {
    const id = await book(addDays(bd as never, 5));
    expect(await quote(id, 'CANCEL')).toBe(0n);
    await fo.post(`/api/reservations/${id}/cancel`).send({ reason: 'Khách đổi lịch' }).expect(201);
    expect(await feeCharged(id)).toBe(0n);
  });
  it('(6) câu báo khi thiếu số phí nêu số phí theo chính sách và việc cần làm; đặt phòng còn nguyên', async () => {
    const id = await book(bd);
    const c = await fo.post(`/api/reservations/${id}/cancel`).send({ reason: 'Khách đổi lịch' }).expect(400);
    expect(c.body.message).toMatch(/Chưa huỷ được: chính sách thu 1\.800\.000 ₫/);
    expect(c.body.message).toMatch(/Nhập số phí thu rồi làm lại/);
    const n = await fo.post(`/api/reservations/${id}/no-show`).send({ reason: 'Khách không đến' }).expect(400);
    expect(n.body.message).toMatch(/Chưa đánh dấu không đến được: chính sách thu 1\.800\.000 ₫/);
    expect(await status(id)).toBe('CONFIRMED');
    expect(await feeCharged(id)).toBe(0n);
    // quản trị cũng phải ghi rõ số phí: thiếu trường không phải là một cách miễn phí
    await admin.post(`/api/reservations/${id}/cancel`).send({ reason: 'Khách đổi lịch' }).expect(400);
    expect(await status(id)).toBe('CONFIRMED');
  });

  it('(7) không đến từng khách: gửi đủ phí thì được và có dòng phí; gửi 0 không có quyền miễn thì bị từ chối', async () => {
    const a = await book(bd);
    await fo.post(`/api/reservations/${a}/no-show`).send({ reason: 'Khách không đến', feeAmount: '0' }).expect(403);
    expect(await status(a)).toBe('CONFIRMED');
    const policy = await quote(a, 'NO_SHOW');
    await fo.post(`/api/reservations/${a}/no-show`).send({ reason: 'Khách không đến', feeAmount: policy.toString() }).expect(201);
    expect(await status(a)).toBe('NO_SHOW');
    expect(await feeCharged(a)).toBe(policy);
  });

  it('(8) người có quyền miễn giảm ghi rõ phí 0 thì huỷ được, nhật ký giữ số phí chính sách', async () => {
    const id = await book(bd);
    const policy = await quote(id, 'CANCEL');
    await admin.post(`/api/reservations/${id}/cancel`).send({ reason: 'Quản lý miễn phí huỷ', feeAmount: '0' }).expect(201);
    expect(await feeCharged(id)).toBe(0n);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'reservation.cancel', entityId: id } });
    expect(log.after).toMatchObject({ fee: '0', policyFee: policy.toString() });
  });

  it('(9) kiểm toán đêm đánh không đến hàng loạt không đổi: đặt phòng không cọc chuyển Không đến và không thu phí', async () => {
    const id = await book(bd);
    await admin.post(`/api/properties/${P}/night-audit`).send({ markNoShows: true }).expect(201);
    expect(await status(id)).toBe('NO_SHOW');
    expect(await feeCharged(id)).toBe(0n);
  });
});
