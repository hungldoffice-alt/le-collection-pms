import { addDays, fromDbDate } from '@lc/shared';
import { GuestRequestSlaService } from '../src/concierge/sla.service';
import { client, login, makeApp } from './helpers';

const L = 'LE_LODGE';
const B = 'LE_BOUTIQUE';
const G = 'LE_GARDEN';
const PW = 'MatKhau@123';
const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

type Wh = { id: string; code: string; propertyId: string };

/** Gia cố đợt 30 (Phase 113–116): ngân sách bộ phận, đội xe, chấm điểm nhà cung cấp + 3 báo giá, QR theo lượt ở + hạn tiếp nhận */
describe('Gia cố đợt 30', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let whs: Wh[];
  const prevRoomQr = process.env.CONCIERGE_ROOM_QR;
  const bdOf = async (p: string) => fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: p } })).businessDate);
  const wh = (code: string) => whs.find((w) => w.code === code)!;
  const as = async (username: string) => client(ctx.app, await login(ctx.app, username, PW));

  beforeAll(async () => {
    delete process.env.CONCIERGE_ROOM_QR;
    ctx = await makeApp();
    const u = (username: string, role: string, propertyId: string | null) => ctx.http().post('/api/users').send({ username, fullName: username, password: PW, roles: [{ role, propertyId }] }).expect(201);
    await u('h30.ac', 'ACCOUNTANT', null);
    await u('h30.fnb', 'FNB', L);
    await u('h30.fo', 'FRONT_OFFICE', L);
    await u('h30.gm', 'MANAGER', L);
    await u('h30.fnbg', 'FNB', G);
    await u('h30.fog', 'FRONT_OFFICE', G);
    await u('h30.gmg', 'MANAGER', G);
    await u('h30.mgb', 'MANAGER', B);
    await u('h30.fob', 'FRONT_OFFICE', B);
    await u('h30.hkb', 'HOUSEKEEPING', B);
    whs = (await ctx.http().get('/api/warehouses').expect(200)).body;
  });
  afterAll(async () => {
    if (prevRoomQr === undefined) delete process.env.CONCIERGE_ROOM_QR;
    else process.env.CONCIERGE_ROOM_QR = prevRoomQr;
    await ctx.app.close();
  });

  it('P113: ngân sách tháng của bộ phận; yêu cầu vượt chờ ban giám đốc duyệt vượt; duyệt lại kiểm lại; đơn mua chỉ kiểm phần vượt giá trị đã duyệt', async () => {
    const ac = await as('h30.ac');
    const fnb = await as('h30.fnb');
    const fo = await as('h30.fo');
    const gm = await as('h30.gm');
    const bd = await bdOf(L);
    const month = `${bd.slice(0, 7)}-01`;
    const item = (await ctx.http().post('/api/stock-items').send({ code: 'H30-THIT', name: 'Thịt bò H30', unit: 'kg', group: 'FOOD', inventoryAccount: '152' }).expect(201)).body.id as string;
    const sup = (await ctx.http().post('/api/accounting/suppliers').send({ code: 'NCC-H30-B', name: 'NCC ngân sách H30' }).expect(201)).body.id as string;

    // đặt ngân sách: chỉ kế toán / quản lý, kỳ phải bắt đầu đầu tháng
    await fo.put('/api/budgets').send({ propertyId: L, department: 'FB', periodKind: 'MONTH', periodStart: month, amount: '10000000' }).expect(403);
    await ac.put('/api/budgets').send({ propertyId: L, department: 'FB', periodKind: 'MONTH', periodStart: `${bd.slice(0, 7)}-15`, amount: '10000000' }).expect(400);
    await ac.put('/api/budgets').send({ propertyId: L, department: 'BEP', periodKind: 'MONTH', periodStart: month, amount: '10000000' }).expect(400);
    await ac.put('/api/budgets').send({ propertyId: L, department: 'FB', periodKind: 'MONTH', periodStart: month, amount: '10000000' }).expect(200);
    const fbRow = async () => (await ac.get(`/api/budgets?propertyId=${L}`).expect(200)).body.rows.find((r: { department: string }) => r.department === 'FB');
    const base0 = (await fbRow()).month;
    const used0 = BigInt(base0.actual) + BigInt(base0.committed);
    const E = used0 + 10_000_000n;
    await ac.put('/api/budgets').send({ propertyId: L, department: 'FB', periodKind: 'MONTH', periodStart: month, amount: E.toString(), note: 'Ngân sách bếp tháng' }).expect(200);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'budget.update', propertyId: L } })).toBe(1);
    await fo.get(`/api/budgets?propertyId=${L}`).expect(403);

    // bộ phận phải trong danh sách
    await fnb.post('/api/purchase-requests').send({ propertyId: L, department: 'BEP', lines: [{ itemId: item, qty: '1', estPrice: '200000' }] }).expect(400);
    const pr = async (qty: number, by = fnb) => (await by.post('/api/purchase-requests').send({ propertyId: L, department: 'FB', lines: [{ itemId: item, qty: String(qty), estPrice: '200000' }] }).expect(201)).body;
    const pr1 = await pr(20); // 4.000.000
    const pr2 = await pr(35); // 7.000.000
    expect(pr1).toMatchObject({ status: 'SUBMITTED', estTotal: '4000000' });
    expect(pr2.status).toBe('SUBMITTED');
    // xem trước: còn 10 triệu
    expect((await fnb.get(`/api/budgets/preview?propertyId=${L}&department=FB&amount=9000000`).expect(200)).body).toMatchObject({ configured: true, ok: true });

    await gm.post(`/api/purchase-requests/${pr1.id}/decide`).send({ decision: 'APPROVE' }).expect(201);
    // duyệt PR2 lúc này: còn 6 triệu, cần 7 triệu → chuyển chờ duyệt vượt, không duyệt thường được nữa
    const d2 = (await gm.post(`/api/purchase-requests/${pr2.id}/decide`).send({ decision: 'APPROVE' }).expect(201)).body;
    expect(d2.status).toBe('BUDGET_OVERRIDE_REQUIRED');
    expect(d2.budgetCheck).toMatchObject({ ok: false, needed: '7000000' });
    expect((await gm.post(`/api/purchase-requests/${pr2.id}/decide`).send({ decision: 'APPROVE' }).expect(409)).body.code).toBe('BUDGET_OVERRIDE_REQUIRED');
    // lập mới vượt ngay từ đầu
    const pr3 = await pr(40); // 8.000.000 > 6.000.000
    expect(pr3.status).toBe('BUDGET_OVERRIDE_REQUIRED');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'purchase_request.budget_hold', propertyId: L } })).toBe(2);
    expect((await fnb.get(`/api/budgets/preview?propertyId=${L}&department=FB&amount=7000000`).expect(200)).body).toMatchObject({ ok: false });

    let row = await fbRow();
    expect(row.month).toMatchObject({ amount: E.toString(), available: '6000000' });
    expect((await ac.get(`/api/budgets?propertyId=${L}`).expect(200)).body.heldRequests).toBe(2);

    // duyệt vượt: chỉ ban giám đốc (FIN.BUDGET.OVERRIDE), ghi lý do, không tự duyệt yêu cầu của mình
    await fnb.post(`/api/purchase-requests/${pr2.id}/budget-override`).send({ decision: 'APPROVE', reason: 'Cuối tuần có tiệc cưới 200 khách' }).expect(403);
    await gm.post(`/api/purchase-requests/${pr2.id}/budget-override`).send({ decision: 'APPROVE', reason: 'gấp' }).expect(400);
    const o2 = (await gm.post(`/api/purchase-requests/${pr2.id}/budget-override`).send({ decision: 'APPROVE', reason: 'Cuối tuần có tiệc cưới 200 khách' }).expect(200)).body;
    expect(o2).toMatchObject({ status: 'APPROVED', budgetOverrideBy: 'h30.gm', budgetOverrideReason: 'Cuối tuần có tiệc cưới 200 khách' });
    await gm.post(`/api/purchase-requests/${pr2.id}/budget-override`).send({ decision: 'APPROVE', reason: 'Cuối tuần có tiệc cưới 200 khách' }).expect(409);
    expect((await gm.post(`/api/purchase-requests/${pr3.id}/budget-override`).send({ decision: 'REJECT', reason: 'Dời sang tháng sau theo kế hoạch' }).expect(200)).body.status).toBe('REJECTED');
    const pr4 = await pr(15, gm);
    expect(pr4.status).toBe('BUDGET_OVERRIDE_REQUIRED');
    expect((await gm.post(`/api/purchase-requests/${pr4.id}/budget-override`).send({ decision: 'APPROVE', reason: 'Tự duyệt cho nhanh nhé' }).expect(403)).body.message).toMatch(/Không tự duyệt/);
    expect((await gm.post(`/api/purchase-requests/${pr4.id}/cancel`).expect(201)).body.status).toBe('CANCELLED');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'purchase_request.budget_override', propertyId: L, sensitive: true } })).toBe(1);

    row = await fbRow();
    expect(row.month).toMatchObject({ committed: (BigInt(base0.committed) + 11_000_000n).toString(), available: '-1000000', usedPct: 110 });
    expect(row.month.detail.approvedRequests).toBe((BigInt(base0.detail.approvedRequests) + 11_000_000n).toString());

    // đơn mua từ yêu cầu đã duyệt: chỉ kiểm phần vượt giá trị yêu cầu
    const lodge = wh('LODGE-MAIN');
    const po2 = (await ac.post('/api/purchase-orders').send({ supplierId: sup, warehouseId: lodge.id, requestId: pr2.id, lines: [{ itemId: item, qty: '35', unitPrice: '200000' }] }).expect(201)).body;
    expect(po2.budgetOverrideReason).toBeNull();
    const over = { supplierId: sup, warehouseId: lodge.id, requestId: pr1.id, lines: [{ itemId: item, qty: '20', unitPrice: '225000' }] };
    const r409 = (await ac.post('/api/purchase-orders').send(over).expect(409)).body;
    expect(r409).toMatchObject({ code: 'BUDGET_OVERRIDE_REQUIRED', budget: { ok: false, needed: '500000' } });
    await gm.post('/api/purchase-orders').send({ ...over, budgetOverrideReason: 'gấp' }).expect(409);
    const po1 = (await gm.post('/api/purchase-orders').send({ ...over, budgetOverrideReason: 'Giá thịt bò tăng theo thị trường' }).expect(201)).body;
    expect(po1.budgetOverrideReason).toBe('Giá thịt bò tăng theo thị trường');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'purchase_order.budget_override', entityId: po1.id, sensitive: true } })).toBe(1);
    // đơn mua không qua yêu cầu: kiểm cả đơn theo bộ phận của kho nhận
    expect((await ac.post('/api/purchase-orders').send({ supplierId: sup, warehouseId: lodge.id, lines: [{ itemId: item, qty: '5', unitPrice: '200000' }] }).expect(409)).body.code).toBe('BUDGET_OVERRIDE_REQUIRED');

    // cam kết chuyển từ yêu cầu sang đơn: 4,5 + 7 triệu đơn mở
    row = await fbRow();
    expect(row.month.detail.openOrders).toBe((BigInt(base0.detail.openOrders) + 11_500_000n).toString());
    expect(row.month.detail.approvedRequests).toBe(base0.detail.approvedRequests);
  });

  it('P115: đơn từ 20 triệu cần 3 báo giá, không chọn giá thấp nhất phải ghi lý do; chống chia nhỏ đơn; ngoại lệ một nguồn do quản trị duyệt; trả hàng lỗi; chấm điểm nhà cung cấp', async () => {
    const ac = await as('h30.ac');
    const fnb = await as('h30.fnbg');
    const fo = await as('h30.fog');
    const gm = await as('h30.gmg');
    const admin = ctx.http();
    const bd = await bdOf(G);
    const garden = wh('GARDEN-MAIN');
    expect(garden).toBeTruthy();
    const item = (await admin.post('/api/stock-items').send({ code: 'H30-RUOU', name: 'Rượu vang H30', unit: 'chai', group: 'BEVERAGE', inventoryAccount: '156' }).expect(201)).body.id as string;
    const sup = async (code: string) => (await admin.post('/api/accounting/suppliers').send({ code, name: `NCC ${code}` }).expect(201)).body.id as string;
    const [s1, s2, s3, s4, sp, sc] = [await sup('NCC-H30-1'), await sup('NCC-H30-2'), await sup('NCC-H30-3'), await sup('NCC-H30-4'), await sup('NCC-H30-SP'), await sup('NCC-H30-SC')];

    const pr = (await fnb.post('/api/purchase-requests').send({ propertyId: G, department: 'FB', lines: [{ itemId: item, qty: '100', estPrice: '250000' }] }).expect(201)).body;
    expect(pr.status).toBe('SUBMITTED'); // chưa đặt ngân sách: không chặn
    await gm.post(`/api/purchase-requests/${pr.id}/decide`).send({ decision: 'APPROVE' }).expect(201);

    // báo giá: kế toán / quản lý ghi; mỗi nhà cung cấp một báo giá còn hiệu lực
    await fo.post(`/api/purchase-requests/${pr.id}/quotes`).send({ supplierId: s1, total: '24000000' }).expect(403);
    const q1 = (await ac.post(`/api/purchase-requests/${pr.id}/quotes`).send({ supplierId: s1, total: '24000000', reference: 'BG-01', validUntil: addDays(bd, 10) }).expect(201)).body;
    await ac.post(`/api/purchase-requests/${pr.id}/quotes`).send({ supplierId: s2, total: '25500000', validUntil: addDays(bd, -1) }).expect(400);
    const q2 = (await ac.post(`/api/purchase-requests/${pr.id}/quotes`).send({ supplierId: s2, total: '25500000' }).expect(201)).body;
    await ac.post(`/api/purchase-requests/${pr.id}/quotes`).send({ supplierId: s2, total: '25000000' }).expect(409);
    await expect(ctx.prisma.purchaseQuote.update({ where: { id: q1.id }, data: { total: 1n } })).rejects.toThrow(/QUOTE_IMMUTABLE/);
    await expect(ctx.prisma.purchaseQuote.delete({ where: { id: q1.id } })).rejects.toThrow(/QUOTE_IMMUTABLE/);

    const po = (s: string, unitPrice: string, extra: object = {}) => ({ supplierId: s, warehouseId: garden.id, requestId: pr.id, lines: [{ itemId: item, qty: '100', unitPrice }], ...extra });
    const e1 = (await ac.post('/api/purchase-orders').send(po(s1, '240000')).expect(409)).body;
    expect(e1).toMatchObject({ code: 'RFQ_REQUIRED', quoteCount: 2, threshold: '20000000' });
    await ac.post(`/api/purchase-requests/${pr.id}/quotes`).send({ supplierId: s3, total: '23000000' }).expect(201);
    expect((await ac.post('/api/purchase-orders').send(po(s4, '200000')).expect(409)).body.code).toBe('RFQ_SUPPLIER_NOT_QUOTED');
    expect((await ac.post('/api/purchase-orders').send(po(s1, '245000')).expect(409)).body.code).toBe('RFQ_ORDER_ABOVE_QUOTE');
    expect((await ac.post('/api/purchase-orders').send(po(s1, '240000', { rfqJustification: 'ngắn' })).expect(409)).body.code).toBe('RFQ_JUSTIFICATION_REQUIRED');
    const ok = (await ac.post('/api/purchase-orders').send(po(s1, '240000', { rfqJustification: 'NCC 3 giao chậm 5 ngày, cần hàng cho tiệc', expectedDate: bd })).expect(201)).body;
    expect(ok).toMatchObject({ rfqQuoteCount: 3, rfqJustification: 'NCC 3 giao chậm 5 ngày, cần hàng cho tiệc', soleSourceExceptionId: null });
    const detail = (await ac.get(`/api/purchase-requests/${pr.id}`).expect(200)).body;
    expect(detail.quotes.map((q: { total: string }) => q.total)).toEqual(['23000000', '24000000', '25500000']);
    // rút báo giá: một lần
    expect((await ac.post(`/api/purchase-quotes/${q2.id}/withdraw`).expect(200)).body).toMatchObject({ withdrawn: true });
    await ac.post(`/api/purchase-quotes/${q2.id}/withdraw`).expect(409);

    // nhận hàng: trả lại hàng lỗi phải ghi lý do, kết quả kiểm không sửa được
    const okLine = ok.lines[0].id as string;
    await ac.post(`/api/purchase-orders/${ok.id}/receive`).send({ lines: [{ poLineId: okLine, qty: '90', rejectedQty: '10' }] }).expect(400);
    const rcv = (await ac.post(`/api/purchase-orders/${ok.id}/receive`).send({ lines: [{ poLineId: okLine, qty: '90', rejectedQty: '10', rejectNote: '10 chai vỡ nút' }] }).expect(201)).body;
    expect(rcv.order.status).toBe('PARTIAL');
    expect(rcv.doc).toBeTruthy();
    const chk = await ctx.prisma.poReceiptCheck.findFirstOrThrow({ where: { orderId: ok.id } });
    expect({ acc: chk.qtyAccepted.toString(), rej: chk.qtyRejected.toString(), onTime: chk.onTime, doc: chk.stockDocId }).toEqual({ acc: '90', rej: '10', onTime: true, doc: rcv.doc.id });
    await expect(ctx.prisma.poReceiptCheck.update({ where: { id: chk.id }, data: { rejectNote: 'sửa' } })).rejects.toThrow(/RECEIPT_CHECK_IMMUTABLE/);

    // chống chia nhỏ: hai đơn 15 triệu cùng nhà cung cấp trong 7 ngày, không qua báo giá
    const direct = (amount: string, extra: object = {}) => ({ supplierId: sp, warehouseId: garden.id, lines: [{ itemId: item, qty: '100', unitPrice: amount }], ...extra });
    await ac.post('/api/purchase-orders').send(direct('150000')).expect(201);
    const split = (await ac.post('/api/purchase-orders').send(direct('150000')).expect(409)).body;
    expect(split).toMatchObject({ code: 'RFQ_REQUIRED', windowTotal: '15000000' });

    // ngoại lệ một nguồn: kế toán đề nghị, chỉ quản trị hệ thống duyệt, dùng một lần, huỷ đơn thì dùng lại
    await ac.post('/api/sole-source-exceptions').send({ propertyId: G, supplierId: sp, maxAmount: '16000000', reason: 'Độc quyền' }).expect(400);
    await fo.post('/api/sole-source-exceptions').send({ propertyId: G, supplierId: sp, maxAmount: '16000000', reason: 'Nhà phân phối độc quyền rượu vang này tại Phú Quốc' }).expect(403);
    const ex = (await ac.post('/api/sole-source-exceptions').send({ propertyId: G, supplierId: sp, maxAmount: '16000000', reason: 'Nhà phân phối độc quyền rượu vang này tại Phú Quốc' }).expect(201)).body;
    expect(ex.status).toBe('PENDING');
    expect((await ac.post('/api/purchase-orders').send(direct('150000', { soleSourceExceptionId: ex.id })).expect(409)).body.code).toBe('SOLE_SOURCE_NOT_APPROVED');
    await ac.post(`/api/sole-source-exceptions/${ex.id}/decide`).send({ decision: 'APPROVE' }).expect(403);
    await gm.post(`/api/sole-source-exceptions/${ex.id}/decide`).send({ decision: 'APPROVE' }).expect(403);
    expect((await admin.post(`/api/sole-source-exceptions/${ex.id}/decide`).send({ decision: 'APPROVE', note: 'Đã xem hợp đồng phân phối' }).expect(200)).body).toMatchObject({ status: 'APPROVED', decidedBy: 'admin' });
    await admin.post(`/api/sole-source-exceptions/${ex.id}/decide`).send({ decision: 'APPROVE' }).expect(409);
    expect((await ac.post('/api/purchase-orders').send(direct('170000', { soleSourceExceptionId: ex.id })).expect(409)).body.code).toBe('SOLE_SOURCE_LIMIT');
    const viaEx = (await ac.post('/api/purchase-orders').send(direct('150000', { soleSourceExceptionId: ex.id })).expect(201)).body;
    expect(viaEx).toMatchObject({ soleSourceExceptionId: ex.id, rfqQuoteCount: null });
    expect((await ctx.prisma.soleSourceException.findUniqueOrThrow({ where: { id: ex.id } })).status).toBe('USED');
    expect((await ac.post('/api/purchase-orders').send(direct('150000', { soleSourceExceptionId: ex.id })).expect(409)).body.code).toBe('SOLE_SOURCE_NOT_APPROVED');
    await ac.post(`/api/purchase-orders/${viaEx.id}/cancel`).expect(201);
    expect((await ctx.prisma.soleSourceException.findUniqueOrThrow({ where: { id: ex.id } })).status).toBe('APPROVED');
    await expect(ctx.prisma.soleSourceException.update({ where: { id: ex.id }, data: { maxAmount: 99_000_000n } })).rejects.toThrow(/SOLE_SOURCE_IMMUTABLE/);
    const list = (await ac.get(`/api/sole-source-exceptions?propertyId=${G}`).expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === ex.id).orders).toHaveLength(1);

    // điểm nhà cung cấp: đúng hẹn 2/3, không lỗi 2/3, chưa có hoá đơn → 67 điểm, dưới 70 là kém
    const scPo = async (expectedDate: string) => (await ac.post('/api/purchase-orders').send({ supplierId: sc, warehouseId: garden.id, expectedDate, lines: [{ itemId: item, qty: '4', unitPrice: '250000' }] }).expect(201)).body;
    const a = await scPo(bd);
    const b = await scPo(addDays(bd, -1));
    const c = await scPo(bd);
    await ac.post(`/api/purchase-orders/${a.id}/receive`).send({ lines: [{ poLineId: a.lines[0].id, qty: '4' }] }).expect(201);
    await ac.post(`/api/purchase-orders/${b.id}/receive`).send({ lines: [{ poLineId: b.lines[0].id, qty: '4' }] }).expect(201);
    // chỉ trả lại, không nhận gì: không lập phiếu nhập, đơn vẫn chờ giao bù
    const rej = (await ac.post(`/api/purchase-orders/${c.id}/receive`).send({ lines: [{ poLineId: c.lines[0].id, qty: '0', rejectedQty: '4', rejectNote: 'Sai niên vụ' }] }).expect(201)).body;
    expect(rej.doc).toBeNull();
    expect(rej.order.status).toBe('OPEN');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'purchase_order.reject_goods', propertyId: G } })).toBe(2);

    await fo.get(`/api/suppliers/scorecard?propertyId=${G}`).expect(403);
    const card = (await ac.get(`/api/suppliers/scorecard?propertyId=${G}`).expect(200)).body;
    expect(card).toMatchObject({ threshold: 70, minReceipts: 3, rfq: { threshold: '20000000', minQuotes: 3, splitWindowDays: 7 } });
    const scRow = card.rows.find((r: { code: string }) => r.code === 'NCC-H30-SC');
    expect(scRow).toMatchObject({ receipts: 3, deliveries: 3, onTime: 2, qualityPass: 2, invoices: 0, rejectedQty: '4', score: 67, underperforming: true, enoughData: true, priceStabilityPct: null });
    expect(card.rows.find((r: { code: string }) => r.code === 'NCC-H30-1')).toMatchObject({ receipts: 1, score: null, enoughData: false, underperforming: false });
    expect(card.rows[0].code).toBe('NCC-H30-SC'); // kém nhất lên đầu
  });

  it('P114: hoàn tất đưa đón phải nhập công tơ mét; đối chiếu tuyến chuẩn; km không có chuyến; nhiên liệu đầy bình đến đầy bình vượt định mức thì cảnh báo; nhật ký không sửa', async () => {
    const mg = await as('h30.mgb');
    const fo = await as('h30.fob');
    const day = vnToday();
    await fo.post(`/api/properties/${B}/vehicles`).send({ code: 'XE-H30', name: 'Ford Transit H30', seats: 7, fuelBaselineL100: '10' }).expect(403);
    const van = (await mg.post(`/api/properties/${B}/vehicles`).send({ code: 'XE-H30', name: 'Ford Transit H30', seats: 7, fuelBaselineL100: '10' }).expect(201)).body;
    expect(van).toMatchObject({ trackOdometer: true });
    const rented = (await mg.post(`/api/properties/${B}/vehicles`).send({ code: 'XE-THUE', name: 'Xe thuê ngoài', seats: 4, trackOdometer: false }).expect(201)).body;
    await fo.put(`/api/properties/${B}/fleet/routes`).send({ code: 'AIRPORT', name: 'Sân bay Phú Quốc', expectedKm: '40' }).expect(403);
    await mg.put(`/api/properties/${B}/fleet/routes`).send({ code: 'AIRPORT', name: 'Sân bay Phú Quốc', expectedKm: '40' }).expect(200);

    const job = async (hour: string, vehicleId: string) =>
      (await fo.post(`/api/properties/${B}/transfers`).send({ direction: 'PICKUP', location: 'AIRPORT', place: 'Sân bay Phú Quốc', guestName: `Khách xe ${hour}`, passengerCount: 2, scheduledAt: `${day}T${hour}:00+07:00`, vehicleId }).expect(201)).body;
    const j1 = await job('08:00', van.id);
    expect((await fo.post(`/api/transfers/${j1.id}/status`).send({ status: 'DONE' }).expect(400)).body.code).toBe('ODOMETER_REQUIRED');
    expect((await fo.post(`/api/transfers/${j1.id}/status`).send({ status: 'DONE', odometerStart: 5042, odometerEnd: 5000 }).expect(409)).body.code).toBe('ODOMETER_ORDER');
    await fo.post(`/api/transfers/${j1.id}/status`).send({ status: 'DONE', odometerStart: 5000, odometerEnd: 5042 }).expect(200);
    const t1 = await ctx.prisma.vehicleTrip.findUniqueOrThrow({ where: { transferJobId: j1.id } });
    expect(t1).toMatchObject({ purpose: 'TRANSFER', distanceKm: 42, gapKm: 0, overBaseline: false });
    expect(Number(t1.expectedKm)).toBe(40);
    // xe thuê ngoài không ghi công tơ
    const j0 = await job('09:00', rented.id);
    await fo.post(`/api/transfers/${j0.id}/status`).send({ status: 'DONE' }).expect(200);
    expect(await ctx.prisma.vehicleTrip.count({ where: { transferJobId: j0.id } })).toBe(0);

    // chuyến hậu cần: không lùi công tơ; cách chuyến trước 8 km là km không có chuyến
    const trip = (body: object) => fo.post(`/api/properties/${B}/fleet/trips`).send({ vehicleId: van.id, ...body });
    await trip({ purpose: 'TRANSFER', odometerStart: 5042, odometerEnd: 5050 }).expect(400);
    expect((await trip({ purpose: 'LOGISTICS', odometerStart: 5030, odometerEnd: 5060 }).expect(409)).body.code).toBe('ODOMETER_BACKWARDS');
    expect((await trip({ purpose: 'LOGISTICS', odometerStart: 5050, odometerEnd: 5600 }).expect(409)).body.code).toBe('TRIP_TOO_LONG');
    const lg = (await trip({ purpose: 'LOGISTICS', stops: 'Chợ Dương Đông, kho nước', odometerStart: 5050, odometerEnd: 5080 }).expect(201)).body;
    expect(lg).toMatchObject({ distanceKm: 30, gapKm: 8, check: { gapFlag: true } });
    // chuyến dài hơn tuyến chuẩn 25% (ngưỡng 15%)
    const j2 = await job('12:00', van.id);
    await fo.post(`/api/transfers/${j2.id}/status`).send({ status: 'DONE', odometerStart: 5080, odometerEnd: 5130 }).expect(200);
    const t2 = await ctx.prisma.vehicleTrip.findUniqueOrThrow({ where: { transferJobId: j2.id } });
    expect(t2).toMatchObject({ distanceKm: 50, overBaseline: true });

    // nhiên liệu: 40 lít đầy bình ở 5010, 18 lít đầy bình ở 5160 → 12 L/100 km, định mức 10 → +20% (ngưỡng 12%)
    const fuel = (body: object) => fo.post(`/api/properties/${B}/fleet/fuel`).send({ vehicleId: van.id, ...body });
    const f1 = (await fuel({ odometer: 5010, liters: '40', amount: '920000' }).expect(201)).body;
    expect(f1).toMatchObject({ segment: null, flagged: false });
    const f2 = (await fuel({ odometer: 5160, liters: '18', amount: '414000', station: 'Petrolimex Dương Đông' }).expect(201)).body;
    expect(f2).toMatchObject({ segment: { km: 150, liters: 18, l100: 12 }, baseline: 10, variancePct: 20, flagged: true });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'fleet.fuel_variance', propertyId: B } })).toBe(1);
    expect((await fuel({ odometer: 5100, liters: '5', amount: '115000' }).expect(409)).body.code).toBe('ODOMETER_BACKWARDS');

    // huỷ: chỉ quản lý, chỉ chuyến gần nhất, có lý do; nhật ký không sửa, không xoá
    await fo.post(`/api/fleet/trips/${t2.id}/void`).send({ reason: 'Ghi nhầm công tơ cuối' }).expect(403);
    await mg.post(`/api/fleet/trips/${lg.id}/void`).send({ reason: 'Ghi nhầm công tơ cuối' }).expect(409);
    await mg.post(`/api/fleet/trips/${t2.id}/void`).send({ reason: 'ngắn' }).expect(400);
    await mg.post(`/api/fleet/trips/${t2.id}/void`).send({ reason: 'Ghi nhầm công tơ cuối' }).expect(200);
    await mg.post(`/api/fleet/trips/${t2.id}/void`).send({ reason: 'Ghi nhầm công tơ cuối' }).expect(409);
    await expect(ctx.prisma.vehicleTrip.update({ where: { id: t1.id }, data: { distanceKm: 1 } })).rejects.toThrow(/FLEET_LOG_IMMUTABLE/);
    await expect(ctx.prisma.vehicleTrip.delete({ where: { id: t1.id } })).rejects.toThrow(/FLEET_LOG_IMMUTABLE/);
    await expect(ctx.prisma.vehicleFuelLog.update({ where: { id: f1.id }, data: { liters: 1 } })).rejects.toThrow(/FLEET_LOG_IMMUTABLE/);

    const rep = (await mg.get(`/api/properties/${B}/fleet/report?from=${addDays(day, -1)}&to=${addDays(day, 1)}`).expect(200)).body;
    const r = rep.rows.find((x: { code: string }) => x.code === 'XE-H30');
    expect(r).toMatchObject({ trips: 2, km: 72, gapKm: 8, gapTrips: 1, overBaselineTrips: 0, fills: 2, liters: 58, amount: '1334000', l100: 12, flagged: true, flaggedSegments: 1, lastOdometer: 5080 });
    expect(rep.rows.find((x: { code: string }) => x.code === 'XE-THUE')).toMatchObject({ trips: 0, trackOdometer: false });
    const trips = (await fo.get(`/api/properties/${B}/fleet/trips?from=${addDays(day, -1)}&to=${addDays(day, 1)}`).expect(200)).body;
    expect(trips).toHaveLength(3);
  });

  it('P116: QR theo lượt ở cấp khi nhận phòng, thu hồi khi đổi phòng / cấp lại / trả phòng; QR in sẵn trong phòng tắt mặc định; quá 15 phút chưa ai nhận thì báo quản lý trực một lần', async () => {
    const fo = await as('h30.fob');
    const mg = await as('h30.mgb');
    const hk = await as('h30.hkb');
    const bd = await bdOf(B);
    const freeRoom = async (not: string[] = []) => {
      const r = await ctx.prisma.room.findFirstOrThrow({ where: { propertyId: B, isActive: true, id: { notIn: not }, kind: { not: 'WHOLE_VILLA' }, roomType: { isSellable: true }, nights: { none: { night: { gte: new Date(bd + 'T00:00:00Z'), lt: new Date(addDays(bd, 2) + 'T00:00:00Z') } } } }, orderBy: { number: 'desc' } });
      await ctx.prisma.room.update({ where: { id: r.id }, data: { hkStatus: 'CLEAN' } });
      return r;
    };
    const r0 = await freeRoom();
    const res = (await ctx.http().post('/api/reservations').send({ propertyId: B, guest: { fullName: 'Khách QR H30' }, checkIn: bd, checkOut: addDays(bd, 2), rooms: [{ roomId: r0.id, ratePerNight: '1000000' }] }).expect(201)).body as { id: string; folios: { id: string }[]; rooms: { id: string; roomId: string }[] };
    // chưa nhận phòng: chưa có QR
    expect((await fo.get(`/api/reservations/${res.id}/stay-passes`).expect(200)).body.passes).toHaveLength(0);
    await fo.post(`/api/reservations/${res.id}/check-in`).send({}).expect(201);
    await hk.get(`/api/reservations/${res.id}/stay-passes`).expect(403);
    let passes = (await fo.get(`/api/reservations/${res.id}/stay-passes`).expect(200)).body.passes as { id: string; token: string | null; room: string; revokedAt: string | null; revokeReason: string | null; path: string | null }[];
    expect(passes).toHaveLength(1);
    const p1 = passes[0];
    expect(p1.token).toMatch(/^[0-9a-f]{32}$/);
    expect(p1).toMatchObject({ room: r0.number, path: `/stay/${p1.token}` });

    // trang khách: QR lượt ở dùng được; QR in sẵn trong phòng trả 404 có mã để trang báo khách
    const v = (await ctx.anon().get(`/api/concierge/${p1.token}`).expect(200)).body;
    expect(v).toMatchObject({ active: true, room: { number: r0.number }, stay: { checkIn: bd } });
    expect(JSON.stringify(v)).not.toContain('Khách QR H30');
    const legacy = (await ctx.anon().get(`/api/concierge/${r0.qrToken}`).expect(404)).body;
    expect(legacy.code).toBe('ROOM_QR_DISABLED');

    // yêu cầu: hạn tiếp nhận 15 phút
    const req = (await ctx.anon().post(`/api/concierge/${p1.token}/requests`).send({ preset: 'TOWELS', message: '2 khăn lớn' }).expect(201)).body;
    const row = await ctx.prisma.guestRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(row.stayPassId).toBe(p1.id);
    expect(Math.abs(row.slaDueAt.getTime() - row.createdAt.getTime() - 15 * 60_000)).toBeLessThan(5_000);
    let board = (await fo.get(`/api/properties/${B}/guest-requests`).expect(200)).body;
    expect(board.items.find((x: { id: string }) => x.id === req.id).sla).toBe('ON_TIME');
    expect(board.summary.overdue).toBe(0);

    // quá hạn, chưa ai bấm "Đã nhận": báo quản lý trực của cơ sở (không phải quản lý cơ sở khác, không phải quản trị)
    await ctx.prisma.guestRequest.update({ where: { id: req.id }, data: { slaDueAt: new Date(Date.now() - 60_000) } });
    board = (await fo.get(`/api/properties/${B}/guest-requests`).expect(200)).body;
    expect(board.items.find((x: { id: string }) => x.id === req.id).sla).toBe('OVERDUE');
    expect(board.summary.overdue).toBe(1);
    await fo.post('/api/guest-requests/sla/scan').expect(403);
    expect((await mg.post('/api/guest-requests/sla/scan').expect(200)).body).toMatchObject({ escalated: 1 });
    expect((await ctx.app.get(GuestRequestSlaService).scan()).escalated).toBe(0);
    const esc = await ctx.prisma.guestRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(esc.escalatedAt).toBeTruthy();
    expect(esc.escalatedTo).toEqual(['h30.mgb']);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'guest_request.sla_breach', propertyId: B } })).toBe(1);
    await fo.post(`/api/guest-requests/${req.id}/status`).send({ status: 'ACKNOWLEDGED' }).expect(200);
    const sla = (await fo.get(`/api/properties/${B}/guest-requests/sla?from=${vnToday()}&to=${vnToday()}`).expect(200)).body;
    expect(sla.totals).toMatchObject({ total: 1, missed: 1, met: 0, escalated: 1, metPct: 0 });
    expect(sla.kinds[0]).toMatchObject({ slaMinutes: 15, total: 1, missed: 1 });

    // đổi phòng: QR phòng cũ hết hiệu lực ngay, phòng mới có QR mới
    const target = await freeRoom([r0.id]);
    await fo.post(`/api/reservations/${res.id}/move-room`).send({ reservationRoomId: res.rooms[0].id, roomId: target.id, reason: 'Khách đổi phòng' }).expect(201);
    await ctx.anon().get(`/api/concierge/${p1.token}`).expect(404);
    passes = (await fo.get(`/api/reservations/${res.id}/stay-passes`).expect(200)).body.passes;
    const p2 = passes.find((p) => !p.revokedAt)!;
    expect(p2).toMatchObject({ room: target.number });
    expect(passes.find((p) => p.id === p1.id)).toMatchObject({ token: null, revokeReason: 'move_room' });
    expect((await ctx.anon().get(`/api/concierge/${p2.token}`).expect(200)).body.room.number).toBe(target.number);

    // cấp lại (khách làm mất phiếu): QR cũ hết hiệu lực
    await hk.post(`/api/reservations/${res.id}/stay-passes/reissue`).expect(403);
    passes = (await fo.post(`/api/reservations/${res.id}/stay-passes/reissue`).expect(200)).body.passes;
    const p3 = passes.find((p) => !p.revokedAt)!;
    expect(p3.token).not.toBe(p2.token);
    expect(passes.find((p) => p.id === p2.id)).toMatchObject({ revokeReason: 'reissue' });
    await ctx.anon().get(`/api/concierge/${p2.token}`).expect(404);

    // CSDL: không sửa mã, không xoá, mỗi phòng một QR hiệu lực
    await expect(ctx.prisma.stayPass.update({ where: { id: p3.id }, data: { token: 'f'.repeat(32) } })).rejects.toThrow(/STAY_PASS_IMMUTABLE/);
    await expect(ctx.prisma.stayPass.delete({ where: { id: p3.id } })).rejects.toThrow(/STAY_PASS_IMMUTABLE/);
    await expect(ctx.prisma.stayPass.create({ data: { propertyId: B, reservationId: res.id, roomId: target.id, token: 'e'.repeat(32) } })).rejects.toThrow();

    // trả phòng: thu hồi hết
    const bal = BigInt((await fo.get(`/api/folios/${res.folios[0].id}`).expect(200)).body.totals.balance);
    if (bal > 0n) await ctx.http().post(`/api/folios/${res.folios[0].id}/payments`).send({ method: 'CASH', amount: bal.toString() }).expect(201);
    await fo.post(`/api/reservations/${res.id}/check-out`).send({ waiveRoomNightReason: 'Kiểm thử, khách đi sớm' }).expect(201);
    expect(await ctx.prisma.stayPass.count({ where: { reservationId: res.id, revokedAt: null } })).toBe(0);
    await ctx.anon().get(`/api/concierge/${p3.token}`).expect(404);
    await ctx.anon().post(`/api/concierge/${p3.token}/requests`).send({ preset: 'TOWELS' }).expect(404);
  });
});
