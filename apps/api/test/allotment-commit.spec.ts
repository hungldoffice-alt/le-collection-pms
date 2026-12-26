import { addDays, type IsoDate } from '@lc/shared';
import { defaultVatBpOn } from '../src/common/vat-default';
import { client, login, makeApp, room } from './helpers';

process.env.ECONTRACT_GUARD = 'off';

/** Quỹ phòng đại lý: cam kết sản lượng, mua đứt theo giá mùa, chốt kỳ sang công nợ, chặn bán thẳng lấn phòng đang giữ */
describe('Quỹ phòng: allotment, mua đứt, cam kết', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let sales: ReturnType<typeof client>;
  let fo: ReturnType<typeof client>;
  let acc: ReturnType<typeof client>;
  let mgr: ReturnType<typeof client>;
  const P = 'LE_GARDEN';
  const PW = 'MatKhau@123';
  let gdn: string; // 4 phòng
  let bgl: string;
  let agent: string;
  let bd0: IsoDate;
  let m1: IsoDate; // ngày đầu của tháng đầy đủ kế tiếp
  let m2: IsoDate; // ngày đầu tháng sau nữa

  const setBd = (d: string) => ctx.prisma.property.update({ where: { id: P }, data: { businessDate: new Date(`${d}T00:00:00Z`) } });
  const contract = async (body: Record<string, unknown>) =>
    (await sales.post(`/api/properties/${P}/contracts`).send({ agentId: agent, rateType: 'NET', validFrom: m1, validTo: addDays(m2, 20), cutoffDays: 7, rates: [{ roomTypeId: gdn, rate: '1000000' }], ...body }).expect(201)).body.id as string;
  const nextMonth = (d: IsoDate) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 1)).toISOString().slice(0, 10) as IsoDate;

  beforeAll(async () => {
    ctx = await makeApp();
    for (const [username, role] of [['kd.quy', 'SALES'], ['lt.quy', 'FRONT_OFFICE'], ['kt.quy', 'ACCOUNTANT'], ['ql.quy', 'MANAGER']]) await ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId: P }] }).expect(201);
    [sales, fo, acc, mgr] = await Promise.all(['kd.quy', 'lt.quy', 'kt.quy', 'ql.quy'].map(async (n) => client(ctx.app, await login(ctx.app, n, PW))));
    gdn = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: P, code: 'GDN' } })).id;
    bgl = (await ctx.prisma.roomType.findFirstOrThrow({ where: { propertyId: P, code: 'BGL' } })).id;
    bd0 = (await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate.toISOString().slice(0, 10) as IsoDate;
    m1 = nextMonth(bd0);
    m2 = nextMonth(m1);
    agent = (await sales.post('/api/sales/agents').send({ code: 'QUYPHONG', name: 'Lữ hành Quỹ Phòng', kind: 'TO', paymentTermDays: 15 }).expect(201)).body.id;
  });
  afterEach(() => setBd(bd0));
  afterAll(async () => ctx.app.close());

  it('hợp đồng cam kết bắt buộc có tỷ lệ; loại khác không được có', async () => {
    const base = { agentId: agent, rateType: 'NET', validFrom: m1, validTo: m2, rates: [{ roomTypeId: gdn, rate: '1000000' }] };
    await sales.post(`/api/properties/${P}/contracts`).send({ ...base, code: 'QP-X1', allotmentKind: 'COMMIT' }).expect(400);
    await sales.post(`/api/properties/${P}/contracts`).send({ ...base, code: 'QP-X2', allotmentKind: 'SOFT', commitPct: 80 }).expect(400);
  });

  let commit: string;
  it('cam kết: đặt theo thứ trong tuần, nhả theo cut-off, chốt tháng thiếu cam kết sang công nợ, huỷ rồi chốt lại', async () => {
    commit = await contract({ code: 'QP-COMMIT', allotmentKind: 'COMMIT', commitPct: 80, penaltyPct: 50, validTo: addDays(m2, 5) });
    // 10 đêm đầu tháng × 2 phòng, trong đó thứ Bảy 1 phòng
    const to = addDays(m1, 9);
    await sales.put(`/api/contracts/${commit}/allotments`).send({ roomTypeId: gdn, from: m1, to, rooms: 1 }).expect(200);
    const wk = await sales.put(`/api/contracts/${commit}/allotments`).send({ roomTypeId: gdn, from: m1, to, rooms: 2, weekdays: [1, 2, 3, 4, 5, 7] }).expect(200);
    const sat = 10 - wk.body.nights;
    expect(sat).toBeGreaterThanOrEqual(1);
    const contracted = 20 - sat;
    // Bớt phòng đã cam kết: chỉ quản lý, có lý do
    await sales.put(`/api/contracts/${commit}/allotments`).send({ roomTypeId: gdn, from: m1, to: m1, rooms: 0 }).expect(403);
    await mgr.put(`/api/contracts/${commit}/allotments`).send({ roomTypeId: gdn, from: m1, to: m1, rooms: 0 }).expect(400);

    const g1 = await room(ctx.prisma, P, 'G01');
    await fo.post(`/api/contracts/${commit}/reservations`).send({ guest: { fullName: 'Khách Cam Kết' }, checkIn: m1, checkOut: addDays(m1, 5), roomIds: [g1.id] }).expect(201);
    const used = 5;
    const guaranteed = Math.ceil(contracted * 0.8);
    const amount = (guaranteed - used) * 500_000;

    const perf = (await sales.get(`/api/properties/${P}/allotment-performance?from=${m1}&to=${m2}`).expect(200)).body;
    expect(perf.rows.find((r: { contractId: string }) => r.contractId === commit)).toMatchObject({ kind: 'COMMIT', contracted, picked: used, guaranteed, shortfall: guaranteed - used, amount: String(amount) });
    expect(perf.due).toEqual([]);

    // Qua cut-off: phòng tự nhả cho kênh công khai như giữ mềm
    await setBd(addDays(m1, -3));
    const cells = (await sales.get(`/api/contracts/${commit}/allotments?from=${m1}&to=${addDays(m1, 3)}`).expect(200)).body.cells;
    expect(cells.every((c: { released: boolean; outstanding: number }) => c.released && c.outstanding === 0)).toBe(true);

    const period = m1.slice(0, 7);
    const url = `/api/contracts/${commit}/allotment-settlements`;
    await acc.post(url).send({ period, expectedAmount: String(amount) }).expect(409).expect((r) => expect(r.body.code).toBe('ALLOTMENT_PERIOD_OPEN'));
    // Hợp đồng hết hạn, job tự tắt: vẫn chốt được kỳ đã qua
    await setBd(addDays(m2, 10));
    await sales.post(`/api/properties/${P}/allotments/release`).expect(200).expect((r) => expect(r.body.expiredContracts).toContain('QP-COMMIT'));
    expect((await acc.get(`/api/properties/${P}/allotment-performance?from=${m2}&to=${addDays(m2, 5)}`).expect(200)).body.due).toMatchObject([{ code: 'QP-COMMIT', period, amount: String(amount) }]);
    await sales.post(url).send({ period, expectedAmount: String(amount) }).expect(403);
    await acc.post(url).send({ period, expectedAmount: '1' }).expect(409).expect((r) => expect(r.body.code).toBe('ALLOTMENT_AMOUNT_CHANGED'));
    await acc.post(url).send({ period, expectedAmount: String(amount) }).expect(409).expect((r) => expect(r.body.code).toBe('ALLOTMENT_BUYER_INFO'));
    await sales.patch(`/api/sales/agents/${agent}`).send({ taxCode: '0312345678', address: '1 Lê Lợi, TP.HCM' }).expect(200);
    const s = (await acc.post(url).send({ period, expectedAmount: String(amount) }).expect(201)).body;
    expect(s).toMatchObject({ contractedNights: contracted, guaranteedNights: guaranteed, pickedNights: used, amount: String(amount) });
    await acc.post(url).send({ period, expectedAmount: String(amount) }).expect(409).expect((r) => expect(r.body.code).toBe('ALLOTMENT_SETTLED'));

    const inv = await ctx.prisma.arInvoice.findFirstOrThrow({ where: { invoiceNo: s.arInvoiceNo } });
    expect(inv).toMatchObject({ agentId: agent, amount: BigInt(amount), status: 'OPEN' });
    const line = await ctx.prisma.folioLine.findFirstOrThrow({ where: { folioId: s.folioId } });
    expect(line).toMatchObject({ department: 'ROOM_UNUSED', revenueAccount: '5113', gross: BigInt(amount), serviceCharge: 0n, quantity: guaranteed - used });
    // Thuế suất theo ngày cuối kỳ, không theo ngày bấm chốt
    const vatBp = defaultVatBpOn((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).defaultVatBp, new Date(`${addDays(m2, -1)}T00:00:00Z`));
    expect(line.vatBp).toBe(vatBp);
    expect(line.net + line.vat).toBe(BigInt(amount));
    expect(line.vat).toBe(BigInt(Math.round((amount * vatBp) / (10000 + vatBp))));
    expect(await ctx.prisma.folio.findUniqueOrThrow({ where: { id: s.folioId } })).toMatchObject({ status: 'CLOSED', closedAt: expect.any(Date) }); // vào danh sách chờ xuất hoá đơn điện tử
    expect((await acc.get(`/api/folios/${s.folioId}/einvoice-preview`).expect(200)).body).toMatchObject({ total: String(amount), excluded: '0', suggestedBuyer: { buyerType: 'BUSINESS', buyerTaxCode: '0312345678' } });

    // Điều khoản khoá sau khi chốt; biên bản không sửa, không xoá được
    await mgr.patch(`/api/contracts/${commit}`).send({ commitPct: 50, reason: 'Đối tác xin giảm cam kết' }).expect(409);
    await expect(ctx.prisma.allotmentSettlement.update({ where: { id: s.id }, data: { amount: 1n } })).rejects.toThrow(/APPEND_ONLY/);
    await expect(ctx.prisma.allotmentSettlement.delete({ where: { id: s.id } })).rejects.toThrow(/APPEND_ONLY/);

    await acc.post(`${url}/${s.id}/void`).send({ reason: 'Đối tác bổ sung danh sách khách' }).expect(200);
    expect((await ctx.prisma.arInvoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe('VOID');
    const lines = await ctx.prisma.folioLine.aggregate({ where: { folioId: s.folioId }, _sum: { gross: true } });
    const pays = await ctx.prisma.payment.aggregate({ where: { folioId: s.folioId }, _sum: { amount: true } });
    expect([lines._sum.gross, pays._sum.amount]).toEqual([0n, 0n]);
    await acc.post(`${url}/${s.id}/void`).send({ reason: 'Đối tác bổ sung danh sách khách' }).expect(409);
    const again = (await acc.post(url).send({ period, expectedAmount: String(amount) }).expect(201)).body;
    expect(again.arInvoiceNo).not.toBe(s.arInvoiceNo);
    const view = (await acc.get(url).expect(200)).body;
    expect(view.periods.find((p: { period: string }) => p.period === period)).toMatchObject({ state: 'SETTLED', settled: { id: again.id } });
    expect(view.voided).toHaveLength(1);

    // Đã xuất hoá đơn điện tử: điều chỉnh giảm về 0 trước rồi mới huỷ chốt được
    await ctx.prisma.companyProfile.upsert({ where: { id: 'company' }, create: { id: 'company', name: 'CÔNG TY THỬ', taxCode: '1702345678', address: 'Phú Quốc' }, update: {} });
    await ctx.prisma.eInvoiceSeries.upsert({ where: { propertyId: P }, create: { propertyId: P, suffix: 'GD', provider: 'DEMO' }, update: { provider: 'DEMO', isActive: true } });
    const { suggestedBuyer } = (await acc.get(`/api/folios/${again.folioId}/einvoice-preview`).expect(200)).body;
    const ei = (await acc.post(`/api/folios/${again.folioId}/einvoice`).send(suggestedBuyer).expect(201)).body;
    expect(ei).toMatchObject({ status: 'ISSUED', buyerTaxCode: '0312345678', total: String(amount) });
    expect((await acc.get(url).expect(200)).body.periods.find((p: { period: string }) => p.period === period).einvoice).toMatchObject({ status: 'ISSUED', number: ei.number });
    await acc.post(`${url}/${again.id}/void`).send({ reason: 'Đối tác bổ sung danh sách khách' }).expect(409).expect((r) => expect(r.body.code).toBe('ALLOTMENT_INVOICED'));
    await acc.post(`/api/einvoices/${ei.id}/adjust`).send({ reason: 'Huỷ quyết toán quỹ phòng', lines: [{ name: 'Điều chỉnh giảm', unitPrice: String(1n - line.net), quantity: 1, vatBp }] }).expect(201);
    await acc.post(`${url}/${again.id}/void`).send({ reason: 'Đối tác bổ sung danh sách khách' }).expect(200);
  });

  it('mua đứt: bảng kê theo giá mùa; ngừng hợp đồng chỉ quản lý, đêm sau ngày ngừng không tính tiền', async () => {
    const id = await contract({ code: 'QP-HARD', allotmentKind: 'HARD', rates: [{ roomTypeId: bgl, rate: '2000000' }] });
    await sales.put(`/api/contracts/${id}/seasons`).send({ seasons: [{ roomTypeId: bgl, name: 'Lễ', startDate: addDays(m1, 1), endDate: addDays(m1, 1), rate: '3000000' }] }).expect(200);
    await sales.put(`/api/contracts/${id}/allotments`).send({ roomTypeId: bgl, from: m1, to: addDays(m1, 9), rooms: 1 }).expect(200);
    await setBd(addDays(m1, 3));
    const st = (await acc.get(`/api/contracts/${id}/hard-block-statement?from=${m1}&to=${addDays(m1, 3)}`).expect(200)).body;
    expect(st).toMatchObject({ unusedNights: 3, total: '7000000' });
    await sales.put(`/api/contracts/${id}/allotments`).send({ roomTypeId: bgl, from: m1, to: addDays(m1, 9), rooms: 1 }).expect(409); // đêm đã qua

    await sales.patch(`/api/contracts/${id}`).send({ isActive: false, reason: 'Đối tác xin thôi' }).expect(403);
    await mgr.patch(`/api/contracts/${id}`).send({ isActive: false }).expect(400);
    await mgr.patch(`/api/contracts/${id}`).send({ isActive: false, reason: 'Hai bên thanh lý hợp đồng' }).expect(200);
    await setBd(addDays(m2, 1));
    const p = (await acc.get(`/api/contracts/${id}/allotment-settlements`).expect(200)).body.periods;
    expect(p).toMatchObject([{ period: m1.slice(0, 7), to: addDays(m1, 2), contracted: 3, amount: '7000000', state: 'DUE' }]);
    // Đối tác chưa đủ điều kiện công nợ thì không ghi nửa chừng
    await ctx.prisma.salesAgent.update({ where: { id: agent }, data: { creditLimit: 1n } });
    await acc.post(`/api/contracts/${id}/allotment-settlements`).send({ period: m1.slice(0, 7), expectedAmount: '7000000' }).expect(409);
    await ctx.prisma.salesAgent.update({ where: { id: agent }, data: { creditLimit: null } });
    expect(await ctx.prisma.allotmentSettlement.count({ where: { contractId: id } })).toBe(0);
  });

  it('không giữ quá phòng trống; bán thẳng lấn phòng đang giữ bị chặn, quản lý duyệt có lý do', async () => {
    const d = addDays(m2, 8);
    const out = addDays(d, 1);
    const [g1, g2, g3, g4] = await Promise.all(['G01', 'G02', 'G03', 'G04'].map((n) => room(ctx.prisma, P, n)));
    const book = (c: typeof fo, roomIds: string[], extra = {}) => c.post('/api/reservations').send({ propertyId: P, guest: { fullName: 'Khách lẻ' }, checkIn: d, checkOut: out, rooms: roomIds.map((roomId) => ({ roomId })), ...extra });
    await book(fo, [g1.id]).expect(201);
    const id = await contract({ code: 'QP-SOFT' });
    const url = `/api/contracts/${id}/allotments`;
    await sales.put(url).send({ roomTypeId: gdn, from: d, to: d, rooms: 4 }).expect(409); // 1 phòng đã bán lẻ
    await sales.put(url).send({ roomTypeId: gdn, from: d, to: d, rooms: 2 }).expect(200);

    const check = async (rooms: number) => (await fo.get(`/api/properties/${P}/restriction-check?roomTypeId=${gdn}&checkIn=${d}&checkOut=${out}&rooms=${rooms}`).expect(200)).body.warnings;
    expect(await check(1)).toEqual([]); // 3 trống, giữ 2: còn bán được 1
    expect(await check(2)).toMatchObject([{ code: 'HELD', date: d }]);
    await book(fo, [g2.id, g3.id]).expect(409);
    await book(fo, [g2.id]).expect(201);
    await book(fo, [g3.id]).expect(409);
    await book(mgr, [g3.id]).expect(400);
    await book(mgr, [g3.id], { restrictionOverrideReason: 'Đối tác đồng ý nhường 1 phòng' }).expect(201);
    // Đối tác vẫn đặt được phần còn lại qua hợp đồng
    await fo.post(`/api/contracts/${id}/reservations`).send({ guest: { fullName: 'Khách đối tác' }, checkIn: d, checkOut: out, roomIds: [g4.id] }).expect(201);
  });
});
