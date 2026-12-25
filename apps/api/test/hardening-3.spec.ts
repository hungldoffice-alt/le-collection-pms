import { client, login, makeApp, room, window } from './helpers';

process.env.VIETQR_ACCOUNT_NO = '0123456789';
process.env.VIETQR_ACCOUNT_NAME = 'CONG TY LE COLLECTION';
process.env.SEPAY_WEBHOOK_API_KEY = 'sepay-test-key';

let seq = 700000;
const sepayBody = (ref: string, amount: number) => ({
  id: ++seq, gateway: 'MBBank', transactionDate: '2026-12-08 10:15:00', accountNumber: '0123456789', subAccount: '', code: null,
  content: `MBVCB.1.${ref} tien phong`, transferType: 'in', description: '', transferAmount: amount, accumulated: 0, referenceCode: 'FT' + seq,
});

/** Gia cố đợt 3 (Phase 5–8): chuyển khoản lệch tiền, quyền xuất dữ liệu khách, kiểm phòng / minibar trước trả phòng, dọn gấp sau trả phòng. */
describe('Gia cố đợt 3', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let a: ReturnType<typeof client>;
  const L = 'LE_LODGE';

  beforeAll(async () => {
    ctx = await makeApp();
    a = ctx.http();
  });
  afterAll(async () => ctx.app.close());

  it('chuyển khoản thiếu: không coi là trả đủ, hiện ở Số dư gộp và chuông; gửi lại webhook không cộng tiền lần hai', async () => {
    const r = await room(ctx.prisma, L, 'T03');
    const res = (await a.post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách chuyển thiếu' }, ...window(1), rooms: [{ roomId: r.id }] }).expect(201)).body;
    const folioId = res.folios[0].id;
    await a.post(`/api/folios/${folioId}/charges`).send({ department: 'ROOM', gross: '1000000', description: 'Tiền phòng' }).expect(201);
    const req = (await a.post(`/api/folios/${folioId}/payment-requests`).send({}).expect(201)).body;
    const body = sepayBody(req.paymentRef, 600000);
    const send = () => a.post('/api/webhooks/sepay').set('Authorization', 'Apikey sepay-test-key').send(body);
    await send().expect(200);
    const dup = await send().expect(200);
    expect(dup.body).toMatchObject({ duplicate: true });
    expect((await a.get(`/api/folios/${folioId}`)).body.totals.balance).toBe('400000');
    const sum = (await a.get(`/api/reports/balances/summary?propertyId=${L}`).expect(200)).body;
    expect(sum.paymentMismatches).toEqual(expect.arrayContaining([expect.objectContaining({ paymentRef: req.paymentRef, kind: 'UNDERPAID', difference: '-400000' })]));
    const inbox = (await a.get(`/api/properties/${L}/inbox`).expect(200)).body;
    expect(inbox.items.find((i: { key: string }) => i.key === 'pay-mismatch')?.count).toBeGreaterThanOrEqual(1);
  });

  it('xuất file khai báo lưu trú cần quyền khai báo; xuất dữ liệu khách cần quyền xuất', async () => {
    const pos = Object.fromEntries(((await a.get('/api/positions').expect(200)).body as { id: string; code: string }[]).map((p) => [p.code, p.id]));
    await a.post('/api/users').send({ username: 'h3.concierge', fullName: 'Hành lý', password: 'MatKhau@123', positions: [{ positionId: pos.CONCIERGE, propertyId: L }] }).expect(201);
    const c = client(ctx.app, await login(ctx.app, 'h3.concierge', 'MatKhau@123'));
    await c.get(`/api/properties/${L}/residence.csv?kind=VN`).expect(403);
    expect((await a.get(`/api/properties/${L}/residence.csv?kind=VN`)).status).not.toBe(403); // quản trị qua được bước quyền (400 = ngày chưa có người lưu trú)
  });

  it('buồng phòng kiểm phòng + minibar trước khi trả: minibar vào folio, lễ tân thấy cờ; trả phòng thì phòng thành dọn gấp', async () => {
    const r = await room(ctx.prisma, L, 'T02');
    await ctx.prisma.room.update({ where: { id: r.id }, data: { hkStatus: 'CLEAN' } });
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: L } })).businessDate.toISOString().slice(0, 10);
    const next = new Date(Date.parse(bd) + 864e5).toISOString().slice(0, 10);
    const res = (await a.post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách minibar' }, checkIn: bd, checkOut: next, rooms: [{ roomId: r.id, ratePerNight: '0' }] }).expect(201)).body;
    await a.post(`/api/reservations/${res.id}/check-in`).expect(201);
    await a.post(`/api/reservations/${res.id}/departure-check`).send({ roomId: r.id, minibar: [{ description: 'Nước suối', gross: '30000', quantity: 2 }], note: 'Phòng ổn' }).expect(201);
    const f = (await a.get(`/api/folios/${res.folios[0].id}`).expect(200)).body;
    expect(f.lines.some((l: { department: string; gross: string }) => l.department === 'MINIBAR' && l.gross === '30000')).toBe(true);
    const day = (await a.get(`/api/properties/${L}/movements?date=${next}`)).body;
    const dep = day.departures?.find((d: { id: string }) => d.id === res.id);
    expect(dep.departureCheck[0]).toMatchObject({ number: 'T02', note: 'Phòng ổn' });
    await a.post(`/api/folios/${res.folios[0].id}/payments`).send({ method: 'CASH', amount: '30000' }).expect(201);
    await a.post(`/api/reservations/${res.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    const board = (await a.get(`/api/properties/${L}/housekeeping`).expect(200)).body;
    const t2 = board.rooms.find((x: { number: string }) => x.number === 'T02');
    expect(t2).toMatchObject({ hkStatus: 'DIRTY', turnover: true });
    await a.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEANING' }).expect(201);
    await a.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEAN' }).expect(201);
    expect((await ctx.prisma.room.findUniqueOrThrow({ where: { id: r.id } })).turnoverAt).toBeNull();
  });
});
