import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { ParityService } from '../src/distribution/distribution';
import { chainPnl } from '../src/reports/erp-reports';
import { client, login, makeApp } from './helpers';

const L = 'LE_LODGE';
const B = 'LE_BOUTIQUE';
const G = 'LE_GARDEN';
const S = 'LE_HARMONY';
const PW = 'MatKhau@123';
const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

/** Gia cố đợt 29 (Phase 109–112): hoá đơn nội bộ, so giá OTA và meta-search, thuế nhiều tầng, hồ sơ khách hợp nhất */
describe('Gia cố đợt 29', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);
  beforeAll(async () => {
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h29.ac', 'ACCOUNTANT', null);
    await u('h29.fo', 'FRONT_OFFICE', B);
    await u('h29.hk', 'HOUSEKEEPING', B);
    await u('h29.fnb', 'FNB', B);
    await u('h29.fnbl', 'FNB', L);
    await u('h29.sa', 'SALES', null);
    await u('h29.spa', 'SPA', S);
    await ctx.http().put('/api/company').send({ name: 'Công ty TNHH Le Collection (thử nghiệm)', taxCode: '1702000000', address: 'Phú Quốc, An Giang' }).expect(200);
  });
  afterAll(async () => ctx.app.close());

  it('P109: nước 20L và giặt là của xưởng chị em lên hoá đơn nội bộ, mỗi chứng từ một lần; phát hành ghi hai bên, P&L chuỗi loại trừ, huỷ thì đảo', async () => {
    const ac = client(ctx.app, await login(ctx.app, 'h29.ac', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h29.fo', PW));
    const hk = client(ctx.app, await login(ctx.app, 'h29.hk', PW));
    const day = vnToday();
    const from = addDays(day, -1);

    // Lodge giao 12 bình 20L cho Boutique (sổ vỏ bình), Boutique gửi đồ vải cho xưởng giặt của Lodge
    const acc = await ctx.prisma.containerAccount.create({ data: { plantPropertyId: L, counterpartyKey: `property:${B}`, counterpartyPropertyId: B, depositPerUnit: 0n, createdBy: 'test' } });
    await ctx.prisma.containerMove.create({ data: { accountId: acc.id, moveDate: toDbDate(day), kind: 'DELIVER', qty: 12, createdBy: 'test' } });
    const mg = ctx.http();
    const towel = (await mg.post('/api/linen-items').send({ code: 'H29-TOWEL', name: 'Khăn tắm H29' }).expect(201)).body;
    await hk.post(`/api/properties/${B}/linen-manifests`).send({ counterpart: '', counterpartPropertyId: B, lines: [{ itemId: towel.id, sentQty: 5 }] }).expect(400); // xưởng phải là cơ sở khác
    const mr = await hk.post(`/api/properties/${B}/linen-manifests`).send({ counterpart: 'Xưởng giặt Lodge', counterpartPropertyId: L, lines: [{ itemId: towel.id, sentQty: 40 }] });
    expect(mr.status).toBe(201);
    const m = mr.body;
    expect(m.counterpartPropertyId).toBe(L);
    await hk.post(`/api/linen-manifests/${m.id}/receive`).send({ lines: [{ itemId: towel.id, receivedCleanQty: 40, damagedQty: 0 }] }).expect(201);

    // chưa có giá nội bộ: báo thiếu, không lập
    await fo.post('/api/intercompany/invoices/generate').send({ fromPropertyId: L, periodFrom: from, periodTo: day }).expect(403);
    const miss = await ac.post('/api/intercompany/invoices/generate').send({ fromPropertyId: L, periodFrom: from, periodTo: day }).expect(400);
    expect(miss.body.message).toMatch(/Chưa có giá nội bộ/);
    await ac.post('/api/intercompany/rates').send({ providerPropertyId: L, service: 'WATER_20L', unitPrice: '15000', effectiveFrom: from }).expect(201);
    await ac.post('/api/intercompany/rates').send({ providerPropertyId: L, service: 'LAUNDRY_PIECE', itemKey: 'H29-TOWEL', unitPrice: '6000', effectiveFrom: from }).expect(201);
    await ac.post('/api/intercompany/rates').send({ providerPropertyId: L, service: 'WATER_20L', unitPrice: '15000', effectiveFrom: from }).expect(409);
    const rate = await ctx.prisma.icServiceRate.findFirstOrThrow({ where: { providerPropertyId: L, service: 'WATER_20L' } });
    await expect(ctx.prisma.icServiceRate.update({ where: { id: rate.id }, data: { unitPrice: 1n } })).rejects.toThrow(/IC_RATE_IMMUTABLE/);

    const gen = (await ac.post('/api/intercompany/invoices/generate').send({ fromPropertyId: L, periodFrom: from, periodTo: day }).expect(201)).body;
    expect(gen.created).toHaveLength(1);
    expect(gen.created[0]).toMatchObject({ toPropertyId: B, total: String(12 * 15000 + 40 * 6000), lines: 2 });
    // chạy lại: chứng từ đã lên hoá đơn thì không lập lần hai
    expect((await ac.post('/api/intercompany/invoices/generate').send({ fromPropertyId: L, periodFrom: from, periodTo: day }).expect(201)).body.created).toHaveLength(0);

    const inv = (await ac.get(`/api/intercompany/invoices/${gen.created[0].id}`).expect(200)).body;
    const fb = inv.lines.find((l: { service: string }) => l.service === 'WATER_20L');
    expect(fb).toMatchObject({ quantity: 12, receiverDept: 'FB' });
    expect(inv.lines.find((l: { service: string }) => l.service === 'LAUNDRY_PIECE')).toMatchObject({ quantity: 40, receiverDept: 'ROOMS' });
    // nháp không sửa giá trị phát hành trực tiếp trong CSDL được sau khi phát hành
    const issued = (await ac.post(`/api/intercompany/invoices/${inv.id}/issue`).expect(201)).body;
    expect(issued.status).toBe('ISSUED');
    await ac.post(`/api/intercompany/invoices/${inv.id}/issue`).expect(409);
    await expect(ctx.prisma.icInvoice.update({ where: { id: inv.id }, data: { total: 1n } })).rejects.toThrow(/IC_INVOICE/);
    await expect(ctx.prisma.icInvoice.delete({ where: { id: inv.id } })).rejects.toThrow(/IC_INVOICE/);
    const gl = await ctx.prisma.glEntry.findUniqueOrThrow({ where: { id: issued.glEntryId }, include: { lines: true } });
    expect(gl.source).toBe('INTERCOMPANY');
    expect(gl.lines.filter((l) => l.accountCode === '632' && l.propertyId === B).reduce((a, l) => a + l.debit, 0n)).toBe(420_000n);
    expect(gl.lines.find((l) => l.accountCode === '5113')).toMatchObject({ propertyId: L, credit: 420_000n });

    const mx = (await ac.get(`/api/intercompany/matrix?from=${from}&to=${day}`).expect(200)).body;
    expect(mx).toMatchObject({ icRevenue: '420000', icCost: '420000', imbalance: '0' });
    const pnl = await chainPnl(ctx.prisma, from as never, day as never);
    const elim = (pnl as unknown as { rows: { line: string; revenue: bigint; direct: bigint }[] }).rows.find((r) => r.line === 'Loại trừ giao dịch nội bộ')!;
    expect(elim.revenue).toBe(-420_000n);
    expect(elim.direct).toBe(-420_000n);

    // huỷ: đảo bút toán vẫn là nội bộ, chứng từ gốc được lập lại ở hoá đơn mới
    await ac.post(`/api/intercompany/invoices/${inv.id}/void`).send({ reason: 'ngắn' }).expect(400);
    const v = (await ac.post(`/api/intercompany/invoices/${inv.id}/void`).send({ reason: 'Sai số bình giao, lập lại' }).expect(201)).body;
    expect(v.status).toBe('VOID');
    const mx2 = (await ac.get(`/api/intercompany/matrix?from=${from}&to=${addDays(day, 1)}`).expect(200)).body;
    expect(mx2.imbalance).toBe('0');
    const again = (await ac.post('/api/intercompany/invoices/generate').send({ fromPropertyId: L, periodFrom: from, periodTo: day }).expect(201)).body;
    expect(again.created).toHaveLength(1);
  });

  it('P110: giá web so với giá OTA nhập tay, đắt hơn thì mở cảnh báo, hết lệch thì tự đóng; meta-search tính chi phí và so với hoa hồng OTA', async () => {
    const sa = client(ctx.app, await login(ctx.app, 'h29.sa', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h29.fo', PW));
    const t = await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: B, isSellable: true, isActive: true }, orderBy: { baseRate: 'asc' } });
    const night = addDays(vnToday(), 5);
    const cheaper = (t.baseRate - 100_000n).toString();
    await fo.put(`/api/properties/${B}/parity/rates`).send({ rates: [{ roomTypeId: t.id, stayDate: night, channel: 'AGODA', rate: cheaper }] }).expect(403);
    await sa.put(`/api/properties/${B}/parity/rates`).send({ rates: [{ roomTypeId: t.id, stayDate: addDays(vnToday(), -5), channel: 'AGODA', rate: cheaper }] }).expect(400);
    await sa.put(`/api/properties/${B}/parity/rates`).send({ rates: [{ roomTypeId: t.id, stayDate: night, channel: 'AGODA', rate: cheaper }, { roomTypeId: t.id, stayDate: night, channel: 'BOOKING', rate: t.baseRate.toString() }] }).expect(200);
    const grid = (await sa.get(`/api/properties/${B}/parity?from=${night}&to=${night}`).expect(200)).body;
    const cell = grid.rows.find((r: { roomTypeId: string }) => r.roomTypeId === t.id).nights[0];
    expect(cell).toMatchObject({ status: 'BREACH', lowest: { channel: 'AGODA', rate: cheaper } });
    const alerts = (await sa.get(`/api/properties/${B}/parity/alerts`).expect(200)).body;
    const a = alerts.find((x: { roomTypeId: string; channel: string }) => x.roomTypeId === t.id && x.channel === 'AGODA');
    expect(a).toMatchObject({ status: 'OPEN', stayDate: night });
    expect(alerts.some((x: { channel: string; roomTypeId: string }) => x.roomTypeId === t.id && x.channel === 'BOOKING')).toBe(false);
    await sa.post(`/api/properties/${B}/parity/alerts/${a.id}/ack`).send({ note: 'Đã báo Agoda sửa giá' }).expect(201);
    // OTA đã sửa giá: lần quét sau tự đóng cảnh báo
    await sa.put(`/api/properties/${B}/parity/rates`).send({ rates: [{ roomTypeId: t.id, stayDate: night, channel: 'AGODA', rate: t.baseRate.toString() }] }).expect(200);
    expect(await ctx.prisma.rateParityAlert.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ status: 'RESOLVED' });
    // giá quá cũ (hơn PARITY_OBS_MAX_AGE_HOURS) không tính
    await ctx.prisma.otaRateObservation.updateMany({ where: { propertyId: B, roomTypeId: t.id }, data: { rate: 1000n, capturedAt: new Date(Date.now() - 100 * 3_600_000) } });
    expect((await ctx.app.get(ParityService).scan(B)).opened).toBe(0);

    // meta-search: đặt phòng từ Google Hotel Ads (UTM), chi phí bấm nhập tay
    const room = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: B, isActive: true, roomType: { isSellable: true }, kind: { not: 'WHOLE_VILLA' } }, orderBy: { number: 'asc' } });
    const ci = addDays(await bdOf(B), 20);
    const r = (await ctx.http().post('/api/reservations').send({ propertyId: B, guest: { fullName: 'Khách Meta H29' }, checkIn: ci, checkOut: addDays(ci, 2), rooms: [{ roomId: room.id, ratePerNight: '1000000' }] }).expect(201)).body;
    await ctx.prisma.reservation.update({ where: { id: r.id }, data: { utmSource: 'google', utmMedium: 'cpc', utmCampaign: 'hotel_ads_vn' } });
    await sa.put('/api/marketing/meta-search/settings').send({ propertyId: B, channel: 'GOOGLE_HOTEL_ADS', costModel: 'CPC' }).expect(200);
    await sa.put('/api/marketing/meta-search/costs').send({ propertyId: B, channel: 'GOOGLE_HOTEL_ADS', rows: [{ date: ci, clicks: 50, impressions: 4000, cost: '300000' }] }).expect(200);
    await fo.get(`/api/marketing/meta-search/report?from=${ci}&to=${ci}`).expect(403);
    const rep = (await sa.get(`/api/marketing/meta-search/report?from=${ci}&to=${ci}&propertyId=${B}`).expect(200)).body;
    const g = rep.rows.find((x: { channel: string }) => x.channel === 'GOOGLE_HOTEL_ADS');
    expect(g).toMatchObject({ bookings: 1, roomNights: 2, revenue: '2000000', cost: '300000', costRatioPct: 15, clicks: 50, conversionPct: 2 });
    // ROI tiếp thị tách riêng nguồn meta-search
    const roi = (await ctx.http().get(`/api/marketing/roi?from=${ci}&to=${ci}&propertyId=${B}`).expect(200)).body;
    expect(JSON.stringify(roi)).toContain('Meta-search');
  });

  it('P111: quy tắc thuế theo bộ phận: mát-xa chịu TTĐB 30%, VAT trên giá đã có TTĐB; hoá đơn và giảm trừ theo đúng tỷ lệ; quy tắc không sửa', async () => {
    const ac = client(ctx.app, await login(ctx.app, 'h29.ac', PW));
    const fo = client(ctx.app, await login(ctx.app, 'h29.fo', PW));
    const bd = await bdOf(B);
    const body = { propertyId: B, department: 'SPA', effectiveFrom: bd, scMode: 'PROPERTY', vatBp: 800, vatBase: 'TAX_ON_SERVICE_CHARGE', exciseBp: 3000, exciseBase: 'TAX_ON_SERVICE_CHARGE', note: 'Mát-xa chịu TTĐB 30% (Luật 66/2025/QH15)' };
    await fo.post('/api/accounting/tax-rules').send(body).expect(403);
    await ac.post('/api/accounting/tax-rules').send({ ...body, effectiveFrom: addDays(bd, -1) }).expect(400); // không áp ngược ngày đã chạy
    await ac.post('/api/accounting/tax-rules').send({ ...body, department: 'GIFT_VOUCHER' }).expect(400);
    const rule = (await ac.post('/api/accounting/tax-rules').send(body).expect(201)).body;
    await ac.post('/api/accounting/tax-rules').send(body).expect(409);
    const pv = (await ac.get(`/api/accounting/tax-rules/preview?propertyId=${B}&department=SPA&gross=1474200`).expect(200)).body;
    expect(pv.split).toMatchObject({ net: '1000000', serviceCharge: '50000', excise: '315000', vat: '109200' });
    await expect(ctx.prisma.chargeTaxRule.update({ where: { id: rule.id }, data: { exciseBp: 1000 } })).rejects.toThrow(/TAX_RULE_IMMUTABLE/);

    const f = await ctx.prisma.folio.create({ data: { propertyId: B, label: 'Spa H29' } });
    await ctx.http().post(`/api/folios/${f.id}/charges`).send({ department: 'SPA', gross: '1474200', description: 'Mát-xa 60 phút' }).expect(201);
    await ctx.http().post(`/api/folios/${f.id}/charges`).send({ department: 'FB_FOOD', gross: '1134000', description: 'Đồ ăn' }).expect(201);
    const lines = await ctx.prisma.folioLine.findMany({ where: { folioId: f.id }, orderBy: { createdAt: 'asc' } });
    expect(lines[0]).toMatchObject({ net: 1_000_000n, serviceCharge: 50_000n, excise: 315_000n, exciseBp: 3000, vat: 109_200n, taxRuleId: rule.id });
    expect(lines[1]).toMatchObject({ excise: 0n, taxRuleId: null }); // bộ phận khác: như cũ
    // giảm trừ một phần: các phần thuế giảm theo tỷ lệ, cộng lại đúng số giảm
    const rb = (await ctx.http().post(`/api/folio-lines/${lines[0].id}/rebate`).send({ reason: 'Khách không hài lòng phần sau', amount: '474200' }).expect(201)).body;
    const rbl = await ctx.prisma.folioLine.findUniqueOrThrow({ where: { id: rb.id } });
    expect(rbl.net + rbl.serviceCharge + rbl.excise + rbl.levy + rbl.vat).toBe(-474_200n);
    expect(rbl.excise).toBeLessThan(0n);
    // tổng folio trả đủ các phần: có TTĐB thì cộng lại vẫn đúng gross
    const { totals: tt } = (await ctx.http().get(`/api/folios/${f.id}`).expect(200)).body;
    expect(tt.excise).toBe(String(lines[0].excise + rbl.excise));
    expect(tt.levy).toBe('0');
    expect(BigInt(tt.net) + BigInt(tt.serviceCharge) + BigInt(tt.excise) + BigInt(tt.levy) + BigInt(tt.vat)).toBe(BigInt(tt.gross));
    // hai báo cáo doanh thu có cột TTĐB: cộng các cột vẫn đúng Tổng
    const rd = fromDbDate(lines[0].businessDate);
    for (const k of ['daily-revenue', 'tax-summary']) {
      const rep = (await ac.get(`/api/reports/${k}?propertyId=${B}&from=${rd}&to=${rd}`).expect(200)).body;
      expect(rep.columns.map((c: { key: string }) => c.key)).toEqual(expect.arrayContaining(['excise', 'levy']));
      expect(BigInt(rep.totals.excise)).toBe(lines[0].excise + rbl.excise);
      const sumOf = (r: Record<string, string>) => ['net', 'sc', 'excise', 'levy', 'vat'].reduce((a, x) => a + BigInt(r[x]), 0n);
      expect(sumOf(rep.totals)).toBe(BigInt(rep.totals.gross));
      for (const r of rep.rows.filter((x: { net: string | null }) => x.net !== null)) expect(sumOf(r)).toBe(BigInt(r.gross));
    }
    await ctx.http().post(`/api/folios/${f.id}/payments`).send({ method: 'CASH', amount: String(1_474_200 - 474_200 + 1_134_000) }).expect(201);
    await ctx.http().post(`/api/folios/${f.id}/close`).expect(201);
    // hoá đơn: TTĐB nằm trong giá chưa thuế của dòng spa, VAT 8% trên giá đó
    const inv = (await ctx.http().post(`/api/folios/${f.id}/einvoice`).send({ buyerType: 'CONSUMER' }).expect(201)).body;
    const spa = inv.lines.filter((l: { name: string }) => /Spa/.test(l.name));
    expect(spa).toHaveLength(1);
    expect(BigInt(spa[0].net)).toBe(lines[0].net + lines[0].excise + rbl.net + rbl.excise);
    expect(spa[0].vatBp).toBe(800);
    expect(inv.lines.reduce((a: bigint, l: { amount: string }) => a + BigInt(l.amount), 0n)).toBe(2_134_000n);
    // dừng quy tắc: phát sinh sau đó tính như cũ
    await ac.post(`/api/accounting/tax-rules/${rule.id}/retire`).send({}).expect(201);
    const f2 = await ctx.prisma.folio.create({ data: { propertyId: B, label: 'Spa H29 sau' } });
    await ctx.http().post(`/api/folios/${f2.id}/charges`).send({ department: 'SPA', gross: '567000', description: 'Spa' }).expect(201);
    expect(await ctx.prisma.folioLine.findFirstOrThrow({ where: { folioId: f2.id } })).toMatchObject({ excise: 0n, taxRuleId: null });
  });

  it('P112: nhận lại khách cũ khi đặt lại (điện thoại, email kèm họ tên), không gộp nhầm email đại lý; sở thích, dị ứng dùng chung toàn chuỗi; hồ sơ hợp nhất', async () => {
    const fo = client(ctx.app, await login(ctx.app, 'h29.fo', PW));
    const fnb = client(ctx.app, await login(ctx.app, 'h29.fnb', PW));
    const fnbL = client(ctx.app, await login(ctx.app, 'h29.fnbl', PW));
    const a = ctx.http();
    const bd = await bdOf(B);
    const rooms = await ctx.prisma.room.findMany({ where: { propertyId: B, isActive: true, roomType: { isSellable: true }, kind: { not: 'WHOLE_VILLA' } }, orderBy: { number: 'desc' }, take: 4 });
    const book = (guest: Record<string, string>, i: number, ci = addDays(bd, 30 + i * 3)) =>
      a.post('/api/reservations').send({ propertyId: B, guest, checkIn: ci, checkOut: addDays(ci, 1), rooms: [{ roomId: rooms[i % rooms.length].id }] }).expect(201).then((r) => r.body);

    const r1 = await book({ fullName: 'Nguyễn Văn Hùng H29', phone: '0912 345 678' }, 0);
    const g1 = (await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: r1.id } })).guestId;
    const gr = await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g1 } });
    expect(gr).toMatchObject({ phoneE164: '+84912345678', nameKey: 'h29 hung nguyen van' });
    // cùng số (viết khác), họ tên không dấu: dùng lại hồ sơ cũ
    const r2 = await book({ fullName: 'NGUYEN VAN HUNG H29', phone: '+84912345678', email: 'Hung.H29@Example.com' }, 1);
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: r2.id } })).guestId).toBe(g1);
    expect((await ctx.prisma.guest.findUniqueOrThrow({ where: { id: g1 } })).email).toBe('Hung.H29@Example.com'); // điền ô trống
    expect(await ctx.prisma.auditLog.count({ where: { action: 'guest.auto_match', entityId: g1 } })).toBeGreaterThanOrEqual(1);
    // email đại lý dùng cho nhiều khách: tên khác thì không gộp
    const r3 = await book({ fullName: 'Trần Thị Mai H29', email: 'booking@daily-h29.vn' }, 2);
    const r4 = await book({ fullName: 'Lê Quốc Bảo H29', email: 'booking@daily-h29.vn' }, 3);
    const [g3, g4] = await Promise.all([r3, r4].map(async (r) => (await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: r.id } })).guestId));
    expect(g3).not.toBe(g4);
    const dups = (await a.get('/api/guests/duplicates').expect(200)).body;
    expect(dups.some((c: { reasons: string[]; guests: { id: string }[] }) => c.reasons.includes('EMAIL') && c.guests.some((x) => x.id === g3))).toBe(true);

    // sở thích có cấu trúc: lễ tân ghi, nhà hàng cùng cơ sở ghi được, nhà hàng cơ sở khác không thấy khách này
    const p1 = (await fo.post(`/api/guests/${g1}/preferences`).send({ category: 'ALLERGY', value: 'Đậu phộng', note: 'Nặng, mang thuốc theo' }).expect(201)).body;
    await fo.post(`/api/guests/${g1}/preferences`).send({ category: 'ALLERGY', value: 'đậu phộng' }).expect(409);
    await fnb.post(`/api/guests/${g1}/preferences`).send({ category: 'DIET', value: 'Không ăn thịt bò' }).expect(201);
    await fnbL.post(`/api/guests/${g1}/preferences`).send({ category: 'DIET', value: 'Ít đường' }).expect(404);
    await fo.post(`/api/guests/${g1}/preferences`).send({ category: 'MOOD', value: 'x' }).expect(400);
    await expect(ctx.prisma.guestPreference.update({ where: { id: p1.id }, data: { value: 'Hải sản' } })).rejects.toThrow(/GUEST_PREFERENCE_IMMUTABLE/);
    const fd = (await fo.get(`/api/reservations/${r2.id}/overview`).expect(200)).body;
    expect(fd.guest.history.allergies.map((x: { value: string }) => x.value)).toEqual(['Đậu phộng']);
    expect(fd.guest.history.preferences.map((x: { value: string }) => x.value)).toEqual(['Không ăn thịt bò']);

    // spa vãng lai cùng số điện thoại, họ tên: lịch gắn vào hồ sơ
    const spaU = client(ctx.app, await login(ctx.app, 'h29.spa', PW));
    const cat = (await spaU.get(`/api/properties/${S}/spa/catalog`).expect(200)).body;
    const d = addDays(vnToday(), 2);
    const appt = (await spaU.post(`/api/properties/${S}/spa/appointments`).send({ serviceId: cat.services[0].id, startsAt: `${d}T14:00:00+07:00`, guestName: 'Nguyễn Văn Hùng H29', guestPhone: '0912345678' }).expect(201)).body;
    expect((await ctx.prisma.spaAppointment.findUniqueOrThrow({ where: { id: appt.id } })).guestId).toBe(g1);

    // hồ sơ hợp nhất: giá trị trọn đời thuần gồm nhà hàng ghi vào phòng
    const walk = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: B, isActive: true, roomType: { isSellable: true }, kind: { not: 'WHOLE_VILLA' }, id: { notIn: rooms.map((x) => x.id) } }, orderBy: { number: 'asc' } });
    await ctx.prisma.room.update({ where: { id: walk.id }, data: { hkStatus: 'CLEAN' } });
    const w = (await a.post('/api/reservations').send({ propertyId: B, guest: { fullName: 'Nguyen Van Hung H29', phone: '912345678' }, checkIn: bd, checkOut: addDays(bd, 1), walkIn: true, rooms: [{ roomId: walk.id, ratePerNight: '1000000' }] }).expect(201)).body;
    expect((await ctx.prisma.reservation.findUniqueOrThrow({ where: { id: w.id } })).guestId).toBe(g1);
    const folio = await ctx.prisma.folio.findFirstOrThrow({ where: { reservationId: w.id } });
    await a.post(`/api/folios/${folio.id}/charges`).send({ department: 'FB_FOOD', gross: '1134000', description: 'Ăn tối' }).expect(201);
    const gp = (await fo.get(`/api/guests/${g1}/golden`).expect(200)).body;
    expect(gp).toMatchObject({ stays: 1 });
    expect(BigInt(gp.ltv.fnb)).toBe(1_000_000n);
    expect(gp.allergies[0]).toMatchObject({ value: 'Đậu phộng' });
    await fnb.get(`/api/guests/${g1}/golden`).expect(403);

    // gộp hồ sơ: sở thích và lịch spa đi theo hồ sơ giữ lại
    await fo.post(`/api/guests/${g4}/preferences`).send({ category: 'PILLOW', value: 'Gối cứng' }).expect(201);
    await a.post(`/api/guests/${g1}/merge`).send({ fromIds: [g4], reason: 'Thử gộp H29' }).expect(201);
    expect((await fo.get(`/api/guests/${g1}/preferences`).expect(200)).body.map((x: { value: string }) => x.value).sort()).toEqual(['Gối cứng', 'Không ăn thịt bò', 'Đậu phộng'].sort());

    // xoá (đánh dấu) cần quyền; dị ứng ghi nhật ký nhạy cảm
    await fo.post(`/api/guests/${g1}/preferences/${p1.id}/remove`).send({ reason: 'Khách báo nhầm' }).expect(200);
    await fo.post(`/api/guests/${g1}/preferences/${p1.id}/remove`).send({}).expect(409);
    expect(await ctx.prisma.auditLog.count({ where: { action: { in: ['guest.pref_add', 'guest.pref_remove'] }, entityId: g1, sensitive: true } })).toBeGreaterThanOrEqual(2);

    // hạng gợi ý theo ngưỡng (biến môi trường), áp dụng chỉ nâng hạng
    process.env.GUEST_TIER_RULES = 'VIP1:1:500000,VIP2:50:900000000,VIP3:99:9000000000';
    try {
      const g2 = (await fo.get(`/api/guests/${g1}/golden`).expect(200)).body;
      expect(g2.suggestedTier).toBe('VIP1');
      await fnb.post(`/api/guests/${g1}/apply-tier`).expect(403);
      expect((await fo.post(`/api/guests/${g1}/apply-tier`).expect(200)).body.vip).toBe('VIP1');
      await fo.post(`/api/guests/${g1}/apply-tier`).expect(409);
    } finally {
      delete process.env.GUEST_TIER_RULES;
    }
  });
});
