import { addDays } from '@lc/shared';
import { mdrEstimate } from '../src/folio/folio.service';
import { computeFct } from '../src/fct/fct';
import { applyYield, pickRule } from '../src/rates/yield';
import { client, login, makeApp, room, window } from './helpers';

/** Gia cố đợt 16 (Phase 57–59): giá theo công suất, phí cà thẻ + hồ sơ khiếu nại thẻ, thuế nhà thầu nước ngoài */
describe('Gia cố đợt 16', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';
  const ruleIds: string[] = [];

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'h16.fo', fullName: 'h16.fo', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: 'LE_GARDEN' }] }).expect(201);
  });
  afterAll(async () => {
    delete process.env.CARD_MDR_BP_VISA;
    // tắt quy tắc để không ảnh hưởng bộ test khác dùng chung CSDL
    await ctx.prisma.yieldRule.updateMany({ where: { id: { in: ruleIds } }, data: { isActive: false } });
    await ctx.app.close();
  });

  it('P57: chọn quy tắc, làm tròn, chặn giá sàn; báo giá theo mã giá tăng theo quy tắc, ngày khoá giá giữ nguyên', async () => {
    const rules = [
      { id: 'p', roomTypeId: null, minOccPct: 70, maxOccPct: 101, adjustBp: 1000, withinDays: null },
      { id: 't', roomTypeId: 'x', minOccPct: 50, maxOccPct: 101, adjustBp: 500, withinDays: null },
      { id: 'low', roomTypeId: null, minOccPct: 0, maxOccPct: 30, adjustBp: -2000, withinDays: 3 },
    ];
    expect(pickRule(rules, { property: 80, type: 60 }, 10)?.id).toBe('t'); // theo hạng ưu tiên
    expect(pickRule(rules, { property: 80, type: 10 }, 10)?.id).toBe('p');
    expect(pickRule(rules, { property: 10, type: 10 }, 10)).toBeNull(); // giảm chỉ trong 3 ngày tới
    expect(pickRule(rules, { property: 10, type: 10 }, 2)?.id).toBe('low');
    expect(applyYield(1_234_567n, 1000, null)).toEqual({ rate: 1_358_000n, applied: true });
    expect(applyYield(1_000_000n, -2000, null)).toEqual({ rate: 1_000_000n, applied: false }); // chưa có giá sàn thì không giảm
    expect(applyYield(1_000_000n, -2000, 900_000n)).toEqual({ rate: 900_000n, applied: true });

    const P = 'LE_GARDEN';
    const a = ctx.http();
    const fo = client(ctx.app, await login(ctx.app, 'h16.fo', PW));
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    const rt = await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: P, isSellable: true }, orderBy: { code: 'asc' } });
    const plan = (await a.post(`/api/properties/${P}/rate-plans`).send({ code: 'H16-YIELD', name: 'Thử giá động' }).expect(201)).body;
    const checkIn = addDays(bd as never, 300);
    await a.post(`/api/rate-plans/${plan.id}/prices`).send({ roomTypeId: rt.id, fromDate: checkIn, toDate: addDays(checkIn, 5), price: '2000000' }).expect(201);
    const quote = async () => ((await a.get(`/api/properties/${P}/rate-quote?ratePlanId=${plan.id}&roomTypeId=${rt.id}&checkIn=${checkIn}&checkOut=${addDays(checkIn, 2)}`).expect(200)).body.nights as { rate: string }[]).map((n) => n.rate);
    expect(await quote()).toEqual(['2000000', '2000000']);

    await fo.post(`/api/properties/${P}/yield-rules`).send({ name: 'Lễ tân thử', minOccPct: 0, adjustBp: 1000 }).expect(403); // cần RM.YIELD
    if (!rt.minRate) await a.post(`/api/properties/${P}/yield-rules`).send({ name: 'Giảm', roomTypeId: rt.id, minOccPct: 0, adjustBp: -1000 }).expect(400);
    await a.post(`/api/properties/${P}/yield-rules`).send({ name: 'Sai ngưỡng', minOccPct: 50, maxOccPct: 40, adjustBp: 1000 }).expect(400);
    const r = (await a.post(`/api/properties/${P}/yield-rules`).send({ name: 'Thử tăng 10%', roomTypeId: rt.id, minOccPct: 0, adjustBp: 1000 }).expect(201)).body;
    ruleIds.push(r.id);
    expect(await quote()).toEqual(['2200000', '2200000']);

    // lễ tân khoá giá đêm đầu (giá đã hứa cho đoàn)
    const lock = (await fo.post(`/api/properties/${P}/rate-locks`).send({ roomTypeId: rt.id, fromDate: checkIn, toDate: checkIn, reason: 'Giá hợp đồng đoàn' }).expect(201)).body;
    expect(await quote()).toEqual(['2000000', '2200000']);
    const list = (await fo.get(`/api/properties/${P}/yield-rules`).expect(200)).body;
    expect(list.locks.find((l: { id: string }) => l.id === lock.id)).toMatchObject({ fromDate: checkIn, toDate: checkIn });
    await fo.delete(`/api/rate-locks/${lock.id}`).expect(403); // gỡ khoá chỉ quản lý (RM.YIELD)
    await a.delete(`/api/rate-locks/${lock.id}`).expect(200);
    await a.patch(`/api/yield-rules/${r.id}`).send({ isActive: false }).expect(200);
    expect(await quote()).toEqual(['2000000', '2000000']);
    expect(await ctx.prisma.auditLog.count({ where: { entityId: r.id, action: { startsWith: 'rates.yield_rule' } } })).toBe(2);
  });

  it('P58: thu thẻ có phí ước tính; đối soát ghi Nợ 1121 + Nợ 6427 / Có 13881, một lần; hồ sơ khiếu nại che thông tin', async () => {
    expect(mdrEstimate(1_000_000n, 'VISA', { CARD_MDR_BP_VISA: '220' })).toBe(22_000n);
    expect(mdrEstimate(1_000_000n, 'JCB', { CARD_MDR_BP: '300' })).toBe(30_000n);
    expect(mdrEstimate(1_000_000n, null, {})).toBeNull();
    process.env.CARD_MDR_BP_VISA = '200';

    const P = 'LE_GARDEN';
    const a = ctx.http();
    const fo = client(ctx.app, await login(ctx.app, 'h16.fo', PW));
    const w = window(1);
    const rm = (await ctx.prisma.room.findMany({ where: { propertyId: P, roomType: { isSellable: true } }, orderBy: { number: 'desc' }, take: 1 }))[0] ?? (await room(ctx.prisma, P, '101'));
    const res = (await fo.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách khiếu nại thẻ', email: 'khachthe@example.com', phone: '0901234567' }, ...w, rooms: [{ roomId: rm.id }] }).expect(201)).body;
    await ctx.prisma.guest.update({ where: { id: res.guestId ?? (await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: res.id } })).guestId }, data: { idType: 'PASSPORT', idNumber: 'C12345678' } });
    const folio = await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: res.id } });
    await fo.post(`/api/folios/${folio.id}/payments`).send({ method: 'CASH', amount: '1000', cardScheme: 'VISA' }).expect(400);
    await fo.post(`/api/folios/${folio.id}/payments`).send({ method: 'CARD', amount: '1000000', cardScheme: 'VISA', reference: 'AUTH998877' }).expect(201);
    const pay = await ctx.prisma.payment.findFirstOrThrow({ where: { folioId: folio.id, method: 'CARD' } });
    expect(pay.mdrFeeEstimate).toBe(20_000n);
    const bd = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10);
    const list = (await a.get(`/api/properties/${P}/card-payments?from=${bd}&to=${bd}`).expect(200)).body;
    const row = list.find((x: { id: string }) => x.id === pay.id);
    expect(row).toMatchObject({ gross: '1000000', mdrFeeEstimate: '20000', cardScheme: 'VISA', settlement: null });
    expect(row.reference).not.toContain('998877'.slice(0, 4) + '77'); // tham chiếu được che

    await fo.post(`/api/payments/${pay.id}/card-settlement`).send({ netSettled: '978000', settledOn: bd }).expect(403); // lễ tân không đối soát
    await a.post(`/api/payments/${pay.id}/card-settlement`).send({ netSettled: '900000', settledOn: bd }).expect(400); // phí 10% > 5%
    await a.post(`/api/payments/${pay.id}/card-settlement`).send({ netSettled: '1000001', settledOn: bd }).expect(400);
    const s = (await a.post(`/api/payments/${pay.id}/card-settlement`).send({ netSettled: '978000', settledOn: addDays(bd as never, 2), bankRef: 'SK-01' }).expect(200)).body;
    expect(s).toMatchObject({ mdrFee: '22000', netSettled: '978000' });
    const lines = await ctx.prisma.glLine.findMany({ where: { entry: { sourceRef: `MDR:${pay.id}` } } });
    expect(lines.find((l) => l.accountCode === '6427')?.debit).toBe(22_000n);
    expect(lines.find((l) => l.accountCode === '1121')?.debit).toBe(978_000n);
    expect(lines.find((l) => l.accountCode === '13881')?.credit).toBe(1_000_000n);
    await a.post(`/api/payments/${pay.id}/card-settlement`).send({ netSettled: '978000', settledOn: bd }).expect(409);

    await fo.get(`/api/reservations/${res.id}/chargeback-evidence`).expect(403);
    const ev = (await a.get(`/api/reservations/${res.id}/chargeback-evidence`).expect(200)).body;
    const txt = JSON.stringify(ev);
    expect(txt).not.toContain('C12345678');
    expect(txt).not.toContain('khachthe@');
    expect(txt).not.toContain('0901234567');
    expect(txt).not.toContain('AUTH998877');
    expect(ev.reservation.code).toBe(res.code);
    expect(ev.folios[0].payments[0]).toMatchObject({ method: 'CARD', cardScheme: 'VISA', amount: '1000000' });
    expect(ev.timeline.length).toBeGreaterThan(0);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'reservation.chargeback_evidence', entityId: res.id } })).toBe(1);
  });

  it('P59: thuế nhà thầu: gộp thuế, chỉ đối tác nước ngoài, hoá đơn ghi một lần, bảng kê tháng', async () => {
    expect(computeFct(10_000_000n, { vatBp: 500, citBp: 500, grossUp: true })).toEqual({ citBase: 10_526_316n, cit: 526_316n, vatBase: 11_080_333n, vat: 554_017n });
    expect(computeFct(10_000_000n, { vatBp: 500, citBp: 500, grossUp: false })).toEqual({ citBase: 10_000_000n, cit: 500_000n, vatBase: 10_000_000n, vat: 500_000n });
    expect(() => computeFct(0n, { vatBp: 500, citBp: 500, grossUp: true })).toThrow();

    const a = ctx.http();
    const agent = (await a.post('/api/sales/agents').send({ code: 'H16-OTA', name: 'OTA Nước Ngoài Thử', kind: 'OTA' }).expect(201)).body;
    const agentId = agent.id ?? (await ctx.prisma.salesAgent.findUniqueOrThrow({ where: { code: 'H16-OTA' } })).id;
    const inv = { propertyId: 'LE_GARDEN', agentId, invoiceNo: 'inv-001', invoiceDate: '2033-03-15', commission: '10000000' };
    await a.post('/api/fct/invoices').send(inv).expect(400); // chưa đánh dấu nước ngoài
    const fo = client(ctx.app, await login(ctx.app, 'h16.fo', PW));
    await fo.put(`/api/sales-agents/${agentId}/fct`).send({ isForeign: true }).expect(403);
    await a.put(`/api/sales-agents/${agentId}/fct`).send({ isForeign: true, fctVatBp: 500, fctCitBp: 500, fctGrossUp: true }).expect(200);
    const r = (await a.post('/api/fct/invoices').send(inv).expect(201)).body;
    expect(r.fct).toMatchObject({ cit: '526316', vat: '554017' });
    await a.post('/api/fct/invoices').send({ ...inv, invoiceNo: 'INV-001' }).expect(409); // cùng số (không phân biệt hoa thường)
    const gl = await ctx.prisma.glLine.findMany({ where: { entry: { sourceRef: { startsWith: 'FCT:' }, propertyId: 'LE_GARDEN', postingDate: new Date('2033-03-15') } } });
    const sum = (acc: string, k: 'debit' | 'credit') => gl.filter((l) => l.accountCode === acc).reduce((s, l) => s + l[k], 0n);
    expect(sum('1331', 'debit')).toBe(554_017n);
    expect(sum('33311', 'credit')).toBe(554_017n);
    expect(sum('6417', 'debit')).toBe(526_316n);
    expect(sum('3338', 'credit')).toBe(526_316n);
    const sch = (await a.get('/api/fct/schedule?month=2033-03').expect(200)).body;
    expect(sch.rows.find((x: { agentCode: string }) => x.agentCode === 'H16-OTA')).toMatchObject({ entries: 1, commission: '10000000', total: '1080333' });
  });
});
