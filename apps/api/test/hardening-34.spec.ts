import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { stageFor } from '../src/licenses/licenses.service';
import { LinenStockService } from '../src/laundry/linen-stock.service';
import { LoyaltyService } from '../src/loyalty/loyalty.service';
import { IntegrationHealthService } from '../src/integration-health/integration-health.service';
import { StatutoryService } from '../src/statutory/statutory.service';
import { client, login, makeApp } from './helpers';

const B = 'LE_BOUTIQUE';
const G = 'LE_GARDEN';
const L = 'LE_LODGE';
const PW = 'MatKhau@123';
const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

/** Gia cố đợt 34 (Phase 129–132): lịch nộp thuế và giấy phép, đồ vải luân chuyển, ví điểm thưởng toàn chuỗi, sức khoẻ kết nối */
describe('Gia cố đợt 34', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));
  const prevLoyalty = process.env.LOYALTY_ENABLED;

  beforeAll(async () => {
    process.env.LOYALTY_ENABLED = 'on';
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h34.ac', 'ACCOUNTANT', null);
    await u('h34.fol', 'FRONT_OFFICE', L);
    await u('h34.mgl', 'MANAGER', L);
    await u('h34.hkl', 'HOUSEKEEPING', L);
    await u('h34.hkg', 'HOUSEKEEPING', G);
    await u('h34.mgb', 'MANAGER', B);
    await u('h34.fbb', 'FNB', B);
    await u('h34.fbg', 'FNB', G);
  });
  afterAll(async () => {
    if (prevLoyalty === undefined) delete process.env.LOYALTY_ENABLED;
    else process.env.LOYALTY_ENABLED = prevLoyalty;
    await ctx.app.close();
  });

  it('P129: lịch nộp thuế, BHXH theo pháp nhân; nhắc 30/15/3 ngày; hoàn tất phải có biên nhận; kỳ đã đóng không sửa', async () => {
    const ac = await as('h34.ac');
    const fo = await as('h34.fol');
    await fo.get('/api/statutory/calendar').expect(403);
    const profiles = (await ac.get('/api/statutory/profiles').expect(200)).body;
    expect(profiles.map((p: { entityKey: string }) => p.entityKey)).toEqual(['COMPANY']);
    expect(profiles[0]).toMatchObject({ saved: false, profile: { vatPeriod: 'MONTHLY', siEnabled: true, fiscalYearEndMonth: 12 } });
    await ac.put('/api/statutory/profiles/COMPANY').send({ vatPeriod: 'MONTHLY', pitPeriod: 'QUARTERLY', fctEnabled: true, siEnabled: true, fiscalYearEndMonth: 5 }).expect(400);
    await ac.put('/api/statutory/profiles/OTHER').send({ vatPeriod: 'MONTHLY', pitPeriod: 'QUARTERLY', fctEnabled: true, siEnabled: true, fiscalYearEndMonth: 12 }).expect(403);
    await ac.put('/api/statutory/profiles/COMPANY').send({ vatPeriod: 'MONTHLY', pitPeriod: 'QUARTERLY', fctEnabled: true, siEnabled: true, fiscalYearEndMonth: 12 }).expect(200);
    const run1 = (await ac.post('/api/statutory/run').expect(200)).body;
    expect(run1.busy).toBeFalsy();
    const cal = (await ac.get('/api/statutory/calendar').expect(200)).body;
    const kinds = new Set(cal.obligations.map((o: { kind: string }) => o.kind));
    for (const k of ['VAT', 'FCT', 'SOCIAL_INSURANCE', 'PIT', 'CIT_PROVISIONAL']) expect(kinds.has(k)).toBe(true);
    expect(cal.obligations.every((o: { dueDate: string; status: string }) => o.status === 'OPEN' && new Date(o.dueDate + 'T00:00:00Z').getUTCDay() % 6 !== 0)).toBe(true); // không rơi vào thứ Bảy, Chủ nhật
    expect(cal.obligations.filter((o: { kind: string }) => o.kind === 'PIT').every((o: { period: string }) => /Q/.test(o.period))).toBe(true);
    const n = await ctx.prisma.statutoryObligation.count();
    await ac.post('/api/statutory/run').expect(200);
    expect(await ctx.prisma.statutoryObligation.count()).toBe(n); // chạy lại không sinh trùng

    // nhắc: kỳ còn 2 ngày → mốc 3; sang hạn → mốc 0; mỗi mốc một lần
    const today = vnToday();
    const ob = await ctx.prisma.statutoryObligation.create({ data: { entityKey: 'COMPANY', kind: 'VAT', period: '2020-01', dueDate: toDbDate(addDays(today, 2)), legalDueDate: toDbDate(addDays(today, 2)) } });
    const svc = ctx.app.get(StatutoryService);
    await svc.runCheck();
    await svc.runCheck();
    const stages = async () => (await ctx.prisma.statutoryAlert.findMany({ where: { obligationId: ob.id } })).map((a) => a.stage).sort((a, b) => a - b);
    expect(await stages()).toEqual([3]);
    await svc.runCheck(new Date(Date.now() + 3 * 86_400_000));
    expect(await stages()).toEqual([0, 3]);

    // đổi hạn phải có lý do; mốc nhắc tính lại
    await ac.post(`/api/statutory-obligations/${ob.id}/due-date`).send({ dueDate: addDays(today, 40), reason: 'ngắn' }).expect(400);
    const moved = (await ac.post(`/api/statutory-obligations/${ob.id}/due-date`).send({ dueDate: addDays(today, 40), reason: 'Công văn gia hạn nộp thuế của Cục Thuế' }).expect(200)).body;
    expect(moved).toMatchObject({ dueDate: addDays(today, 40), dueChangeReason: 'Công văn gia hạn nộp thuế của Cục Thuế' });
    expect(await stages()).toEqual([]);
    // hoàn tất: thiếu biên nhận → 400 RECEIPT_REQUIRED
    const miss = await ac.post(`/api/statutory-obligations/${ob.id}/complete`).send({ receiptRef: ' - ' }).expect(400);
    expect(miss.body.code).toBe('RECEIPT_REQUIRED');
    await ac.post(`/api/statutory-obligations/${ob.id}/complete`).send({}).expect(400);
    const done = (await ac.post(`/api/statutory-obligations/${ob.id}/complete`).send({ receiptRef: '11020200012345', note: 'Nộp qua thuế điện tử' }).expect(200)).body;
    expect(done).toMatchObject({ status: 'COMPLETED', receiptRef: '11020200012345', completedBy: 'h34.ac' });
    const again = await ac.post(`/api/statutory-obligations/${ob.id}/complete`).send({ receiptRef: '11020200099999' }).expect(409);
    expect(again.body.code).toBe('STATUTORY_CLOSED');
    await expect(ctx.prisma.statutoryObligation.update({ where: { id: ob.id }, data: { receiptRef: 'SUA-LAI' } })).rejects.toThrow(/STATUTORY_CLOSED/);
    await expect(ctx.prisma.statutoryObligation.delete({ where: { id: ob.id } })).rejects.toThrow(/STATUTORY_CLOSED/);
    await expect(ctx.prisma.statutoryObligation.create({ data: { entityKey: 'COMPANY', kind: 'VAT', period: '2020-02', dueDate: toDbDate(today), legalDueDate: toDbDate(today), status: 'COMPLETED' } })).rejects.toThrow(/receipt_chk/);
    // không phát sinh: lý do ≥ 10 ký tự
    const pit = cal.obligations.find((o: { kind: string }) => o.kind === 'PIT');
    await ac.post(`/api/statutory-obligations/${pit.id}/not-applicable`).send({ reason: 'không' }).expect(400);
    expect((await ac.post(`/api/statutory-obligations/${pit.id}/not-applicable`).send({ reason: 'Quý này không khấu trừ thuế TNCN của ai' }).expect(200)).body.status).toBe('NOT_APPLICABLE');

    // giấy phép bắt buộc: mốc 15 và 3 ngày; gia hạn phải có số giấy phép mới; hiện trên lịch
    expect([stageFor(12, 60, 'FIRE_SAFETY'), stageFor(2, 60, 'BOTTLED_WATER_CONFORMITY'), stageFor(12, 60, 'INSURANCE')]).toEqual([15, 3, 30]);
    const water = (await ac.post(`/api/properties/${L}/compliance-documents`).send({ kind: 'BOTTLED_WATER_CONFORMITY', name: 'Công bố hợp quy nước đóng chai', docNumber: 'HQ-01', expiryDate: addDays(today, 12) }).expect(201)).body;
    const bad = await ac.post(`/api/compliance-documents/${water.id}/renew`).send({ expiryDate: addDays(today, 400) }).expect(400);
    expect(bad.body.code).toBe('PERMIT_REF_REQUIRED');
    const cal2 = (await ac.get('/api/statutory/calendar').expect(200)).body;
    expect(cal2.permits.find((p: { id: string }) => p.id === water.id)).toMatchObject({ kind: 'BOTTLED_WATER_CONFORMITY', daysLeft: 12, propertyId: L });
    expect(cal2.missingPermits.some((m: { propertyId: string; kind: string }) => m.propertyId === L && m.kind === 'SECURITY_ORDER')).toBe(true);
    await ac.post(`/api/compliance-documents/${water.id}/renew`).send({ docNumber: 'HQ-02', expiryDate: addDays(today, 400) }).expect(201);
  });

  it('P130: đồ vải 3 trạng thái, định mức 3,0 lần, báo dưới 2,8 lần, giặt lại, hỏng tính cho cơ sở gửi, vòng đời', async () => {
    const mg = await as('h34.mgl');
    const hk = await as('h34.hkl');
    const hkg = await as('h34.hkg');
    await hk.post('/api/linen-items').send({ code: 'H34_SHEET', name: 'Ga giường H34' }).expect(403);
    await mg.post('/api/linen-items').send({ code: 'H34_SHEET', name: 'Ga giường H34', perRoomQty: 2, parPct: 50 }).expect(400);
    const item = (await mg.post('/api/linen-items').send({ code: 'H34_SHEET', name: 'Ga giường H34', perRoomQty: 2, parPct: 300, unitCost: '150000', expectedLifeCycles: 200 }).expect(201)).body;
    const par0 = (await hk.get('/api/linen/par').expect(200)).body;
    const row0 = par0.items.find((i: { item: { id: string } }) => i.item.id === item.id);
    const rooms = row0.chain.rooms as number;
    expect(rooms).toBeGreaterThan(0);
    expect(row0.byProperty.map((b: { propertyId: string }) => b.propertyId)).toEqual([L]); // buồng phòng chỉ thấy cơ sở mình
    // nhập 2,7 lần số bộ cho mọi phòng: dưới ngưỡng 2,8 → báo mua hàng một lần mỗi ngày
    const opening = Math.floor(rooms * 2 * 2.7);
    await hk.post(`/api/properties/${L}/linen-stock/in`).send({ itemId: item.id, qty: opening, kind: 'OPENING' }).expect(201);
    const svc = ctx.app.get(LinenStockService);
    expect((await svc.runParCheck()).created).toBeGreaterThanOrEqual(1);
    await svc.runParCheck();
    const alerts = await ctx.prisma.linenParAlert.findMany({ where: { itemId: item.id } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ usable: opening, target: rooms * 2 * 3 });
    expect(alerts[0].ratioPct).toBeLessThan(280);

    // gửi 10 → đang chuyển; xưởng (cơ sở khác) không có quyền với cơ sở này; xưởng nhận → tại xưởng
    const m1 = (await hk.post(`/api/properties/${L}/linen-manifests`).send({ counterpart: 'Xưởng giặt Hưng Thịnh', lines: [{ itemId: item.id, sentQty: 10 }] }).expect(201)).body;
    const bal = async () => (await svc.balances([L])).get(`${L}|${item.id}`)!;
    expect(await bal()).toEqual({ ON_PROPERTY_CLEAN: opening - 10, IN_TRANSIT: 10, AT_LAUNDRY_PLANT: 0 });
    await hkg.post(`/api/linen-manifests/${m1.id}/plant-intake`).expect(403);
    await hk.post(`/api/linen-manifests/${m1.id}/plant-intake`).expect(201);
    await hk.post(`/api/linen-manifests/${m1.id}/plant-intake`).expect(409);
    expect(await bal()).toEqual({ ON_PROPERTY_CLEAN: opening - 10, IN_TRANSIT: 0, AT_LAUNDRY_PLANT: 10 });
    // nhận về 7 sạch, 1 hỏng, 2 giặt lại: không thiếu nên không cần ghi chú; 2 cái còn ở xưởng
    const r1 = (await hk.post(`/api/linen-manifests/${m1.id}/receive`).send({ lines: [{ itemId: item.id, receivedCleanQty: 7, damagedQty: 1, rewashQty: 2 }] }).expect(201)).body;
    expect(r1).toMatchObject({ hasShortage: false });
    expect(r1.lines[0]).toMatchObject({ rewashQty: 2, shortageQty: 0 });
    expect(await bal()).toEqual({ ON_PROPERTY_CLEAN: opening - 3, IN_TRANSIT: 0, AT_LAUNDRY_PLANT: 2 });
    // chuyến sau: gửi 5, nhận 7 (gồm 2 cái giặt lại chuyến trước) → nhận dư phải ghi chú; xưởng về 0
    const m2 = (await hk.post(`/api/properties/${L}/linen-manifests`).send({ counterpart: 'Xưởng giặt Hưng Thịnh', lines: [{ itemId: item.id, sentQty: 5 }] }).expect(201)).body;
    await hk.post(`/api/linen-manifests/${m2.id}/receive`).send({ lines: [{ itemId: item.id, receivedCleanQty: 7, damagedQty: 0 }] }).expect(400);
    await hk.post(`/api/linen-manifests/${m2.id}/receive`).send({ lines: [{ itemId: item.id, receivedCleanQty: 7, damagedQty: 0 }], note: 'Xưởng giao bù 2 cái giặt lại chuyến trước' }).expect(201);
    expect(await bal()).toEqual({ ON_PROPERTY_CLEAN: opening - 1, IN_TRANSIT: 0, AT_LAUNDRY_PLANT: 0 });
    // ghi mất: chỉ quản lý, không quá số đang có, có lý do
    await hk.post(`/api/properties/${L}/linen-stock/write-off`).send({ itemId: item.id, qty: 1, state: 'ON_PROPERTY_CLEAN', kind: 'LOST', reason: 'Khách mang về, đã ghi biên bản' }).expect(403);
    await mg.post(`/api/properties/${L}/linen-stock/write-off`).send({ itemId: item.id, qty: 3, state: 'AT_LAUNDRY_PLANT', kind: 'LOST', reason: 'Xưởng báo thất lạc chuyến cũ' }).expect(400);
    await mg.post(`/api/properties/${L}/linen-stock/write-off`).send({ itemId: item.id, qty: 2, state: 'ON_PROPERTY_CLEAN', kind: 'LOST', reason: 'Khách mang về, đã ghi biên bản' }).expect(201);
    // kiểm đếm: thiếu 1 so với sổ
    expect((await hk.post(`/api/properties/${L}/linen-stock/count`).send({ itemId: item.id, counted: opening - 4, reason: 'Kiểm kho cuối tháng 12' }).expect(201)).body).toMatchObject({ diff: -1 });
    expect(await bal()).toEqual({ ON_PROPERTY_CLEAN: opening - 4, IN_TRANSIT: 0, AT_LAUNDRY_PLANT: 0 });
    const mv = await ctx.prisma.linenMovement.findFirstOrThrow({ where: { itemId: item.id } });
    await expect(ctx.prisma.linenMovement.update({ where: { id: mv.id }, data: { qty: 1 } })).rejects.toThrow(/LINEN_MOVEMENT_IMMUTABLE/);
    await expect(ctx.prisma.linenMovement.delete({ where: { id: mv.id } })).rejects.toThrow(/LINEN_MOVEMENT_IMMUTABLE/);

    // vòng đời: gửi 15, sạch 14, giặt lại 2 (1.333 bp), hỏng 1 + mất 2 = 450.000 đ
    const today = vnToday();
    const lc = (await hk.get(`/api/properties/${L}/linen-lifecycle?from=${addDays(today, -1)}&to=${addDays(today, 1)}`).expect(200)).body;
    const row = lc.rows.find((r: { itemId: string }) => r.itemId === item.id);
    expect(row).toMatchObject({ sent: 15, cleanReturned: 14, rewash: 2, rewashBp: 1333, discarded: 1, lost: 2, writeOffValue: '450000', washCycles: 14, pieces: opening, expectedLifeCycles: 200 });
    await hkg.get(`/api/properties/${L}/linen-lifecycle?from=${today}&to=${today}`).expect(403);
  });

  it('P131: tích điểm toàn chuỗi (Nợ doanh thu / Có 3387), trả bằng điểm ở cơ sở khác, bù trừ 336/136, huỷ thu trả điểm', async () => {
    const mgb = await as('h34.mgb');
    const fbb = await as('h34.fbb');
    const fbg = await as('h34.fbg');
    // tỷ lệ tích: quản lý sửa, phục vụ không
    await fbb.put(`/api/properties/${B}/loyalty-rates`).send({ rates: [{ usaliDept: 'FB', rateBp: 1000 }] }).expect(403);
    await mgb.put(`/api/properties/${B}/loyalty-rates`).send({ rates: [{ usaliDept: 'FB', rateBp: 5000 }] }).expect(400);
    expect((await mgb.put(`/api/properties/${B}/loyalty-rates`).send({ rates: [{ usaliDept: 'FB', rateBp: 1000 }] }).expect(200)).body).toMatchObject({ FB: 1000, ROOMS: 100, SPA: 100 });

    const guest = await ctx.prisma.guest.create({ data: { fullName: 'Khách Thành Viên H34', phone: '0912 340 034' } });
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: guest.id } })).phoneE164).toBeTruthy();
    const outlet = async (c: ReturnType<typeof client>, pid: string, code: string) => ((await c.get(`/api/properties/${pid}/fnb/outlets`).expect(200)).body as { id: string; code: string; tables: { id: string; name: string }[] }[]).find((o) => o.code === code)!;
    const bistro = await outlet(fbb, B, 'BISTRO');
    const menu = (await fbb.get(`/api/fnb-outlets/${bistro.id}/menu`).expect(200)).body as { id: string; code: string }[];
    const chk = (await fbb.post(`/api/fnb-outlets/${bistro.id}/checks`).send({ tableId: bistro.tables[6].id, covers: 4 }).expect(201)).body;
    await fbb.post(`/api/fnb-checks/${chk.id}/items`).send({ items: [{ menuItemId: menu.find((m) => m.code === 'MAIN01')!.id, quantity: 10 }] }).expect(201);
    await fbb.post(`/api/fnb-checks/${chk.id}/settle`).send({ settlement: 'DIRECT', memberPhone: '0999 000 111' }).expect(400);
    const st = (await fbb.post(`/api/fnb-checks/${chk.id}/settle`).send({ settlement: 'DIRECT', memberPhone: '0912340034' }).expect(201)).body;
    const folio = await ctx.prisma.folio.findUniqueOrThrow({ where: { id: st.folioId }, include: { lines: true } });
    expect(folio.guestId).toBe(guest.id);
    const gross = folio.lines.reduce((a, l) => a + l.gross, 0n);
    const net = folio.lines.filter((l) => l.usaliDept === 'FB').reduce((a, l) => a + l.net, 0n);
    // chưa có điểm: không trả bằng điểm được
    await ctx.http().post(`/api/folios/${st.folioId}/payments`).send({ method: 'LOYALTY', amount: '1000' }).expect(409);
    await ctx.http().post(`/api/folios/${st.folioId}/payments`).send({ method: 'CASH', amount: gross.toString() }).expect(201);
    await ctx.http().post(`/api/folios/${st.folioId}/close`).expect(201);

    const svc = ctx.app.get(LoyaltyService);
    const sc = await svc.scan();
    expect(sc.earned).toBeGreaterThanOrEqual(1);
    expect((await svc.scan()).earned).toBe(0); // mỗi folio một lần
    const lot = await ctx.prisma.loyaltyLot.findUniqueOrThrow({ where: { folioId: st.folioId } });
    const expected = (net * 1000n) / 10000n / 1000n;
    expect(lot).toMatchObject({ earnPropertyId: B, points: expected, remainingPoints: expected, pointValue: 1000n });
    const gl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `LOYALTY_EARN:${lot.id}` }, include: { lines: true } });
    expect(gl.propertyId).toBe(B);
    expect(gl.lines.find((l) => l.accountCode === '3387')?.credit).toBe(expected * 1000n);
    expect(gl.lines.find((l) => l.accountCode === '5113')?.debit).toBe(expected * 1000n);
    await expect(ctx.prisma.loyaltyLot.update({ where: { id: lot.id }, data: { points: 1n } })).rejects.toThrow(/LOYALTY_IMMUTABLE/);
    await expect(ctx.prisma.loyaltyLot.delete({ where: { id: lot.id } })).rejects.toThrow(/LOYALTY_IMMUTABLE/);

    // dùng điểm ở Le Garden (cùng công ty): bill lẻ gắn thành viên, trả một phần bằng điểm
    const pool = await outlet(fbg, G, 'POOLBAR');
    const gmenu = (await fbg.get(`/api/fnb-outlets/${pool.id}/menu`).expect(200)).body as { id: string; code: string }[];
    const chk2 = (await fbg.post(`/api/fnb-outlets/${pool.id}/checks`).send({ tableId: pool.tables[5].id, covers: 1 }).expect(201)).body;
    await fbg.post(`/api/fnb-checks/${chk2.id}/items`).send({ items: [{ menuItemId: gmenu[0].id, quantity: 4 }] }).expect(201);
    const st2 = (await fbg.post(`/api/fnb-checks/${chk2.id}/settle`).send({ settlement: 'DIRECT', memberPhone: '+84912340034' }).expect(201)).body;
    const w = (await fbg.get(`/api/folios/${st2.folioId}/loyalty`).expect(200)).body;
    expect(w.member).toMatchObject({ guestId: guest.id, points: expected.toString(), value: (expected * 1000n).toString() });
    expect(w.member.phone).toMatch(/•+034$/);
    const use = 10_000n;
    await ctx.http().post(`/api/folios/${st2.folioId}/payments`).send({ method: 'LOYALTY', amount: '10500' }).expect(409); // không phải bội số 1.000
    await ctx.http().post(`/api/folios/${st2.folioId}/payments`).send({ method: 'LOYALTY', amount: ((expected + 1n) * 1000n).toString() }).expect(409); // thiếu điểm
    const pay = (await ctx.http().post(`/api/folios/${st2.folioId}/payments`).send({ method: 'LOYALTY', amount: use.toString() }).expect(201)).body;
    expect(pay.reference).toBe('Điểm thưởng: 10 điểm');
    expect((await ctx.prisma.loyaltyLot.findUniqueOrThrow({ where: { id: lot.id } })).remainingPoints).toBe(expected - 10n);
    const clr = await ctx.prisma.loyaltyClearing.findFirstOrThrow({ where: { redemption: { paymentId: pay.id } } });
    expect(clr).toMatchObject({ fromPropertyId: B, toPropertyId: G, amount: use, crossEntity: false, postedAt: null });
    expect(await svc.postClearings()).toBeGreaterThanOrEqual(1);
    const earnSide = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `LOYALTY_CLEAR:${clr.id}:EARN` }, include: { lines: true } });
    const redeemSide = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `LOYALTY_CLEAR:${clr.id}:REDEEM` }, include: { lines: true } });
    expect([earnSide.propertyId, earnSide.lines.find((l) => l.debit > 0n)?.accountCode, earnSide.lines.find((l) => l.credit > 0n)?.accountCode]).toEqual([B, '3387', '336']);
    expect([redeemSide.propertyId, redeemSide.lines.find((l) => l.debit > 0n)?.accountCode, redeemSide.lines.find((l) => l.credit > 0n)?.accountCode]).toEqual([G, '136', '3387']);
    await expect(ctx.prisma.loyaltyClearing.update({ where: { id: clr.id }, data: { amount: 1n } })).rejects.toThrow(/LOYALTY_IMMUTABLE/);

    // huỷ thu: điểm về đúng lô, bút toán bù trừ đảo chiều
    await ctx.http().post(`/api/folios/${st2.folioId}/payments/${pay.id}/void`).send({ reason: 'Khách đổi ý trả bằng tiền mặt' }).expect(201);
    expect((await ctx.prisma.loyaltyLot.findUniqueOrThrow({ where: { id: lot.id } })).remainingPoints).toBe(expected);
    const neg = await ctx.prisma.loyaltyClearing.findFirstOrThrow({ where: { amount: -use } });
    await svc.postClearings();
    const back = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { sourceRef: `LOYALTY_CLEAR:${neg.id}:EARN` }, include: { lines: true } });
    expect([back.lines.find((l) => l.debit > 0n)?.accountCode, back.lines.find((l) => l.credit > 0n)?.accountCode]).toEqual(['336', '3387']);
    // folio không gắn thành viên: không trả bằng điểm
    const chk3 = (await fbg.post(`/api/fnb-outlets/${pool.id}/checks`).send({ tableId: pool.tables[4].id, covers: 1 }).expect(201)).body;
    await fbg.post(`/api/fnb-checks/${chk3.id}/items`).send({ items: [{ menuItemId: gmenu[0].id, quantity: 1 }] }).expect(201);
    const st3 = (await fbg.post(`/api/fnb-checks/${chk3.id}/settle`).send({ settlement: 'DIRECT' }).expect(201)).body;
    await ctx.http().post(`/api/folios/${st3.folioId}/payments`).send({ method: 'LOYALTY', amount: '1000' }).expect(400);
    expect((await fbg.post(`/api/folios/${st3.folioId}/loyalty-member`).send({ phone: '0912340034' }).expect(200)).body.member.guestId).toBe(guest.id);

    // nợ phải trả và bù trừ theo cơ sở; phục vụ không xem được
    await fbb.get(`/api/loyalty/liability?from=${vnToday()}&to=${vnToday()}`).expect(403);
    const ac = await as('h34.ac');
    const li = (await ac.get(`/api/loyalty/liability?from=${addDays(vnToday(), -1)}&to=${addDays(vnToday(), 1)}`).expect(200)).body;
    expect(li.properties.find((p: { propertyId: string }) => p.propertyId === B)).toMatchObject({ outstanding: (expected * 1000n).toString(), outstandingPoints: expected.toString() });
    expect(li.clearings.find((c: { from: string; to: string }) => c.from === B && c.to === G)).toMatchObject({ amount: '0', count: 2, unposted: 0, crossEntity: false });
    const lk = (await fbb.get('/api/loyalty/lookup?phone=0912340034').expect(200)).body;
    expect(lk[0]).toMatchObject({ guestId: guest.id, points: expected.toString() });
  });

  it('P132: bảng sức khoẻ kết nối, tự chạy lại hàng đợi trễ, mở sự cố, báo quản trị một lần, đóng khi ổn định', async () => {
    const mg = await as('h34.mgl');
    const ac = await as('h34.ac');
    await ac.get('/api/integrations/health').expect(403);
    const d = (await mg.get('/api/integrations/health').expect(200)).body;
    expect(d.connectors.map((c: { connector: string }) => c.connector)).toEqual(['EINVOICE', 'OUTBOUND_WEBHOOKS', 'VIETQR_GATEWAY', 'SMART_LOCK', 'RESIDENCE_ASM', 'OTA_CHANNEL']);
    expect(d.connectors.find((c: { connector: string }) => c.connector === 'OTA_CHANNEL')).toMatchObject({ status: 'NOT_CONFIGURED', resyncable: false });
    expect(d.connectors.find((c: { connector: string }) => c.connector === 'SMART_LOCK')).toMatchObject({ status: 'NOT_CONFIGURED' });
    expect(d.limits).toMatchObject({ lagMinutes: 5, escalateMinutes: 30 });
    await mg.post('/api/integrations/OTA_CHANNEL/resync').expect(400);
    expect((await mg.post('/api/integrations/EINVOICE/resync').expect(200)).body).toMatchObject({ connector: 'EINVOICE', trigger: 'MANUAL', actor: 'h34.mgl' });

    const svc = ctx.app.get(IntegrationHealthService);
    // bản tin đến hạn từ 10 phút trước: trễ quá 5 phút → tự chạy lại (gửi thử, lỗi thì hẹn lần sau)
    const stuck = await ctx.prisma.webhookDelivery.create({ data: { topic: 'h34.test', url: 'http://127.0.0.1:9/h34', payload: {}, nextAttemptAt: new Date(Date.now() - 10 * 60_000) } });
    await svc.monitor();
    const run = await ctx.prisma.integrationResyncRun.findFirstOrThrow({ where: { connector: 'OUTBOUND_WEBHOOKS', trigger: 'AUTO' } });
    expect(run.attempted).toBeGreaterThanOrEqual(1);
    expect((await ctx.prisma.webhookDelivery.findUniqueOrThrow({ where: { id: stuck.id } })).attempts).toBe(1);

    // 3 bản tin vào hàng chết trong 24 giờ, 1 bản gửi được: tỷ lệ lỗi 75% → ngừng → mở sự cố; quá 30 phút → báo quản trị một lần
    await ctx.prisma.webhookDelivery.update({ where: { id: stuck.id }, data: { status: 'DEAD' } });
    for (let i = 0; i < 2; i++) await ctx.prisma.webhookDelivery.create({ data: { topic: 'h34.test', url: 'http://127.0.0.1:9/h34', payload: {}, status: 'DEAD', attempts: 8 } });
    await ctx.prisma.webhookDelivery.create({ data: { topic: 'h34.test', url: 'http://127.0.0.1:9/h34', payload: {}, status: 'DELIVERED', deliveredAt: new Date() } });
    const t0 = new Date();
    await svc.monitor(t0);
    const inc = await ctx.prisma.integrationIncident.findFirstOrThrow({ where: { connector: 'OUTBOUND_WEBHOOKS', resolvedAt: null } });
    expect(inc).toMatchObject({ lastStatus: 'DOWN', escalatedAt: null });
    await svc.monitor(new Date(t0.getTime() + 31 * 60_000));
    await svc.monitor(new Date(t0.getTime() + 40 * 60_000));
    const esc = await ctx.prisma.integrationIncident.findUniqueOrThrow({ where: { id: inc.id } });
    expect(esc.escalatedAt).not.toBeNull();
    expect(await ctx.prisma.securityAlert.count({ where: { kind: 'INTEGRATION_OUTAGE' } })).toBe(1);
    await expect(ctx.prisma.integrationIncident.create({ data: { connector: 'OUTBOUND_WEBHOOKS', worstStatus: 'DOWN', lastStatus: 'DOWN' } })).rejects.toThrow(); // một sự cố mở mỗi kết nối
    // ổn định lại (lỗi cũ quá 24 giờ) → đóng sự cố
    await ctx.prisma.webhookDelivery.updateMany({ where: { topic: 'h34.test', status: 'DEAD' }, data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
    await svc.monitor();
    expect((await ctx.prisma.integrationIncident.findUniqueOrThrow({ where: { id: inc.id } })).resolvedAt).not.toBeNull();
    const after = (await mg.get('/api/integrations/health').expect(200)).body;
    expect(after.connectors.find((c: { connector: string }) => c.connector === 'OUTBOUND_WEBHOOKS').status).toBe('OK');
    expect(after.incidents[0]).toMatchObject({ connector: 'OUTBOUND_WEBHOOKS', label: 'Bản tin gửi ra ngoài (webhook)' });
  });
});
