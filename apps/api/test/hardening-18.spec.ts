import { createServer, type Server } from 'node:http';
import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { backoffMs, signWebhook } from '../src/integrations/webhook-policy';
import { matchKey, newApiKey } from '../src/integrations/api-key';
import { detectNearCapDiscounts, detectSplits } from '../src/night-audit/exception-rules';
import { expiringSoon, overBudget } from '../src/hr/hr-alert';
import { HrAlertService } from '../src/hr/hr-alert.service';
import { OutboundWebhookService } from '../src/integrations/outbound-webhook.service';
import { ExceptionScannerService } from '../src/night-audit/exception-scanner.service';
import { client, login, makeApp } from './helpers';

/** Gia cố đợt 18 (Phase 65–68): bất khả kháng, nhân sự nghỉ / đình chỉ, ngoại lệ sau Night Audit, webhook + khoá API */
describe('Gia cố đợt 18', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';
  const P = 'LE_GARDEN';

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'h18.fo', fullName: 'h18.fo', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'h18.mg', fullName: 'h18.mg', password: PW, roles: [{ role: 'MANAGER', propertyId: P }] }).expect(201);
  });
  afterAll(async () => {
    delete process.env.WEBHOOK_MAX_ATTEMPTS;
    delete process.env.WEBHOOK_SIGNING_SECRET;
    await ctx.app.close();
  });

  const freeRoom = async (ci: string, co: string) =>
    ctx.prisma.room.findFirstOrThrow({ where: { propertyId: P, isActive: true, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: toDbDate(ci), lt: toDbDate(co) } } } }, orderBy: { number: 'desc' } });
  const book = async (http: ReturnType<typeof client>, ci: string, co: string, rate = '1000000') => {
    const r = await freeRoom(ci, co);
    return (await http.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách kẹt bão' }, checkIn: ci, checkOut: co, rooms: [{ roomId: r.id, ratePerNight: rate }] }).expect(201)).body as { id: string; folios: { id: string }[] };
  };

  it('P65: sự kiện bất khả kháng: chỉ quản lý khai báo; lễ tân miễn phí huỷ, giữ cọc làm tín dụng, gia hạn giá hỗ trợ; báo cáo tách riêng', async () => {
    const fo = client(ctx.app, await login(ctx.app, 'h18.fo', PW));
    const mg = client(ctx.app, await login(ctx.app, 'h18.mg', PW));
    const bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    const body = { kind: 'TYPHOON', title: 'Bão số 9 đổ bộ Phú Quốc', startDate: bd, endDate: addDays(bd, 3), distressRate: '300000', creditDays: 180, reason: 'Cảng và sân bay Phú Quốc đóng cửa theo lệnh tỉnh' };
    await fo.post(`/api/properties/${P}/force-majeure`).send(body).expect(403);
    await mg.post(`/api/properties/${P}/force-majeure`).send({ ...body, reason: 'bão' }).expect(400);
    const ev = (await mg.post(`/api/properties/${P}/force-majeure`).send(body).expect(201)).body;
    expect((await fo.get(`/api/properties/${P}/force-majeure/active`).expect(200)).body.map((e: { id: string }) => e.id)).toContain(ev.id);

    // 1. miễn phí huỷ muộn: không có sự kiện thì lễ tân không được miễn
    const r1 = await book(fo, bd, addDays(bd, 1));
    expect((await fo.get(`/api/reservations/${r1.id}/cancel-fee?kind=CANCEL`).expect(200)).body.amount).toBe('1000000');
    await fo.post(`/api/reservations/${r1.id}/cancel`).send({ reason: 'Khách huỷ', feeAmount: '0' }).expect(403);
    await fo.post(`/api/reservations/${r1.id}/cancel`).send({ reason: 'ngắn', feeAmount: '0', forceMajeureEventId: ev.id }).expect(400);
    await fo.post(`/api/reservations/${r1.id}/cancel`).send({ reason: 'Chuyến bay VN1823 bị huỷ do bão', feeAmount: '0', forceMajeureEventId: ev.id }).expect(201);
    const w = await ctx.prisma.forceMajeureActionLog.findFirstOrThrow({ where: { reservationId: r1.id } });
    expect(w).toMatchObject({ action: 'WAIVE_FEE', amount: 1_000_000n, actor: 'h18.fo' });

    // 2. giữ cọc làm tín dụng: không còn trong danh sách phải hoàn
    const r2 = await book(fo, bd, addDays(bd, 1));
    await fo.post(`/api/folios/${r2.folios[0].id}/payments`).send({ method: 'CASH', amount: '800000', isDeposit: true }).expect(201);
    await fo.post(`/api/reservations/${r2.id}/cancel`).send({ reason: 'Tàu cao tốc ngừng chạy do bão', feeAmount: '0', forceMajeureEventId: ev.id }).expect(201);
    await fo.post(`/api/properties/${P}/force-majeure/${ev.id}/defer-deposit`).send({ reservationId: r1.id, reason: 'Giữ cọc cho khách đặt lại sau bão' }).expect(409); // không có cọc
    const d = (await fo.post(`/api/properties/${P}/force-majeure/${ev.id}/defer-deposit`).send({ reservationId: r2.id, reason: 'Giữ cọc cho khách đặt lại sau bão' }).expect(200)).body;
    expect(d).toMatchObject({ held: '800000', creditUntil: addDays(bd, 180) });
    const dep = (await fo.get(`/api/properties/${P}/deposits`).expect(200)).body.find((x: { id: string }) => x.id === r2.id);
    expect(dep).toMatchObject({ refundDue: false, creditUntil: addDays(bd, 180) });

    // 3. gia hạn giá hỗ trợ cho khách đang ở: không vượt trần sự kiện; ghi giá từng đêm gia hạn
    const r3 = await book(fo, bd, addDays(bd, 1));
    const rr = await ctx.prisma.reservationRoom.findFirstOrThrow({ where: { reservationId: r3.id } });
    await ctx.prisma.room.update({ where: { id: rr.roomId }, data: { hkStatus: 'CLEAN' } });
    await fo.post(`/api/reservations/${r3.id}/check-in`).expect(201);
    const ext = { reservationId: r3.id, checkOut: addDays(bd, 3), reason: 'Khách kẹt lại vì sân bay đóng cửa' };
    await fo.post(`/api/properties/${P}/force-majeure/${ev.id}/extend`).send({ ...ext, rate: '400000' }).expect(400);
    const x = (await fo.post(`/api/properties/${P}/force-majeure/${ev.id}/extend`).send({ ...ext, rate: '250000' }).expect(200)).body;
    expect(x).toMatchObject({ nights: 2, rate: '250000', checkOut: addDays(bd, 3) });
    expect((await ctx.prisma.reservationNightRate.findMany({ where: { reservationRoomId: rr.id } })).map((n) => n.rate)).toEqual([250_000n, 250_000n]);
    expect(await ctx.prisma.forceMajeureActionLog.findFirstOrThrow({ where: { reservationId: r3.id } })).toMatchObject({ action: 'DISTRESS_RATE', amount: 1_500_000n });

    const rep = (await fo.get(`/api/properties/${P}/force-majeure/report?from=2020-01-01&to=2099-12-31`).expect(200)).body;
    expect(rep.map((a: { action: string }) => a.action).sort()).toEqual(['DEFER_DEPOSIT', 'DISTRESS_RATE', 'WAIVE_FEE', 'WAIVE_FEE']);
    // kết thúc sự kiện: không thao tác được nữa
    await mg.post(`/api/properties/${P}/force-majeure/${ev.id}/end`).expect(200);
    const r4 = await book(fo, bd, addDays(bd, 1));
    await fo.post(`/api/reservations/${r4.id}/cancel`).send({ reason: 'Chuyến bay bị huỷ do bão số 9', feeAmount: '0', forceMajeureEventId: ev.id }).expect(409);
  });

  it('P66: tạm đình chỉ / nghỉ việc khoá tài khoản ngay, gỡ lịch ca, không xếp ca; định biên và hợp đồng sắp hết hạn được cảnh báo', async () => {
    const pure = overBudget([{ department: 'FO', approved: 2, active: 3 }, { department: 'HK', approved: null, active: 9 }, { department: 'FB', approved: 5, active: 5 }]);
    expect(pure.map((r) => r.department)).toEqual(['FO']);
    expect(expiringSoon([{ endDate: '2030-01-10' }, { endDate: '2030-03-01' }, { endDate: null }], '2030-01-01', 30)).toHaveLength(1);

    const a = ctx.http();
    const user = (await a.post('/api/users').send({ username: 'h18.staff', fullName: 'h18.staff', password: PW, roles: [{ role: 'HOUSEKEEPING', propertyId: P }] }).expect(201)).body;
    const tok = await login(ctx.app, 'h18.staff', PW);
    await client(ctx.app, tok).get('/api/auth/me').expect(200);
    const grade = await ctx.prisma.scGrade.findFirstOrThrow();
    const emp = await ctx.prisma.employee.create({ data: { code: 'H18-HK01', fullName: 'Nhân viên H18', propertyId: P, department: 'H18D', position: 'Phòng', gradeId: grade.id, startDate: toDbDate('2020-01-01'), userId: user.id } });
    const shift = await ctx.prisma.shift.create({ data: { code: 'H18', propertyId: P, name: 'Ca H18', startTime: '07:00', endTime: '15:00' } });
    const day = addDays(new Date().toISOString().slice(0, 10), 2);
    await a.put(`/api/properties/${P}/roster`).send({ cells: [{ employeeId: emp.id, date: day, kind: 'SHIFT', shiftId: shift.id }] }).expect(200);
    await a.patch(`/api/employees/${emp.id}`).send({ status: 'SUSPENDED' }).expect(200);
    await client(ctx.app, tok).get('/api/auth/me').expect(401);
    expect(await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ isActive: false, lockReason: 'Tạm đình chỉ (H18-HK01)' });
    expect(await ctx.prisma.rosterEntry.count({ where: { employeeId: emp.id } })).toBe(0);
    await a.put(`/api/properties/${P}/roster`).send({ cells: [{ employeeId: emp.id, date: day, kind: 'SHIFT', shiftId: shift.id }] }).expect(400);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'hr.employee.offboard', entityId: emp.id } })).toBe(1);

    // định biên + hợp đồng sắp hết hạn + chưa BHXH
    await ctx.prisma.employee.create({ data: { code: 'H18-HK02', fullName: 'Nhân viên H18 B', propertyId: P, department: 'H18D', position: 'Phòng', gradeId: grade.id, startDate: toDbDate('2020-01-01') } });
    const fo = client(ctx.app, await login(ctx.app, 'h18.fo', PW));
    await fo.put(`/api/properties/${P}/headcount`).send({ department: 'H18D', approved: 1 }).expect(403);
    await a.put(`/api/properties/${P}/headcount`).send({ department: 'H18D', approved: 1 }).expect(200);
    const hc = (await a.get(`/api/properties/${P}/headcount`).expect(200)).body.find((r: { department: string }) => r.department === 'H18D');
    expect(hc).toMatchObject({ approved: 1, active: 2, over: 1 });
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    await ctx.prisma.employmentContract.create({ data: { employeeId: emp.id, contractNo: 'H18-HD01', type: (await ctx.prisma.employmentContract.findFirst())?.type ?? 'FIXED_TERM', startDate: toDbDate('2025-01-01'), endDate: toDbDate(addDays(today, 10)), baseSalary: 8_000_000n, insuranceSalary: 8_000_000n } }).catch(async () => {
      // tên giá trị enum ContractType khác nhau giữa các bản: lấy giá trị đầu tiên
      const t = (await ctx.prisma.$queryRaw<{ v: string }[]>`select unnest(enum_range(null::"ContractType"))::text as v limit 1`)[0].v;
      await ctx.prisma.employmentContract.create({ data: { employeeId: emp.id, contractNo: 'H18-HD01', type: t as never, startDate: toDbDate('2025-01-01'), endDate: toDbDate(addDays(today, 10)), baseSalary: 8_000_000n, insuranceSalary: 8_000_000n } });
    });
    await ctx.prisma.employee.update({ where: { id: emp.id }, data: { status: 'ACTIVE' } });
    const r = await ctx.app.get(HrAlertService).scan(new Date(), P);
    expect(r.created).toBeGreaterThanOrEqual(3);
    const kinds = (await a.get(`/api/properties/${P}/hr-alerts`).expect(200)).body.map((x: { kind: string }) => x.kind);
    expect(kinds).toEqual(expect.arrayContaining(['CONTRACT_EXPIRY', 'HEADCOUNT_OVER', 'SI_MISSING']));
    expect((await ctx.app.get(HrAlertService).scan(new Date(), P)).created).toBe(0); // không báo trùng
  });

  it('P67: quét ngoại lệ sau Night Audit: giá 0 không gắn nhãn, nợ sau trả phòng, chia nhỏ giảm trừ; giải trình không tự làm cho mình', async () => {
    expect(detectSplits([
      { actor: 'a', action: 'folio.rebate', amount: -600_000n, ref: 'l1', at: new Date() },
      { actor: 'a', action: 'folio.refund', amount: -500_000n, ref: 'p1', at: new Date() },
      { actor: 'b', action: 'folio.rebate', amount: -1_200_000n, ref: 'l2', at: new Date() },
      { actor: 'c', action: 'folio.rebate', amount: -300_000n, ref: 'l3', at: new Date() },
    ], 1_000_000n).map((s) => [s.actor, s.total])).toEqual([['a', 1_100_000n]]);
    expect(detectNearCapDiscounts([{ actor: 'x', bp: 2000, ref: 'c1' }, { actor: 'x', bp: 1800, ref: 'c2' }, { actor: 'x', bp: 1900, ref: 'c3' }, { actor: 'y', bp: 1000, ref: 'c4' }], 20).map((d) => d.actor)).toEqual(['x']);

    const L = 'LE_LODGE';
    const bdIso = '2035-03-10';
    const rm = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: L, isActive: true, roomType: { isSellable: true } } });
    const g = await ctx.prisma.guest.create({ data: { fullName: 'Khách H18 giá 0' } });
    const res = await ctx.prisma.reservation.create({ data: { code: 'H18-Z01', propertyId: L, guestId: g.id, checkIn: toDbDate(bdIso), checkOut: toDbDate(addDays(bdIso, 1)), status: 'CHECKED_IN', rooms: { create: [{ roomId: rm.id, ratePerNight: 0n }] } } });
    const rr = await ctx.prisma.reservationRoom.findFirstOrThrow({ where: { reservationId: res.id } });
    await ctx.prisma.roomNight.create({ data: { propertyId: L, roomId: rm.id, night: toDbDate(bdIso), kind: 'RESERVATION' as never, reservationRoomId: rr.id } }).catch(async () => {
      const k = (await ctx.prisma.$queryRaw<{ v: string }[]>`select unnest(enum_range(null::"RoomNightKind"))::text as v limit 1`)[0].v;
      await ctx.prisma.roomNight.create({ data: { propertyId: L, roomId: rm.id, night: toDbDate(bdIso), kind: k as never, reservationRoomId: rr.id } });
    });
    // khách đã trả phòng 3 ngày còn nợ folio
    const out = await ctx.prisma.reservation.create({ data: { code: 'H18-O01', propertyId: L, guestId: g.id, checkIn: toDbDate('2035-03-01'), checkOut: toDbDate('2035-03-03'), status: 'CHECKED_OUT', checkedOutAt: new Date(Date.now() - 3 * 864e5) } });
    const f = await ctx.prisma.folio.create({ data: { propertyId: L, reservationId: out.id } });
    await ctx.prisma.folioLine.create({ data: { folioId: f.id, propertyId: L, businessDate: toDbDate('2035-03-02'), department: 'MINIBAR', usaliDept: 'MINIBAR', revenueAccount: '5113', description: 'Minibar', gross: 150_000n, net: 131_250n, serviceCharge: 6_250n, vat: 12_500n, serviceChargeBp: 500, vatBp: 800 } });
    const na = await ctx.prisma.nightAudit.create({ data: { propertyId: L, businessDate: toDbDate(bdIso), status: 'COMPLETED', step: 5, startedAt: new Date(Date.now() - 60_000), completedAt: new Date() } });
    // hai lần giảm trừ dưới ngưỡng của cùng một người trong ngày
    await ctx.prisma.auditLog.createMany({ data: [
      { actor: 'h18.fo', propertyId: L, action: 'folio.rebate', entity: 'folio_line', entityId: 'x1', after: { gross: '-700000' }, at: new Date(Date.now() - 30_000) },
      { actor: 'h18.fo', propertyId: L, action: 'folio.rebate', entity: 'folio_line', entityId: 'x2', after: { gross: '-650000' }, at: new Date(Date.now() - 20_000) },
    ] });
    const scan = await ctx.app.get(ExceptionScannerService).scan(na.id);
    expect(scan.byRule).toMatchObject({ ZERO_RATE_OCCUPIED: 1, SPLIT_ACTION: 1 });
    expect(scan.byRule.OPEN_BALANCE_AFTER_CHECKOUT).toBe(1);
    expect((await ctx.prisma.nightAudit.findUniqueOrThrow({ where: { id: na.id } })).exceptionCount).toBe(scan.created);
    expect((await ctx.app.get(ExceptionScannerService).scan(na.id)).created).toBe(0);

    const list = (await ctx.http().get(`/api/properties/${L}/audit-exceptions?status=OPEN`).expect(200)).body;
    const split = list.find((e: { rule: string }) => e.rule === 'SPLIT_ACTION');
    await ctx.http().post(`/api/properties/${L}/audit-exceptions/${split.id}/clear`).send({ note: 'ngắn' }).expect(400);
    await ctx.http().post(`/api/properties/${L}/audit-exceptions/${split.id}/clear`).send({ note: 'Đã đối chiếu: hai khách khác nhau, có chứng từ' }).expect(200);
    await ctx.http().post(`/api/properties/${L}/audit-exceptions/${split.id}/clear`).send({ note: 'Đã đối chiếu: hai khách khác nhau, có chứng từ' }).expect(200); // làm lại không lỗi
    const fo = client(ctx.app, await login(ctx.app, 'h18.fo', PW));
    await fo.get(`/api/properties/${L}/audit-exceptions`).expect(403);
  });

  it('P68: webhook gửi đi có chữ ký, thử lại theo lũy thừa, vào hàng chết rồi gửi lại; khoá API xoay không gián đoạn', async () => {
    expect(backoffMs(1, 30_000, 3600_000, () => 0)).toBe(30_000);
    expect(backoffMs(4, 30_000, 3600_000, () => 0)).toBe(240_000);
    expect(backoffMs(20, 30_000, 3600_000, () => 0)).toBe(3600_000);

    process.env.WEBHOOK_SIGNING_SECRET = 'h18-secret';
    process.env.WEBHOOK_MAX_ATTEMPTS = '2';
    const got: { sig: string; ts: string; body: string }[] = [];
    let fail = true;
    const srv: Server = createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        got.push({ sig: String(req.headers['x-lc-signature']), ts: String(req.headers['x-lc-timestamp']), body: b });
        res.statusCode = fail ? 503 : 204;
        res.end();
      });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/hook?token=bimat`;
    const hooks = ctx.app.get(OutboundWebhookService);
    try {
      const id = (await hooks.enqueue('h18.test', url, { title: 'thử' }, { immediate: false }))!;
      await hooks.attempt(id);
      expect(await ctx.prisma.webhookDelivery.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'PENDING', attempts: 1, lastHttpStatus: 503 });
      await ctx.prisma.webhookDelivery.update({ where: { id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
      await hooks.attempt(id);
      expect(await ctx.prisma.webhookDelivery.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'DEAD', attempts: 2 });
      expect(got[0].sig).toBe(signWebhook('h18-secret', got[0].ts, got[0].body));
      const lst = (await ctx.http().get('/api/integrations/webhooks?status=DEAD').expect(200)).body;
      expect(lst.rows.find((r: { id: string }) => r.id === id).url).not.toContain('bimat');
      const fo = client(ctx.app, await login(ctx.app, 'h18.fo', PW));
      await fo.get('/api/integrations/webhooks').expect(403);
      fail = false;
      await ctx.http().post(`/api/integrations/webhooks/${id}/replay`).expect(200);
      for (let i = 0; i < 40 && (await ctx.prisma.webhookDelivery.findUniqueOrThrow({ where: { id } })).status !== 'DELIVERED'; i++) await new Promise((r) => setTimeout(r, 100));
      expect(await ctx.prisma.webhookDelivery.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'DELIVERED', replayCount: 1, replayedBy: 'admin' });
    } finally {
      srv.close();
    }

    // khoá API
    const k = newApiKey('abcdef0123');
    expect(matchKey({ primaryHash: k.hash, secondaryHash: null, secondaryExpiresAt: null, revokedAt: null }, k.secret)).toBe('primary');
    expect(matchKey({ primaryHash: 'aa', secondaryHash: k.hash, secondaryExpiresAt: new Date(Date.now() - 1), revokedAt: null }, k.secret)).toBeNull();
    const a = ctx.http();
    await a.post('/api/users').send({ username: 'h18.svc', fullName: 'Dịch vụ hoá đơn', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: P }] }).expect(201);
    await a.post('/api/integrations/api-keys').send({ name: 'Admin key', username: 'admin' }).expect(400);
    const c = (await a.post('/api/integrations/api-keys').send({ name: 'Hoá đơn điện tử', username: 'h18.svc' }).expect(201)).body;
    const call = (key: string) => ctx.anon().get('/api/properties').set('X-API-Key', key);
    await call(c.key).expect(200);
    await call(c.key.slice(0, -2) + 'xx').expect(401);
    const rot = (await a.post(`/api/integrations/api-keys/${c.id}/rotate`).send({ graceHours: 2 }).expect(200)).body;
    await call(c.key).expect(200); // khoá cũ còn trong ân hạn
    await call(rot.key).expect(200);
    await a.post(`/api/integrations/api-keys/${c.id}/expire-old`).expect(200);
    await call(c.key).expect(401);
    await a.post(`/api/integrations/api-keys/${c.id}/revoke`).send({ reason: 'Đối tác ngừng hợp đồng tích hợp' }).expect(200);
    await call(rot.key).expect(401);
    const listed = JSON.stringify((await a.get('/api/integrations/api-keys').expect(200)).body);
    expect(listed).not.toContain(rot.key);
    expect(listed).not.toMatch(/Hash/);
  });
});
