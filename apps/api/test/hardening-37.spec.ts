import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import * as jpeg from 'jpeg-js';
import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { MediaService } from '../src/media/media.service';
import { expireEntitlementsTx } from '../src/rates/package-entitlements';
import { ReputationHubService } from '../src/reputation/hub';
import { client, login, makeApp, window } from './helpers';

const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'lcpms-media-h37-'));
const COLD = fs.mkdtempSync(path.join(os.tmpdir(), 'lcpms-cold-h37-'));
process.env.MEDIA_DIR = MEDIA;
delete process.env.MEDIA_COLD_DIR;
const L = 'LE_LODGE';
const G = 'LE_GARDEN';
const J = 'LE_JARDIN';
const H = 'LE_HARMONY';
const PW = 'MatKhau@123';
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const binary = (res: any, cb: (e: Error | null, b: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};
const vnMonth = (offset = 0) => {
  const d = new Date(Date.now() + 7 * 3600_000);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + offset);
  return d.toISOString().slice(0, 7);
};

/** Gia cố đợt 37 (Phase 141–144): công nợ ngoại tệ + chênh lệch tỷ giá, trung tâm danh tiếng, gói liên cơ sở, vòng đời lưu trữ + chi phí mỗi phòng */
describe('Gia cố đợt 37', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);
  const freeRoom = async (p: string, checkIn: string, checkOut: string) => {
    const g = (await ctx.http().get(`/api/properties/${p}/grid?from=${checkIn}&to=${checkOut}`).expect(200)).body;
    const ids = (g.rooms as { id: string; nights: { state: string }[] }[]).filter((r) => r.nights.every((n) => n.state === 'FREE')).map((r) => r.id);
    return ctx.prisma.room.findFirstOrThrow({ where: { id: { in: ids }, kind: 'STANDARD' } }).catch(() => ctx.prisma.room.findFirstOrThrow({ where: { id: { in: ids } } }));
  };

  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h37.ac', 'ACCOUNTANT', null);
    await u('h37.foj', 'FRONT_OFFICE', J);
    await u('h37.mgl', 'MANAGER', L);
    await u('h37.fol', 'FRONT_OFFICE', L);
    await u('h37.hkl', 'HOUSEKEEPING', L);
    await u('h37.spag', 'SPA', G);
    await u('h37.spal', 'SPA', L);
    await u('h37.mgg', 'MANAGER', G);
  });
  afterAll(async () => {
    await ctx.app.close();
    fs.rmSync(MEDIA, { recursive: true, force: true });
    fs.rmSync(COLD, { recursive: true, force: true });
  });

  it('P141: hoá đơn USD theo tỷ giá ghi sổ, thu USD theo tỷ giá ngân hàng, lãi/lỗ tỷ giá ghi 515/635 khi cấn trừ, hoá đơn về đúng 0; đánh giá lại chỉ để xem', async () => {
    const a = ctx.http();
    const ac = await as('h37.ac');
    const fo = await as('h37.foj');
    const bd = await bdOf(J);
    await a.put('/api/exchange-rates').send({ currency: 'USD', date: bd, rate: '25000' }).expect(200);

    const booking = async (name: string) => {
      const w = window(1);
      const r = await freeRoom(J, w.checkIn, w.checkOut);
      return (await a.post('/api/reservations').send({ propertyId: J, guest: { fullName: name }, ...w, rooms: [{ roomId: r.id, ratePerNight: '1000000' }] }).expect(201)).body as { id: string; folios: { id: string }[] };
    };
    const usd = (await a.post('/api/ar/companies').send({ code: 'H37-USD', name: 'Lữ hành Hàn Quốc H37', taxCode: '0399999137', paymentTermDays: 30 }).expect(201)).body;
    await a.patch(`/api/ar/accounts/${usd.id}`).send({ billingCurrency: 'GBP' }).expect(400);
    await a.patch(`/api/ar/accounts/${usd.id}`).send({ billingCurrency: 'USD' }).expect(200);
    // chuyển công nợ: hoá đơn tự quy đổi USD theo tỷ giá kế toán nhập cho ngày
    const r1 = await booking('Khách USD 1');
    const p1 = (await a.post(`/api/folios/${r1.folios[0].id}/payments`).send({ method: 'CITY_LEDGER', amount: '10000000', agentId: usd.id }).expect(201)).body;
    const ia = await ctx.prisma.arInvoice.findUniqueOrThrow({ where: { paymentId: p1.id } });
    expect({ c: ia.currency, f: ia.foreignAmount?.toString(), r: ia.invoicedFxRate?.toString(), amount: ia.amount }).toEqual({ c: 'USD', f: '400', r: '25000', amount: 10000000n });
    const r2 = await booking('Khách USD 2');
    const p2 = (await a.post(`/api/folios/${r2.folios[0].id}/payments`).send({ method: 'CITY_LEDGER', amount: '2500000', agentId: usd.id }).expect(201)).body;
    const ia2 = await ctx.prisma.arInvoice.findUniqueOrThrow({ where: { paymentId: p2.id } });
    expect(ia2.foreignAmount?.toString()).toBe('100');

    // thu 300 USD × 25.500 vào tài khoản ngoại tệ 1122
    await ac.post('/api/ar/receipts').send({ agentId: usd.id, propertyId: J, method: 'BANK', currency: 'USD', foreignAmount: '300.123', settledFxRate: '25500', date: bd }).expect(400);
    const rc1 = (await ac.post('/api/ar/receipts').send({ agentId: usd.id, propertyId: J, method: 'BANK', currency: 'USD', foreignAmount: '300', settledFxRate: '25500', date: bd }).expect(201)).body;
    expect(rc1).toMatchObject({ amount: '7650000', currency: 'USD', foreignUnapplied: '300', unapplied: '7650000' });
    const g1 = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { id: rc1.glEntryId }, include: { lines: true } });
    expect(g1.lines.find((l) => l.accountCode === '1122')?.debit).toBe(7650000n);
    // cấn trừ một phần 150 USD: hoá đơn giảm 3.750.000 theo tỷ giá ghi sổ, phiếu thu dùng 3.825.000 → lãi 75.000
    await ac.post(`/api/ar/receipts/${rc1.id}/apply`).send({ allocations: [{ invoiceId: ia.id, foreignAmount: '500' }] }).expect(409);
    const ap1 = (await ac.post(`/api/ar/receipts/${rc1.id}/apply`).send({ allocations: [{ invoiceId: ia.id, foreignAmount: '150' }] }).expect(201)).body;
    expect(ap1).toMatchObject({ foreignUnapplied: '150', unapplied: '3825000' });
    const al1 = await ctx.prisma.arAllocation.findFirstOrThrow({ where: { receiptId: rc1.id }, orderBy: { createdAt: 'asc' } });
    expect({ amount: al1.amount, receiptAmount: al1.receiptAmount, fxDiff: al1.fxDiff }).toEqual({ amount: 3750000n, receiptAmount: 3825000n, fxDiff: 75000n });
    const fx1 = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `FXR:${al1.id}` }, include: { lines: true } });
    expect(fx1.source).toBe('AR_FX');
    expect(fx1.lines.map((l) => [l.accountCode, l.debit, l.credit]).sort()).toEqual([['131', 75000n, 0n], ['515', 0n, 75000n]]);
    await ac.post(`/api/ar/receipts/${rc1.id}/apply`).send({ allocations: [{ invoiceId: ia.id, foreignAmount: '150' }] }).expect(201);

    // thu 200 USD × 24.800, tự cấn hoá đơn cũ nhất: khép hoá đơn 1 (còn 100 USD = 2.500.000) và hoá đơn 2 → lỗ 20.000 mỗi hoá đơn
    const rc2 = (await ac.post('/api/ar/receipts').send({ agentId: usd.id, propertyId: J, method: 'BANK', currency: 'USD', foreignAmount: '200', settledFxRate: '24800', date: bd, autoApply: true }).expect(201)).body;
    expect(rc2).toMatchObject({ amount: '4960000', foreignUnapplied: '0', unapplied: '0' });
    const inv = (await ac.get(`/api/ar/invoices?agentId=${usd.id}`).expect(200)).body as { id: string; status: string; open: string; foreignOpen: string }[];
    expect(inv.map((i) => [i.status, i.open, i.foreignOpen])).toEqual([['PAID', '0', '0'], ['PAID', '0', '0']]);
    const loss = await ctx.prisma.arAllocation.findMany({ where: { receiptId: rc2.id } });
    expect(loss.map((x) => x.fxDiff)).toEqual([-20000n, -20000n]);
    const lossGl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `FXR:${loss[0].id}` }, include: { lines: true } });
    expect(lossGl.lines.map((l) => [l.accountCode, l.debit, l.credit]).sort()).toEqual([['131', 0n, 20000n], ['635', 20000n, 0n]]);
    // Nợ 131 của hoá đơn ghi lúc Night Audit; tiền thu + lãi − lỗ đã ghi khớp đúng tổng hai hoá đơn 12.500.000
    const bal = await ctx.prisma.glLine.aggregate({ where: { accountCode: '131', partnerType: 'AGENT', partnerId: usd.id }, _sum: { debit: true, credit: true } });
    expect((bal._sum.debit ?? 0n) - (bal._sum.credit ?? 0n)).toBe(-12500000n);
    const st = (await ac.get(`/api/ar/statement?agentId=${usd.id}&from=${addDays(bd, -1)}&to=${addDays(bd, 1)}`).expect(200)).body;
    expect(st.closing).toBe('0');

    // huỷ cấn trừ dòng có lãi: bút toán đảo, hoá đơn mở lại đúng 150 USD; cấn lại được
    await ac.post(`/api/ar/allocations/${al1.id}/unapply`).expect(201);
    const rv = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `FXRV:${al1.id}` }, include: { lines: true } });
    expect(rv.lines.map((l) => [l.accountCode, l.debit, l.credit]).sort()).toEqual([['131', 0n, 75000n], ['515', 75000n, 0n]]);
    const reopened = ((await ac.get(`/api/ar/invoices?agentId=${usd.id}`).expect(200)).body as { id: string; status: string; open: string; foreignOpen: string }[]).find((i) => i.id === ia.id)!;
    expect(reopened).toMatchObject({ status: 'OPEN', open: '3750000', foreignOpen: '150' });
    await ac.post(`/api/ar/receipts/${rc1.id}/apply`).send({ allocations: [{ invoiceId: ia.id, foreignAmount: '150' }] }).expect(201);
    const bal2 = await ctx.prisma.glLine.aggregate({ where: { accountCode: '131', partnerType: 'AGENT', partnerId: usd.id }, _sum: { debit: true, credit: true } });
    expect((bal2._sum.debit ?? 0n) - (bal2._sum.credit ?? 0n)).toBe(-12500000n);
    expect((await ac.get(`/api/ar/statement?agentId=${usd.id}&from=${addDays(bd, -1)}&to=${addDays(bd, 1)}`).expect(200)).body.closing).toBe('0');

    // đối tác VND: hoá đơn VND không cấn được bằng phiếu thu USD; chuyển hoá đơn sang EUR cần tỷ giá
    const vnd = (await a.post('/api/ar/companies').send({ code: 'H37-VND', name: 'Công ty VND H37', taxCode: '0399999237', paymentTermDays: 15 }).expect(201)).body;
    const r3 = await booking('Khách VND 1');
    const p3 = (await a.post(`/api/folios/${r3.folios[0].id}/payments`).send({ method: 'CITY_LEDGER', amount: '5000000', agentId: vnd.id }).expect(201)).body;
    const ib = await ctx.prisma.arInvoice.findUniqueOrThrow({ where: { paymentId: p3.id } });
    expect(ib.currency).toBe('VND');
    const rc3 = (await ac.post('/api/ar/receipts').send({ agentId: vnd.id, propertyId: J, method: 'CASH', currency: 'USD', foreignAmount: '100', date: bd }).expect(201)).body;
    expect(rc3).toMatchObject({ amount: '2500000', settledFxRate: '25000' });
    expect((await ac.post(`/api/ar/receipts/${rc3.id}/apply`).send({ allocations: [{ invoiceId: ib.id, foreignAmount: '100' }] }).expect(409)).body.code).toBe('FX_CURRENCY_MISMATCH');
    await fo.post(`/api/ar/invoices/${ib.id}/currency`).send({ currency: 'EUR' }).expect(403);
    expect((await ac.post(`/api/ar/invoices/${ib.id}/currency`).send({ currency: 'EUR' }).expect(409)).body.code).toBe('FX_RATE_MISSING');
    const conv = (await ac.post(`/api/ar/invoices/${ib.id}/currency`).send({ currency: 'EUR', invoicedFxRate: '27000' }).expect(201)).body;
    expect(conv).toMatchObject({ currency: 'EUR', amount: '5000000' });
    expect(Number(conv.foreignAmount)).toBeCloseTo(185.19, 2);
    expect((await ac.post(`/api/ar/invoices/${ib.id}/currency`).send({ currency: 'USD', invoicedFxRate: '25000' }).expect(409)).body.code).toBe('FX_ALREADY');

    // đánh giá lại: USD lên 26.000 → 100 USD thu trước chưa cấn trừ (Có 131) lỗ 100.000; EUR chưa có tỷ giá
    await a.put('/api/exchange-rates').send({ currency: 'USD', date: bd, rate: '26000' }).expect(200);
    const rev = (await ac.get(`/api/ar/fx-revaluation?asOf=${bd}`).expect(200)).body;
    const row = rev.rows.find((x: { id: string }) => x.id === rc3.id);
    expect(row).toMatchObject({ kind: 'RECEIPT', openForeign: '100', openVnd: '2500000', closingRate: '26000', diff: '-100000' });
    expect(rev.totals.find((t: { currency: string }) => t.currency === 'EUR')).toMatchObject({ missingRate: true });
    expect(rev.realizedYtd).toBe('110000');
    expect(await ctx.prisma.glEntry.count({ where: { sourceRef: { startsWith: 'FXREVAL' } } })).toBe(0);
    const x = await ac.get(`/api/ar/fx-revaluation.xlsx?asOf=${bd}`).buffer(true).parse(binary).expect(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    await fo.get('/api/ar/fx-revaluation').expect(403);
  });

  it('P142: đánh giá từ mọi nguồn theo chủ đề; điểm thấp mở việc liên hệ khách 30 phút gắn đặt phòng; quá hạn báo quản trị một lần; khảo sát vào trung tâm', async () => {
    const mg = await as('h37.mgl');
    const fo = await as('h37.fol');
    const hk = await as('h37.hkl');
    const w = window(1);
    const room = await freeRoom(L, w.checkIn, w.checkOut);
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách Đánh Giá' }, ...w, rooms: [{ roomId: room.id, ratePerNight: '1500000' }] }).expect(201)).body;
    const now = new Date();

    await mg.post(`/api/properties/${L}/reviews`).send({ source: 'BOOKING', rating: 6.5, scale: 10, body: 'Phòng rất bẩn', reviewedAt: now.toISOString(), reservationRef: 'KHONG-CO' }).expect(400);
    const low = (await mg.post(`/api/properties/${L}/reviews`).send({ source: 'BOOKING', rating: 6.5, scale: 10, title: 'Thất vọng', body: 'Phòng rất bẩn, ga giường có vết bẩn. Nhân viên lễ tân thái độ không tốt.', reviewedAt: now.toISOString(), reservationRef: res.code }).expect(201)).body;
    expect(low).toMatchObject({ recoveryStatus: 'UNANSWERED', ratingScale: 10, reservationId: res.id });
    expect(low.topics).toEqual(expect.arrayContaining(['CLEANLINESS', 'SERVICE']));
    expect(new Date(low.recoveryDueAt).getTime() - new Date(low.createdAt).getTime()).toBeGreaterThanOrEqual(29 * 60_000);
    expect(low.recoveryAlertedAt).toBeTruthy();
    const ok = (await mg.post(`/api/properties/${L}/reviews`).send({ source: 'GOOGLE', rating: 4, scale: 5, body: 'Massage rất tốt, ăn sáng ngon', reviewedAt: now.toISOString() }).expect(201)).body;
    expect(ok.recoveryStatus).toBeNull();
    expect(ok.topics).toEqual(['FNB', 'SPA']);
    const edge = (await mg.post(`/api/properties/${L}/reviews`).send({ source: 'AGODA', rating: 7.5, scale: 10, body: 'Ổn', reviewedAt: now.toISOString() }).expect(201)).body;
    expect(edge.recoveryStatus).toBeNull();

    await hk.post(`/api/reviews/${low.id}/outreach`).send({ channel: 'PHONE', note: 'Đã gọi khách' }).expect(403);
    await fo.post(`/api/reviews/${low.id}/resolve`).send({ note: 'ngắn' }).expect(400);
    const out = (await fo.post(`/api/reviews/${low.id}/outreach`).send({ channel: 'PHONE', note: 'Đã gọi xin lỗi khách, hẹn đổi phòng lần sau' }).expect(200)).body;
    expect(out).toMatchObject({ recoveryStatus: 'OUTREACH_SENT', outreachBy: 'h37.fol', outreachChannel: 'PHONE' });
    expect((await fo.post(`/api/reviews/${low.id}/outreach`).send({ channel: 'ZALO', note: 'Nhắn lại lần nữa' }).expect(409)).body.code).toBe('RECOVERY_STATE');
    const done = (await mg.post(`/api/reviews/${low.id}/resolve`).send({ note: 'Hoàn 1 đêm, khách đồng ý sửa đánh giá' }).expect(200)).body;
    expect(done).toMatchObject({ recoveryStatus: 'RESOLVED', resolvedBy: 'h37.mgl' });
    await mg.post(`/api/reviews/${ok.id}/outreach`).send({ channel: 'PHONE', note: 'Không cần liên hệ' }).expect(409);

    // tải CSV: trùng mã ngoài bỏ qua; điểm thấp đếm vào việc khôi phục
    const imp = (await mg.post(`/api/properties/${L}/reviews/import`).send({ rows: [
      { source: 'TRIPADVISOR', externalId: 'TA-1', rating: 2, scale: 5, body: 'Điều hoà bị hỏng, nước nóng yếu', reviewedAt: now.toISOString() },
      { source: 'TRIPADVISOR', externalId: 'TA-1', rating: 2, scale: 5, body: 'Điều hoà bị hỏng, nước nóng yếu', reviewedAt: now.toISOString() },
      { source: 'EXPEDIA', externalId: 'EX-9', rating: 9, scale: 10, body: 'Great staff', reviewedAt: now.toISOString() },
    ] }).expect(201)).body;
    expect(imp).toMatchObject({ created: 2, duplicates: 1, recovery: 1 });
    const ta = await ctx.prisma.guestReview.findFirstOrThrow({ where: { propertyId: L, externalId: 'TA-1' } });
    expect(ta.topics).toEqual(['FACILITIES']);
    const tagged = (await mg.patch(`/api/reviews/${ta.id}/tags`).send({ reservationRef: res.code, topics: ['FACILITIES', 'SERVICE'] }).expect(200)).body;
    expect(tagged).toMatchObject({ reservationId: res.id, topics: ['FACILITIES', 'SERVICE'] });

    // quá 30 phút chưa liên hệ: báo quản trị chuỗi một lần
    const hub = ctx.app.get(ReputationHubService);
    const later = new Date(Date.now() + 31 * 60_000);
    expect((await hub.scan(later)).escalated).toBeGreaterThanOrEqual(1);
    expect((await ctx.prisma.guestReview.findUniqueOrThrow({ where: { id: ta.id } })).recoveryEscalatedAt).toBeTruthy();
    expect((await ctx.prisma.guestReview.findUniqueOrThrow({ where: { id: low.id } })).recoveryEscalatedAt).toBeNull();
    expect((await hub.scan(later)).escalated).toBe(0);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'review.recovery_overdue', entityId: ta.id } })).toBe(1);

    // khảo sát sau lưu trú 2 sao → một dòng nguồn SURVEY gắn đặt phòng, mở việc khôi phục; xử lý xong thì khảo sát cũng đã xử lý
    const sv = await ctx.prisma.staySurvey.create({ data: { propertyId: L, reservationId: res.id, token: createHash('sha256').update(`h37-${Date.now()}`).digest('hex').slice(0, 24), expiresAt: new Date(Date.now() + 86400_000) } });
    await ctx.anon().post(`/api/survey/${sv.token}`).send({ rating: 2, comment: 'Phòng ồn, wifi yếu' }).expect(200);
    const sr = await ctx.prisma.guestReview.findUniqueOrThrow({ where: { surveyId: sv.id } });
    expect(sr).toMatchObject({ source: 'SURVEY', reservationId: res.id, recoveryStatus: 'UNANSWERED', ratingScale: 5 });
    expect(sr.topics).toEqual(['FACILITIES']);
    await mg.post(`/api/reviews/${sr.id}/resolve`).send({ note: 'Đã gọi khách, chuyển phòng yên tĩnh lần sau' }).expect(200);
    expect((await ctx.prisma.staySurvey.findUniqueOrThrow({ where: { id: sv.id } })).handledBy).toBe('h37.mgl');

    const h = (await mg.get(`/api/properties/${L}/reputation-hub?days=30`).expect(200)).body;
    expect(h.total).toBe(6);
    expect(h.byTopic.find((t: { topic: string }) => t.topic === 'FACILITIES').count).toBe(2);
    expect(h.queue.find((q: { id: string }) => q.id === ta.id)).toMatchObject({ recoveryStatus: 'UNANSWERED' });
    expect(h.limits).toMatchObject({ minutes: 30, below5: 4, below10: 7.5 });
    const chain = (await ctx.http().get('/api/reputation-hub?days=30').expect(200)).body;
    expect(chain.find((c: { propertyId: string }) => c.propertyId === L)).toMatchObject({ count: 6, open: 1 });
    expect(((await mg.get('/api/reputation-hub?days=30').expect(200)).body as { propertyId: string }[]).map((c) => c.propertyId)).toEqual([L]);
  });

  it('P143: gói phòng + spa ở cơ sở anh em: Night Audit sinh lượt dùng, cơ sở cung cấp ghi đã phục vụ thì doanh thu chuyển sang; hết hạn ở lại cơ sở bán; khác pháp nhân bị chặn', async () => {
    const a = ctx.http();
    const spaG = await as('h37.spag');
    const spaL = await as('h37.spal');
    const mgG = await as('h37.mgg');
    const bd = await bdOf(L);
    const rt = await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: L, isSellable: true } });
    const plan = (await a.post(`/api/properties/${L}/rate-plans`).send({ code: 'SPAGDN', name: 'Nghỉ dưỡng + spa Garden', mealPlan: 'BB' }).expect(201)).body;
    await a.post(`/api/rate-plans/${plan.id}/prices`).send({ roomTypeId: rt.id, fromDate: bd, toDate: addDays(bd, 30), price: '3000000' }).expect(201);
    const spa = { department: 'SPA', name: 'Massage 60 phút tại Garden', adultAmount: '600000', perStay: true, deliveryPropertyId: G, entitlementQty: 3 };
    await a.put(`/api/rate-plans/${plan.id}/packages`).send({ packages: [{ ...spa, deliveryPropertyId: L }] }).expect(400);
    await a.put(`/api/rate-plans/${plan.id}/packages`).send({ packages: [{ ...spa, department: 'LAUNDRY' }] }).expect(400);
    await a.put(`/api/rate-plans/${plan.id}/packages`).send({ packages: [{ ...spa, deliveryPropertyId: 'KHONG_CO' }] }).expect(400);
    await a.put(`/api/rate-plans/${plan.id}/packages`).send({ packages: [{ ...spa, entitlementQty: 21 }] }).expect(400);
    // cơ sở thuộc pháp nhân khác: phải lập hoá đơn nội bộ, không gộp gói
    const org = await ctx.prisma.organization.create({ data: { code: 'H37_ORG', name: 'Công ty khác H37', taxCode: '0399999337', address: 'Đà Lạt' } });
    await ctx.prisma.property.update({ where: { id: H }, data: { organizationId: org.id } });
    expect((await a.put(`/api/rate-plans/${plan.id}/packages`).send({ packages: [{ ...spa, deliveryPropertyId: H }] }).expect(400)).body.code).toBe('PACKAGE_CROSS_ENTITY');
    const pk = (await a.put(`/api/rate-plans/${plan.id}/packages`).send({ packages: [spa, { department: 'FB_FOOD', name: 'Ăn sáng', adultAmount: '100000' }] }).expect(200)).body;
    expect(pk.find((p: { department: string }) => p.department === 'SPA')).toMatchObject({ deliveryPropertyId: G, entitlementQty: 3 });

    const room = await freeRoom(L, bd, addDays(bd, 2));
    await ctx.prisma.room.update({ where: { id: room.id }, data: { hkStatus: 'CLEAN' } });
    const res = (await a.post('/api/reservations').send({ propertyId: L, guest: { fullName: 'Khách Gói Spa' }, checkIn: bd, checkOut: addDays(bd, 2), adults: 2, ratePlanId: plan.id, rooms: [{ roomId: room.id }] }).expect(201)).body;
    await a.post(`/api/reservations/${res.id}/check-in`).expect(201);
    const pre = (await a.get(`/api/properties/${L}/night-audit/preview`).expect(200)).body;
    for (const dep of pre.pendingDepartures as { id: string }[]) {
      for (const f of await ctx.prisma.folio.findMany({ where: { reservationId: dep.id } })) {
        const b = BigInt((await a.get(`/api/folios/${f.id}`).expect(200)).body.totals.balance);
        if (b > 0n) await a.post(`/api/folios/${f.id}/payments`).send({ method: 'CASH', amount: b.toString() }).expect(201);
      }
      await a.post(`/api/reservations/${dep.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    }
    const na = (await a.post(`/api/properties/${L}/night-audit`).send({ markNoShows: true }).expect(201)).body;
    expect(na.summary).toMatchObject({ entitlementsCreated: 3, entitlementsExpired: 0 });
    const spaLine = await ctx.prisma.folioLine.findFirstOrThrow({ where: { folio: { reservationId: res.id }, department: 'SPA' } });
    expect(spaLine.gross).toBe(1200000n);
    expect(spaLine.propertyId).toBe(L);
    const ents = await ctx.prisma.packageEntitlement.findMany({ where: { reservationId: res.id }, orderBy: { seq: 'asc' } });
    expect(ents.map((e) => e.netAmount).reduce((x, y) => x + y, 0n)).toBe(spaLine.net);
    expect(ents.map((e) => [e.seq, e.status, e.deliveryPropertyId, e.sellingPropertyId])).toEqual([[1, 'OPEN', G, L], [2, 'OPEN', G, L], [3, 'OPEN', G, L]]);
    expect(fromDbDate(ents[0].validUntil)).toBe(addDays(bd, 2));
    // chạy lại không sinh trùng
    expect(await ctx.prisma.packageEntitlement.count({ where: { folioLineId: spaLine.id } })).toBe(3);

    const listG = (await spaG.get(`/api/properties/${G}/package-entitlements`).expect(200)).body;
    expect(listG.items).toHaveLength(3);
    expect(listG.items[0]).toMatchObject({ reservationCode: res.code, guestName: 'Khách Gói Spa', sellingPropertyId: L, status: 'OPEN' });
    expect((await a.get(`/api/properties/${L}/package-entitlements?side=SELLING`).expect(200)).body.totals.openCount).toBe(3);

    await spaL.post(`/api/package-entitlements/${ents[0].id}/redeem`).send({ reference: 'SPA-0001' }).expect(403);
    const red = (await spaG.post(`/api/package-entitlements/${ents[0].id}/redeem`).send({ reference: 'SPA-0001' }).expect(200)).body;
    expect(red).toMatchObject({ status: 'REDEEMED', redeemedBy: 'h37.spag', reference: 'SPA-0001' });
    const xfer = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `PKGX:${ents[0].id}` }, include: { lines: true } });
    expect(xfer).toMatchObject({ source: 'PACKAGE_XFER', voucherType: 'TH' });
    expect(xfer.lines.map((l) => [l.accountCode, l.propertyId, l.usaliDept, l.debit, l.credit]).sort((p, q) => String(p[1]).localeCompare(String(q[1])))).toEqual([
      [spaLine.revenueAccount, G, 'SPA', 0n, ents[0].netAmount],
      [spaLine.revenueAccount, L, 'SPA', ents[0].netAmount, 0n],
    ]);
    expect((await spaG.post(`/api/package-entitlements/${ents[0].id}/redeem`).send({ reference: 'SPA-0002' }).expect(409)).body.code).toBe('PACKAGE_ENTITLEMENT_STATE');

    await spaG.post(`/api/package-entitlements/${ents[1].id}/void`).send({ reason: 'Khách đổi sang gói khác' }).expect(403);
    await mgG.post(`/api/package-entitlements/${ents[1].id}/void`).send({ reason: 'ngắn' }).expect(400);
    expect((await mgG.post(`/api/package-entitlements/${ents[1].id}/void`).send({ reason: 'Khách đổi sang gói khác tại quầy' }).expect(200)).body.status).toBe('VOID');

    // không sửa, không xoá
    await expect(ctx.prisma.packageEntitlement.update({ where: { id: ents[2].id }, data: { netAmount: 1n } })).rejects.toThrow(/PACKAGE_ENTITLEMENT_LOCKED/);
    await expect(ctx.prisma.packageEntitlement.delete({ where: { id: ents[2].id } })).rejects.toThrow(/PACKAGE_ENTITLEMENT_LOCKED/);
    await expect(ctx.prisma.packageEntitlement.update({ where: { id: ents[0].id }, data: { status: 'OPEN' } })).rejects.toThrow(/PACKAGE_ENTITLEMENT_LOCKED/);

    // quá hạn: cơ sở cung cấp không ghi được; Night Audit cơ sở bán đánh dấu hết hạn, doanh thu ở lại
    const gBd = await ctx.prisma.property.findUniqueOrThrow({ where: { id: G }, select: { businessDate: true } });
    await ctx.prisma.property.update({ where: { id: G }, data: { businessDate: toDbDate(addDays(bd, 3)) } });
    expect((await spaG.post(`/api/package-entitlements/${ents[2].id}/redeem`).send({ reference: 'SPA-0003' }).expect(409)).body.code).toBe('PACKAGE_EXPIRED');
    await ctx.prisma.property.update({ where: { id: G }, data: { businessDate: gBd.businessDate } });
    expect(await ctx.prisma.$transaction((tx) => expireEntitlementsTx(tx, L, addDays(bd, 3)))).toBe(1);
    expect((await ctx.prisma.packageEntitlement.findUniqueOrThrow({ where: { id: ents[2].id } })).status).toBe('EXPIRED');
    expect(await ctx.prisma.glEntry.count({ where: { sourceRef: { startsWith: 'PKGX:' } } })).toBe(1);

    const flows = (await a.get(`/api/package-entitlements/flows?month=${new Date().toISOString().slice(0, 7)}`).expect(200)).body;
    expect(flows.flows).toEqual([expect.objectContaining({ sellingPropertyId: L, deliveryPropertyId: G, department: 'SPA', count: 1, amount: ents[0].netAmount.toString() })]);
  });

  it('P144: ảnh vận hành cũ 60 ngày được thu nhỏ, chứng từ 365 ngày chuyển kho lạnh còn nguyên SHA-256; chi phí hạ tầng chia theo dung lượng và số phòng', async () => {
    const media = ctx.app.get(MediaService);
    const admin = { username: 'admin', roles: [] } as never;
    // ảnh 2400×1800 (gradient + nhiễu) chất lượng 92
    const W = 2400, Hh = 1800;
    const px = Buffer.alloc(W * Hh * 4);
    let seed = 7;
    for (let i = 0; i < W * Hh; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const n = seed % 24;
      const x = i % W;
      const y = Math.floor(i / W);
      px[i * 4] = (x * 255) / W + n;
      px[i * 4 + 1] = (y * 255) / Hh + n;
      px[i * 4 + 2] = 128 + n;
      px[i * 4 + 3] = 255;
    }
    const big = jpeg.encode({ data: px, width: W, height: Hh }, 92).data;
    expect(big.length).toBeGreaterThan(300_000);
    const qa = await media.store(L, { buffer: Buffer.from(big) }, { category: 'QA' }, admin);
    const fresh = await media.store(L, { buffer: Buffer.from(jpeg.encode({ data: px, width: W, height: Hh }, 90).data) }, { category: 'INSPECTION' }, admin);
    const pdf = Buffer.from('%PDF-1.4\n% bien ban nghiem thu PCCC H37\n');
    const cert = await media.store(L, { buffer: pdf }, { category: 'CERTIFICATE' }, admin);
    const old = (d: number) => new Date(Date.now() - d * 86400_000);
    await ctx.prisma.mediaAsset.update({ where: { id: qa.id }, data: { createdAt: old(70) } });
    await ctx.prisma.mediaAsset.update({ where: { id: fresh.id }, data: { createdAt: old(30) } });
    await ctx.prisma.mediaAsset.update({ where: { id: cert.id }, data: { createdAt: old(400) } });
    const before = await ctx.prisma.mediaAsset.findUniqueOrThrow({ where: { id: qa.id } });

    const mg = await as('h37.mgl');
    await mg.get('/api/finops').expect(403);
    await mg.post('/api/finops/storage-tier/run').expect(403);
    const a = ctx.http();
    const pend = (await a.get('/api/finops').expect(200)).body.pending;
    expect(pend).toMatchObject({ compress: 1, cold: 1 });

    // lượt 1: chưa có kho lạnh → chỉ nén
    const run1 = (await a.post('/api/finops/storage-tier/run').expect(200)).body;
    expect(run1).toMatchObject({ compressed: 1, movedCold: 0, errors: 0 });
    expect(run1.note).toMatch(/MEDIA_COLD_DIR/);
    const after = await ctx.prisma.mediaAsset.findUniqueOrThrow({ where: { id: qa.id } });
    expect(after).toMatchObject({ mime: 'image/jpeg', width: 1600, height: 1200, originalSizeBytes: before.sizeBytes, originalSha256: before.sha256, tier: 'HOT' });
    expect(after.storageKey).toMatch(/\.c\.jpg$/);
    expect(after.sizeBytes).toBeLessThan(before.sizeBytes * 0.9);
    expect(Number(run1.savedBytes)).toBe(before.sizeBytes - after.sizeBytes);
    expect(fs.existsSync(path.join(MEDIA, before.storageKey))).toBe(false);
    const f1 = await a.get(`/api/properties/${L}/media/${qa.id}/file`).buffer(true).parse(binary).expect(200);
    expect(sha(f1.body)).toBe(after.sha256);
    expect((await ctx.prisma.mediaAsset.findUniqueOrThrow({ where: { id: fresh.id } })).compressedAt).toBeNull();

    // lượt 2: có kho lạnh → chứng từ chuyển nguyên vẹn, đọc lại được
    process.env.MEDIA_COLD_DIR = COLD;
    try {
      const run2 = (await a.post('/api/finops/storage-tier/run').expect(200)).body;
      expect(run2).toMatchObject({ compressed: 0, movedCold: 1, errors: 0, note: null });
      const c = await ctx.prisma.mediaAsset.findUniqueOrThrow({ where: { id: cert.id } });
      expect(c.tier).toBe('COLD');
      expect(c.sha256).toBe(cert.sha256);
      expect(fs.existsSync(path.join(MEDIA, c.storageKey))).toBe(false);
      expect(sha(fs.readFileSync(path.join(COLD, c.storageKey)))).toBe(c.sha256);
      const f2 = await a.get(`/api/properties/${L}/media/${cert.id}/file`).buffer(true).parse(binary).expect(200);
      expect(sha(f2.body)).toBe(c.sha256);
      expect((await a.post('/api/finops/storage-tier/run').expect(200)).body).toMatchObject({ compressed: 0, movedCold: 0 });
      expect(await ctx.prisma.auditLog.count({ where: { action: { in: ['media.compress', 'media.cold'] } } })).toBe(2);

      // chi phí hạ tầng tháng
      const month = vnMonth();
      await a.post('/api/finops/costs').send({ month: vnMonth(1), category: 'STORAGE', vendor: 'Bizfly Cloud', amount: '1000000' }).expect(400);
      const s1 = (await a.post('/api/finops/costs').send({ month, category: 'STORAGE', vendor: 'Bizfly Cloud', amount: '1200000' }).expect(201)).body;
      await a.post('/api/finops/costs').send({ month, category: 'COMPUTE', vendor: 'VPS chính', amount: '3000000' }).expect(201);
      const wrong = (await a.post('/api/finops/costs').send({ month, category: 'NETWORK', vendor: 'Nhập nhầm', amount: '999999' }).expect(201)).body;
      await a.post(`/api/finops/costs/${wrong.id}/void`).send({ reason: 'ngắn' }).expect(400);
      await a.post(`/api/finops/costs/${wrong.id}/void`).send({ reason: 'Nhập nhầm hoá đơn tháng trước' }).expect(200);
      expect((await a.post(`/api/finops/costs/${wrong.id}/void`).send({ reason: 'Huỷ lần hai cho chắc' }).expect(409)).body.code).toBe('FINOPS_COST_LOCKED');
      await expect(ctx.prisma.finopsCost.delete({ where: { id: s1.id } })).rejects.toThrow(/FINOPS_COST_LOCKED/);
      await expect(ctx.prisma.finopsCost.update({ where: { id: s1.id }, data: { amount: 1n } })).rejects.toThrow(/FINOPS_COST_LOCKED/);

      const ov = (await a.get(`/api/finops?month=${month}`).expect(200)).body;
      expect(ov.totals).toMatchObject({ storage: '1200000', other: '3000000', total: '4200000' });
      const sum = (k: string) => ov.allocation.reduce((x: bigint, r: Record<string, string>) => x + BigInt(r[k]), 0n);
      expect(sum('storageCost')).toBe(1200000n);
      expect(sum('otherCost')).toBe(3000000n);
      const lo = ov.allocation.find((r: { propertyId: string }) => r.propertyId === L);
      // L có toàn bộ tệp → nhận toàn bộ phần lưu trữ
      expect(lo.storageCost).toBe('1200000');
      expect(BigInt(lo.costPerRoom)).toBe(BigInt(lo.cost) / BigInt(lo.rooms));
      expect(BigInt(ov.chainCostPerRoom)).toBe(4200000n / BigInt(ov.rooms));
      expect(BigInt(lo.coldBytes)).toBe(BigInt(cert.sizeBytes));
      expect(BigInt(lo.savedBytes)).toBe(BigInt(before.sizeBytes - after.sizeBytes));
      expect(ov.config).toMatchObject({ compressAfterDays: 60, coldAfterDays: 365, coldEnabled: true });

      await a.post(`/api/finops/snapshots/${vnMonth(-3)}`).expect(400);
      const snap = (await a.post(`/api/finops/snapshots/${month}`).expect(200)).body;
      expect(snap).toMatchObject({ total: '4200000' });
      const rows = await ctx.prisma.finopsSnapshot.findMany({ where: { month } });
      expect(rows.reduce((x, r) => x + r.cost, 0n)).toBe(4200000n);
      await a.post(`/api/finops/snapshots/${month}`).expect(200); // tính lại tháng này: ghi đè, không trùng
      expect(await ctx.prisma.finopsSnapshot.count({ where: { month } })).toBe(rows.length);
      const xl = await a.get(`/api/finops/export?month=${month}&format=xlsx`).buffer(true).parse(binary).expect(200);
      expect(xl.headers['content-type']).toContain('spreadsheetml');
    } finally {
      delete process.env.MEDIA_COLD_DIR;
    }
  });
});
