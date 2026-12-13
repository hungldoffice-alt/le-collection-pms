import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PNG } from 'pngjs';
import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { client, login, makeApp, window } from './helpers';
import { RealtimeGateway } from '../src/realtime/realtime.gateway';

// Phase 155: bộ này kiểm luồng hợp đồng giá / hạn mức cũ; kiểm soát hợp đồng điện tử được kiểm ở hardening-40
process.env.ECONTRACT_GUARD = 'off';

const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'lcpms-media-test-'));
process.env.MEDIA_DIR = MEDIA;
process.env.SMTP_URL = 'json'; // gửi thư giả lập, không ra ngoài
const P = 'LE_LODGE';

function png() {
  const p = new PNG({ width: 4, height: 4 });
  for (let i = 0; i < 16; i++) p.data.set([i * 9, 40, 120, 255], i * 4);
  return PNG.sync.write(p);
}

/** Gia cố đợt 24 (Phase 89–92): tuổi nợ + nhắc nợ + khoá tín dụng, kiểm phòng khi trả phòng, xuất chứng từ ghi sổ MISA/FAST, KPI tháng */
describe('Gia cố đợt 24', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';
  let bd: string;

  beforeAll(async () => {
    ctx = await makeApp();
    const mk = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await mk('h24.mg', 'MANAGER', P);
    await mk('h24.ac', 'ACCOUNTANT', null);
    await mk('h24.fo', 'FRONT_OFFICE', P);
    await mk('h24.hk', 'HOUSEKEEPING', P);
    await mk('h24.hr', 'HR', P);
    bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
  });
  afterAll(async () => {
    await ctx.app.close();
    fs.rmSync(MEDIA, { recursive: true, force: true });
  });

  const freeRooms = async (checkIn: string, checkOut: string, n = 1) => {
    const g = (await ctx.http().get(`/api/properties/${P}/grid?from=${checkIn}&to=${checkOut}`).expect(200)).body;
    const ids = (g.rooms as { id: string; nights: { state: string }[] }[]).filter((r) => r.nights.every((x) => x.state === 'FREE')).map((r) => r.id);
    return ctx.prisma.room.findMany({ where: { id: { in: ids }, roomType: { isSellable: true } }, take: n, orderBy: { number: 'asc' } });
  };

  it('P89: tuổi nợ theo pháp nhân / cơ sở; nhắc nợ T-3, T+15 mỗi mốc một lần; quá 30 ngày khoá tín dụng, chặn chuyển công nợ và đặt phòng trả sau; quản trị cho vượt', async () => {
    const a = ctx.http();
    const ac = client(ctx.app, await login(ctx.app, 'h24.ac', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h24.fo', PW));
    const co = (await a.post('/api/ar/companies').send({ code: 'CTY-H24', name: 'Công ty Lữ hành H24', paymentTermDays: 30, billingEmail: 'congno@example.com' }).expect(201)).body;
    const book = async (name: string) => {
      const w = window(1);
      const [r] = await freeRooms(w.checkIn, w.checkOut);
      return (await a.post('/api/reservations').send({ propertyId: P, guest: { fullName: name }, ...w, rooms: [{ roomId: r.id, ratePerNight: '1000000' }] }).expect(201)).body as { id: string; folios: { id: string }[] };
    };
    const cl = (folioId: string, amount: string) => a.post(`/api/folios/${folioId}/payments`).send({ method: 'CITY_LEDGER', amount, agentId: co.id });
    const r1 = await book('Khách công ty 1');
    const r2 = await book('Khách công ty 2');
    const p1 = (await cl(r1.folios[0].id, '2000000').expect(201)).body;
    const p2 = (await cl(r2.folios[0].id, '1000000').expect(201)).body;
    const i1 = await ctx.prisma.arInvoice.findUniqueOrThrow({ where: { paymentId: p1.id } });
    const i2 = await ctx.prisma.arInvoice.findUniqueOrThrow({ where: { paymentId: p2.id } });
    // hoá đơn 1 đã quá hạn 35 ngày, hoá đơn 2 còn 2 ngày đến hạn
    await ctx.prisma.arInvoice.update({ where: { id: i1.id }, data: { issueDate: toDbDate(addDays(bd, -65)), dueDate: toDbDate(addDays(bd, -35)) } });
    await ctx.prisma.arInvoice.update({ where: { id: i2.id }, data: { dueDate: toDbDate(addDays(bd, 2)) } });

    const aging = (await ac.get(`/api/ar/aging?asOf=${bd}`).expect(200)).body;
    const row = aging.rows.find((x: { agentCode: string }) => x.agentCode === 'CTY-H24');
    expect(row).toMatchObject({ propertyId: P, d31_60: '2000000', current: '1000000', total: '3000000' });
    expect(aging.byEntity[0].entity).toBeTruthy();
    expect(aging.byProperty.find((x: { propertyId: string }) => x.propertyId === P).d31_60).toBe('2000000');

    await fo.post('/api/ar/dunning/run').send({ asOf: bd }).expect(403);
    const run1 = (await ac.post('/api/ar/dunning/run').send({ asOf: bd }).expect(201)).body;
    expect(run1).toMatchObject({ sent: 2, failed: 0, held: 1 });
    const notices = await ctx.prisma.arDunningNotice.findMany({ where: { agentId: co.id }, orderBy: { stage: 'asc' } });
    expect(notices.map((n) => [n.invoiceId, n.stage, n.status])).toEqual(expect.arrayContaining([[i1.id, 'T_PLUS_15', 'SENT'], [i2.id, 'T_MINUS_3', 'SENT']]));
    expect(notices[0].sentTo).toBe('congno@example.com');
    expect((await ac.post('/api/ar/dunning/run').send({ asOf: bd }).expect(201)).body.sent).toBe(0); // không nhắc trùng mốc
    expect((await ctx.prisma.salesAgent.findUniqueOrThrow({ where: { id: co.id } })).creditHoldAt).not.toBeNull();
    const holds = (await ac.get(`/api/ar/credit-holds?asOf=${bd}`).expect(200)).body;
    expect(holds.agents.find((x: { id: string }) => x.id === co.id)).toMatchObject({ onHold: true, maxLate: 35 });

    // khoá tín dụng: không chuyển thêm công nợ, không nhận đặt phòng trả sau theo hợp đồng
    const r3 = await book('Khách công ty 3');
    const blocked = await cl(r3.folios[0].id, '500000').expect(409);
    expect(blocked.body.code).toBe('CREDIT_HOLD');
    expect(blocked.body.message).toMatch(/khoá tín dụng.*quá hạn 35 ngày/);
    const w = window(1);
    const [room] = await freeRooms(w.checkIn, w.checkOut);
    const contract = (await a.post(`/api/properties/${P}/contracts`).send({ agentId: co.id, rateType: 'NET', validFrom: addDays(w.checkIn, -5), validTo: addDays(w.checkIn, 30), cutoffDays: 0, rates: [{ roomTypeId: room.roomTypeId, rate: '900000' }] }).expect(201)).body;
    const cBook = () => a.post(`/api/contracts/${contract.id}/reservations`).send({ guest: { fullName: 'Khách hợp đồng' }, ...w, roomIds: [room.id] });
    expect((await cBook().expect(409)).body.code).toBe('CREDIT_HOLD');

    // chỉ quản trị hệ thống cho vượt, có lý do, tối đa 30 ngày
    await ac.post(`/api/ar/accounts/${co.id}/credit-override`).send({ until: addDays(bd, 3), reason: 'Đối tác cam kết thanh toán tuần này' }).expect(403);
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    await a.post(`/api/ar/accounts/${co.id}/credit-override`).send({ until: addDays(today, 45), reason: 'Đối tác cam kết thanh toán tuần này' }).expect(400);
    await a.post(`/api/ar/accounts/${co.id}/credit-override`).send({ until: addDays(today, 3), reason: 'Đối tác cam kết thanh toán tuần này' }).expect(201);
    await cl(r3.folios[0].id, '500000').expect(201);
    await cBook().expect(201);
    await a.delete(`/api/ar/accounts/${co.id}/credit-override`).expect(200);

    // thu đủ hoá đơn quá hạn: hết khoá ngay, lượt quét gỡ cờ
    const rc = (await ac.post('/api/ar/receipts').send({ agentId: co.id, date: bd, method: 'BANK', amount: '2000000', allocations: [{ invoiceId: i1.id, amount: '2000000' }] }).expect((r) => { if (r.status !== 201) throw new Error(JSON.stringify(r.body)); })).body;
    expect(rc.id).toBeTruthy();
    const r4 = await book('Khách công ty 4');
    await cl(r4.folios[0].id, '100000').expect(201);
    expect((await ac.post('/api/ar/dunning/run').send({ asOf: bd }).expect(201)).body.released).toBe(1);
    expect((await ctx.prisma.salesAgent.findUniqueOrThrow({ where: { id: co.id } })).creditHoldAt).toBeNull();
    await expect(ctx.prisma.arDunningNotice.create({ data: { invoiceId: i1.id, agentId: co.id, stage: 'T_PLUS_15', status: 'SENT' } })).rejects.toThrow(/Unique|unique/);
  });

  it('P90: lễ tân gọi kiểm phòng -> sự kiện CHECKOUT_INSPECTION_REQUEST; buồng phòng một chạm "không dùng gì" hoặc ghi bồi thường kèm ảnh vào folio', async () => {
    const fo = client(ctx.app, await login(ctx.app, 'h24.fo', PW));
    const hk = client(ctx.app, await login(ctx.app, 'h24.hk', PW));
    const next = addDays(bd, 1);
    const [ra, rb] = await freeRooms(bd, next, 2);
    await ctx.prisma.room.updateMany({ where: { id: { in: [ra.id, rb.id] } }, data: { hkStatus: 'CLEAN' } });
    const mk = async (roomId: string, name: string) => {
      const r = (await fo.post('/api/reservations').send({ propertyId: P, guest: { fullName: name }, checkIn: bd, checkOut: next, rooms: [{ roomId, ratePerNight: '0' }] }).expect(201)).body;
      await fo.post(`/api/reservations/${r.id}/check-in`).expect(201);
      return r as { id: string; folios: { id: string }[] };
    };
    const resA = await mk(ra.id, 'Khách trả phòng A');
    const resB = await mk(rb.id, 'Khách trả phòng B');
    const hkUser = await ctx.prisma.user.findUniqueOrThrow({ where: { username: 'h24.hk' } });
    await ctx.prisma.hkAssignment.create({ data: { propertyId: P, businessDate: toDbDate(bd), roomId: ra.id, userId: hkUser.id } });

    const emit = jest.spyOn(ctx.app.get(RealtimeGateway), 'emit');
    await hk.post(`/api/reservations/${resA.id}/checkout-inspection`).expect(403);
    expect((await fo.post(`/api/reservations/${resA.id}/checkout-inspection`).expect(201)).body).toMatchObject({ requested: 1, rooms: [ra.number] });
    const call = emit.mock.calls.find((c) => c[1] === 'CHECKOUT_INSPECTION_REQUEST');
    expect(call?.[0]).toEqual(expect.arrayContaining([`property:${P}`, `user:${hkUser.id}`]));
    expect(call?.[2]).toMatchObject({ reservationId: resA.id, rooms: [{ roomId: ra.id, number: ra.number }] });
    await fo.post(`/api/reservations/${resB.id}/checkout-inspection`).expect(201);
    const pending = (await hk.get(`/api/properties/${P}/checkout-inspections`).expect(200)).body;
    expect(pending.map((x: { number: string }) => x.number).sort()).toEqual([ra.number, rb.number].sort());

    // ảnh hư hỏng: riêng tư; không được vừa "không dùng gì" vừa kê bồi thường
    const ph = (await hk.post(`/api/reservations/${resA.id}/departure-check/photo`).attach('file', png(), 'vo.png').expect(201)).body;
    await ctx.http().get(`/api/public/media/${ph.photoId}`).expect(404);
    await hk.post(`/api/reservations/${resA.id}/departure-check`).send({ roomId: ra.id, noConsumption: true, damages: [{ description: 'Vỡ cốc thuỷ tinh', gross: '150000' }] }).expect(400);
    const done = (await hk.post(`/api/reservations/${resA.id}/departure-check`).send({ roomId: ra.id, damages: [{ description: 'Vỡ cốc thuỷ tinh', gross: '150000' }], minibar: [{ description: 'Bia', gross: '60000' }], photoId: ph.photoId }).expect(201)).body;
    expect(done).toMatchObject({ result: 'CHARGED', damageTotal: '150000', minibarTotal: '60000' });
    const f = (await fo.get(`/api/folios/${resA.folios[0].id}`).expect(200)).body;
    expect(f.lines.find((l: { department: string }) => l.department === 'DAMAGE')).toMatchObject({ gross: '150000' });
    expect((await hk.post(`/api/reservations/${resB.id}/departure-check`).send({ roomId: rb.id, noConsumption: true }).expect(201)).body.result).toBe('NO_CONSUMPTION');
    expect((await hk.get(`/api/properties/${P}/checkout-inspections`).expect(200)).body).toHaveLength(0);
    expect((await fo.post(`/api/reservations/${resB.id}/checkout-inspection`).expect(201)).body).toMatchObject({ requested: 0, alreadyChecked: true });
    const day = (await fo.get(`/api/properties/${P}/movements?date=${next}`)).body;
    expect(day.departures.find((d: { id: string }) => d.id === resA.id).departureCheck[0]).toMatchObject({ result: 'CHARGED', photoId: ph.photoId });
    await expect(ctx.prisma.reservationRoom.updateMany({ where: { reservationId: resB.id }, data: { departureResult: 'MAYBE' } })).rejects.toThrow(/departure_result_chk|check constraint/);
    // khảo sát của khách B cho người làm thủ tục nhận phòng (KPI lễ tân)
    await ctx.prisma.staySurvey.create({ data: { propertyId: P, reservationId: resB.id, token: 'h24-survey-b', expiresAt: new Date(Date.now() + 864e5), rating: 5, submittedAt: new Date() } });
    emit.mockRestore();
  });

  it('P91: ánh xạ tài khoản theo phần mềm + bộ phận; chứng từ ghi sổ cân, xuất CSV MISA / FAST, gộp tháng', async () => {
    const a = ctx.http();
    const ac = client(ctx.app, await login(ctx.app, 'h24.ac', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h24.fo', PW));
    await a.post('/api/accounting/entries').send({ voucherType: 'TH', postingDate: bd, propertyId: P, description: 'Doanh thu phòng thử', lines: [
      { accountCode: '131', debit: '1155000', partnerType: 'GUEST', partnerId: 'K1' },
      { accountCode: '5113', credit: '1000000', usaliDept: 'ROOMS' },
      { accountCode: '3388', credit: '50000' },
      { accountCode: '33311', credit: '105000' },
    ] }).expect(201);
    await a.post('/api/accounting/entries').send({ voucherType: 'TH', postingDate: bd, propertyId: P, description: 'Doanh thu spa thử', lines: [{ accountCode: '131', debit: '500000' }, { accountCode: '5113', credit: '500000', usaliDept: 'SPA' }] }).expect(201);

    await fo.put('/api/accounting/coa-mappings').send({ target: 'MISA', accountCode: '5113', usaliDept: 'ROOMS', exportCode: '51131' }).expect(403);
    await ac.put('/api/accounting/coa-mappings').send({ target: 'MISA', accountCode: '9999', exportCode: '99991' }).expect(400);
    await ac.put('/api/accounting/coa-mappings').send({ target: 'MISA', accountCode: '5113', usaliDept: 'ROOMS', exportCode: '51131' }).expect(200);
    await ac.put('/api/accounting/coa-mappings').send({ target: 'ALL', accountCode: '5113', usaliDept: 'SPA', exportCode: '51132', note: 'Doanh thu spa' }).expect(200);
    expect((await ac.get('/api/accounting/coa-mappings').expect(200)).body.rows).toHaveLength(2);

    const v = (await ac.get(`/api/accounting/journal-vouchers?from=${bd}&to=${bd}&propertyId=${P}`).expect(200)).body;
    expect(v.balanced).toBe(true);
    expect(v.totalDebit).toBe(v.totalCredit);
    expect(v.rows.find((r: { creditAccount: string; usaliDept: string }) => r.creditAccount === '5113' && r.usaliDept === 'ROOMS')).toMatchObject({ debitExport: '131', creditExport: '51131', amount: '1000000' });
    expect(v.rows.find((r: { usaliDept: string }) => r.usaliDept === 'SPA')).toMatchObject({ creditExport: '51132' });
    const fast = (await ac.get(`/api/accounting/journal-vouchers?from=${bd}&to=${bd}&propertyId=${P}&target=FAST`).expect(200)).body;
    expect(fast.rows.find((r: { usaliDept: string }) => r.usaliDept === 'ROOMS').creditExport).toBe('5113'); // ánh xạ riêng MISA không áp cho FAST
    const csv = await ac.get(`/api/accounting/journal-vouchers?from=${bd}&to=${bd}&propertyId=${P}&format=csv`).expect(200);
    expect(csv.text.split('\r\n')[0]).toContain('TK Nợ (*)');
    expect(csv.text).toContain('51131');
    const month = (await ac.get(`/api/accounting/journal-vouchers?from=${bd.slice(0, 8)}01&to=${bd}&propertyId=${P}&group=month`).expect(200)).body;
    expect(month.rows.every((r: { voucherNo: string }) => /^CTGS-\d{6}$/.test(r.voucherNo))).toBe(true);
    expect(month.rows.reduce((s: bigint, r: { amount: string }) => s + BigInt(r.amount), 0n)).toBe(BigInt(month.totalDebit));
    await ac.get(`/api/accounting/journal-vouchers?from=${bd}&to=${addDays(bd, 400)}`).expect(400);
  });

  it('P92: KPI tháng từ số liệu thật: buồng phòng (dọn, SLA, kiểm đạt), lễ tân (ca khớp tiền, điểm khách); chốt không sửa được', async () => {
    const hk = client(ctx.app, await login(ctx.app, 'h24.hk', PW));
    const mg = client(ctx.app, await login(ctx.app, 'h24.mg', PW));
    const hr = client(ctx.app, await login(ctx.app, 'h24.hr', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h24.fo', PW));
    const rooms = await ctx.prisma.room.findMany({ where: { propertyId: P, isActive: true, roomType: { isSellable: true } }, orderBy: { number: 'desc' }, take: 2 });
    await ctx.prisma.room.updateMany({ where: { id: { in: rooms.map((r) => r.id) } }, data: { hkStatus: 'DIRTY' } });
    await ctx.prisma.room.update({ where: { id: rooms[0].id }, data: { turnoverAt: new Date(Date.now() - 20 * 60_000) } });
    for (const r of rooms) {
      await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEANING' }).expect(201);
      await hk.post(`/api/rooms/${r.id}/hk-status`).send({ status: 'CLEAN' }).expect(201);
    }
    await mg.post(`/api/rooms/${rooms[0].id}/hk-status`).send({ status: 'INSPECTED' }).expect(201);
    await mg.post(`/api/rooms/${rooms[1].id}/hk-status`).send({ status: 'DIRTY' }).expect(201); // kiểm không đạt, trả về dọn lại
    // ca thu ngân lễ tân: 1 ca khớp, 1 ca lệch
    const day = toDbDate(bd);
    await ctx.prisma.cashierShift.createMany({ data: [
      { propertyId: P, username: 'h24.fo', businessDate: day, closedAt: new Date(), countedCash: 1_000_000n, expectedCash: 1_000_000n },
      { propertyId: P, username: 'h24.fo', businessDate: day, closedAt: new Date(), countedCash: 990_000n, expectedCash: 1_000_000n },
    ] });

    const month = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
    await fo.get(`/api/properties/${P}/kpi?month=${month}`).expect(403);
    const k = (await hr.get(`/api/properties/${P}/kpi?month=${month}`).expect(200)).body;
    const hkRow = k.rows.find((r: { username: string; department: string }) => r.username === 'h24.hk' && r.department === 'HK');
    const m = Object.fromEntries(hkRow.metrics.map((x: { key: string; value: number }) => [x.key, x.value]));
    expect(m).toMatchObject({ cleaned: 2, sla: 100, inspectionPass: 50 });
    const foRow = k.rows.find((r: { username: string; department: string }) => r.username === 'h24.fo' && r.department === 'FO');
    const fm = Object.fromEntries(foRow.metrics.map((x: { key: string; value: number }) => [x.key, x.value]));
    expect(fm).toMatchObject({ zeroVariance: 50, review: 5 });
    expect(foRow.score).toBeGreaterThan(0);
    expect(foRow.score).toBeLessThanOrEqual(100);

    await hr.post(`/api/properties/${P}/kpi/freeze`).send({ month }).expect(400); // tháng chưa kết thúc
    const csv = await hr.get(`/api/properties/${P}/kpi/export?month=${month}&format=csv`).expect(200);
    expect(csv.text).toContain('h24.hk');

    // bản đã chốt: không sửa số, không xoá, mỗi người một bản còn hiệu lực; huỷ chốt cần lý do
    const sc = await ctx.prisma.kpiScorecard.create({ data: { propertyId: P, month: '2020-01', username: 'h24.hk', department: 'HK', metrics: [], score: 80, frozenBy: 'h24.hr' } });
    await expect(ctx.prisma.kpiScorecard.update({ where: { id: sc.id }, data: { score: 100 } })).rejects.toThrow(/KPI_SCORECARD_IMMUTABLE/);
    await expect(ctx.prisma.kpiScorecard.delete({ where: { id: sc.id } })).rejects.toThrow(/KPI_SCORECARD_IMMUTABLE/);
    await expect(ctx.prisma.kpiScorecard.create({ data: { propertyId: P, month: '2020-01', username: 'h24.hk', department: 'HK', metrics: [], score: 90, frozenBy: 'x' } })).rejects.toThrow(/Unique|unique/);
    await hr.post(`/api/kpi-scorecards/${sc.id}/void`).send({ reason: 'Tính lại sau khi sửa nhật ký' }).expect(403);
    await mg.post(`/api/kpi-scorecards/${sc.id}/void`).send({ reason: 'ngắn' }).expect(400);
    await mg.post(`/api/kpi-scorecards/${sc.id}/void`).send({ reason: 'Tính lại sau khi sửa nhật ký' }).expect(201);
    await mg.post(`/api/kpi-scorecards/${sc.id}/void`).send({ reason: 'Tính lại sau khi sửa nhật ký' }).expect(409);
    expect((await hr.post(`/api/properties/${P}/kpi/freeze`).send({ month: '2020-01' }).expect(201)).body).toMatchObject({ created: 0 });
  });
});
