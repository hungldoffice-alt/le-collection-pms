import { addDays, fromDbDate } from '@lc/shared';
import { buildLines } from '../src/einvoice/build';
import { EInvoiceService } from '../src/einvoice/einvoice.service';
import { LicensesService } from '../src/licenses/licenses.service';
import { client, login, makeApp } from './helpers';

const B = 'LE_BOUTIQUE';
const P = 'LE_LODGE';

/** Gia cố đợt 25 (Phase 93–96): nhóm thuế + lưu XML hoá đơn điện tử, GOP trước/sau phân bổ, tài sản số, hoá đơn mua từ 5 triệu, gói đối chiếu thuế */
describe('Gia cố đợt 25', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  const PW = 'MatKhau@123';

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'h25.ac', fullName: 'h25.ac', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: null }] }).expect(201);
    await ctx.http().post('/api/users').send({ username: 'h25.fo', fullName: 'h25.fo', password: PW, roles: [{ role: 'FRONT_OFFICE', propertyId: P }] }).expect(201);
    await ctx.http().put('/api/company').send({ name: 'Công ty TNHH Le Collection (thử nghiệm)', taxCode: '1702000000', address: 'Phú Quốc, An Giang' }).expect(200);
  });
  afterAll(async () => ctx.app.close());

  async function walkIn(lines: { department: string; gross: string }[]) {
    const f = await ctx.prisma.folio.create({ data: { propertyId: B, label: 'Nhà hàng H25' } });
    let total = 0n;
    for (const l of lines) {
      await ctx.http().post(`/api/folios/${f.id}/charges`).send({ ...l, description: l.department }).expect(201);
      total += BigInt(l.gross);
    }
    await ctx.http().post(`/api/folios/${f.id}/payments`).send({ method: 'CASH', amount: String(total) }).expect(201);
    await ctx.http().post(`/api/folios/${f.id}/close`).expect(201);
    return f.id;
  }

  it('P93: mỗi dòng một nhóm thuế, không trộn thuế suất; lưu XML đã gửi kèm sha256, không sửa được', async () => {
    const fid = await walkIn([{ department: 'FB_FOOD', gross: '1134000' }, { department: 'FB_ALCOHOL', gross: '1155000' }, { department: 'SPA', gross: '567000' }]);
    const inv = (await ctx.http().post(`/api/folios/${fid}/einvoice`).send({ buyerType: 'CONSUMER' }).expect(201)).body;
    const cats = Object.fromEntries(inv.lines.map((l: { name: string; taxCategory: string; vatBp: number }) => [l.name, [l.taxCategory, l.vatBp]]));
    expect(cats['Đồ ăn']).toEqual(['FNB_STANDARD', 800]);
    expect(cats['Đồ uống có cồn']).toEqual(['ALCOHOL_EXCISE', 1000]);
    expect(cats['Spa, trị liệu'][0]).toBe('SPA_WELLNESS');
    expect(inv.lines.filter((l: { taxCategory: string }) => l.taxCategory === 'SERVICE_CHARGE').length).toBeGreaterThan(0);
    expect(inv.submittedAt).toBeTruthy();
    expect(inv.cqtReceivedAt).toBeTruthy();
    const xml = (await ctx.http().get(`/api/einvoices/${inv.id}/xml`).expect(200)).body;
    expect(xml).toHaveLength(1);
    expect(xml[0].sha256).toBe(inv.xmlSha256);
    expect(xml[0].xml).toContain(inv.lookupCode);
    await expect(ctx.prisma.eInvoiceXmlArchive.update({ where: { id: xml[0].id }, data: { xml: '<x/>' } })).rejects.toThrow(/EINVOICE_XML_ARCHIVE_IMMUTABLE/);
    await expect(ctx.prisma.eInvoiceXmlArchive.delete({ where: { id: xml[0].id } })).rejects.toThrow(/EINVOICE_XML_ARCHIVE_IMMUTABLE/);
    // dòng có thuế lệch thuế suất (gộp 8% và 10% thành một dòng) bị từ chối
    const bad = { department: 'FB_FOOD', revenueAccount: '5113', description: 'x', type: 'CHARGE', quantity: 1, net: 1_000_000n, serviceCharge: 0n, vat: 100_000n, gross: 1_100_000n, vatBp: 800, serviceChargeBp: 0 };
    expect(() => buildLines([bad])).toThrow(/không khớp thuế suất/);
  });

  it('P93: hoá đơn chưa có mã quá hạn trong ngày được cảnh báo một lần', async () => {
    const svc = ctx.app.get(EInvoiceService);
    const now = new Date();
    const late = await ctx.prisma.eInvoice.create({ data: { propertyId: B, kind: 'ORIGINAL', status: 'FAILED', template: '1', symbol: 'C99MHH', lookupCode: `H25LATE${Date.now()}`, provider: 'VNPT', buyerType: 'CONSUMER', paymentMethod: 'TM', net: 100000n, vat: 8000n, total: 108000n, error: 'Mất kết nối', createdAt: new Date(now.getTime() - 5 * 60_000) } });
    const list = (await ctx.http().get(`/api/properties/${B}/einvoices/late`).expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === late.id)?.sla).toMatch(/FAILED|MISSED_DAY/);
    expect(await svc.alertLate(now)).toBeGreaterThanOrEqual(1);
    expect((await ctx.prisma.eInvoice.findUniqueOrThrow({ where: { id: late.id } })).alertedAt).toBeTruthy();
    const again = await svc.alertLate(now);
    expect((await ctx.prisma.eInvoice.findUniqueOrThrow({ where: { id: late.id } })).alertedAt?.getTime()).toBe(now.getTime());
    expect(again).toBe(0);
  });

  it('P94: GOP trước phân bổ và lợi nhuận sau phân bổ đặt cạnh nhau', async () => {
    const a = ctx.http();
    await a.post('/api/accounting/entries').send({ voucherType: 'PC', postingDate: '2033-03-05', description: 'Lương văn phòng công ty', lines: [{ accountCode: '6421', debit: '9000000' }, { accountCode: '1111', credit: '9000000' }] }).expect(201);
    const rule = (await a.post('/api/allocation-rules').send({ code: 'H25-PB', name: 'Văn phòng công ty', account: '6421', basis: 'FIXED', targets: [P, 'LE_JARDIN'], shares: [{ propertyId: P, percent: 70 }, { propertyId: 'LE_JARDIN', percent: 30 }] }).expect(201)).body;
    await a.post(`/api/allocation-rules/${rule.id}/run`).send({ period: '2033-03' }).expect(201);
    const pnl = (await a.get('/api/reports/chain-pnl?from=2033-03-01&to=2033-03-31').expect(200)).body;
    const lodge = pnl.rows.find((r: { line: string }) => /Lodge/i.test(r.line));
    expect(lodge).toMatchObject({ fixed: '0', alloc: '6300000' });
    expect(BigInt(lodge.afterAlloc)).toBe(BigInt(lodge.gop) - 6_300_000n);
    const corp = pnl.rows.find((r: { line: string }) => /Chi phí chung công ty/.test(r.line));
    expect(corp).toMatchObject({ fixed: '9000000', alloc: '-9000000' });
    expect(pnl.totals.alloc).toBe('0');
    expect(pnl.columns.map((c: { key: string }) => c.key)).toEqual(expect.arrayContaining(['gop', 'alloc', 'afterAlloc', 'netProfit']));
  });

  it('P95: tài sản số báo ở mốc 45 / 15 ngày; chi phí gia hạn 12 tháng', async () => {
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) as Parameters<typeof addDays>[0];
    const a = ctx.http();
    const ssl = (await a.post(`/api/properties/${P}/compliance-documents`).send({ kind: 'SSL_CERT', name: 'SSL lecollection.vn', expiryDate: addDays(today, 40), renewalCost: '1500000', ownerRole: 'ADMIN' }).expect(201)).body;
    expect(ssl).toMatchObject({ renewalLeadDays: 45, renewalCost: '1500000', ownerRole: 'ADMIN' });
    const dom = (await a.post(`/api/properties/${P}/compliance-documents`).send({ kind: 'DOMAIN_NAME', name: 'lecollection.vn', expiryDate: addDays(today, 10), renewalCost: '750000', autoRenew: true }).expect(201)).body;
    await a.post(`/api/properties/${P}/compliance-documents`).send({ kind: 'SSL_CERT', name: 'x', expiryDate: addDays(today, 40), renewalCost: '1,5tr' }).expect(400);
    await ctx.app.get(LicensesService).runCheck();
    const alerts = await ctx.prisma.complianceAlert.findMany({ where: { documentId: { in: [ssl.id, dom.id] } } });
    expect(alerts.find((x) => x.documentId === ssl.id)?.stage).toBe(45);
    expect(alerts.find((x) => x.documentId === dom.id)?.stage).toBe(15);
    const budget = (await a.get('/api/digital-assets/renewal-budget').expect(200)).body;
    expect(BigInt(budget.total)).toBeGreaterThanOrEqual(2_250_000n);
  });

  it('P96: hoá đơn mua từ 5 triệu: chuyển khoản phải có chứng từ, trả tiền mặt bị loại khỏi khấu trừ', async () => {
    const ac = client(ctx.app, await login(ctx.app, 'h25.ac', PW));
    const bd = fromDbDate((await ctx.prisma.property.findUniqueOrThrow({ where: { id: P } })).businessDate);
    const supplier = (await ctx.http().post('/api/accounting/suppliers').send({ code: 'NCC-H25', name: 'Nhà cung cấp H25', paymentTermDays: 0 }).expect(201)).body.id;
    const mk = async (no: string, net: string) => (await ac.post('/api/accounting/purchase-invoices').send({ supplierId: supplier, propertyId: P, serial: '1C27TAA', invoiceNo: no, invoiceDate: bd, description: 'Vật tư', expenseAccount: '6422', net, vatRateBp: 1000 }).expect(201)).body;
    const small = await mk('2501', '1000000');
    const big1 = await mk('2502', '10000000');
    const big2 = await mk('2503', '6000000');
    expect([small.taxDeductibility, big1.taxDeductibility]).toEqual(['NOT_REQUIRED', 'PENDING_PAYMENT']);
    const pay = (method: string, amount: bigint, ids: string[], extra: Record<string, unknown> = {}) => ac.post('/api/accounting/settlements').send({ partnerType: 'SUPPLIER', partnerId: supplier, method, amount: String(amount), postingDate: bd, propertyId: P, purchaseInvoiceIds: ids, ...extra });
    expect((await pay('BANK', 11_000_000n, [big1.id]).expect(400)).body.message).toMatch(/chứng từ chuyển khoản/);
    await pay('BANK', 11_000_000n, [big1.id], { nonCashPaymentRef: 'FT27001' }).expect(201);
    expect((await ctx.prisma.purchaseInvoice.findUniqueOrThrow({ where: { id: big1.id } })).taxDeductibility).toBe('DEDUCTIBLE');
    expect((await pay('CASH', 6_600_000n, [big2.id]).expect(409)).body.message).toMatch(/không được khấu trừ/);
    await pay('CASH', 6_600_000n, [big2.id], { acknowledgeCashNonDeductible: true }).expect(201);
    await pay('CASH', 1_100_000n, [small.id]).expect(201); // dưới ngưỡng: trả tiền mặt bình thường
    const b2 = await ctx.prisma.purchaseInvoice.findUniqueOrThrow({ where: { id: big2.id } });
    expect(b2).toMatchObject({ taxDeductibility: 'NON_DEDUCTIBLE_TAX_ADJUSTMENT', paidMethod: 'CASH' });
    const adj = await ctx.prisma.glEntry.findFirstOrThrow({ where: { source: 'NONCASH_VAT', sourceRef: `NCVAT:${big2.id}` }, include: { lines: true } });
    expect(adj.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual(expect.arrayContaining([['6422', 600000n, 0n], ['1331', 0n, 600000n]]));
    // CSDL: đã khấu trừ thì phải có chứng từ
    await expect(ctx.prisma.purchaseInvoice.update({ where: { id: small.id }, data: { taxDeductibility: 'DEDUCTIBLE' } })).rejects.toThrow(/purchase_invoices_noncash_ref_chk|23514|check constraint/);
    const vat = (await ctx.http().get(`/api/accounting/vat-returns/${bd.slice(0, 7)}`).expect(200)).body;
    expect(BigInt(vat.nonCashAdjustment.vat)).toBeGreaterThanOrEqual(600_000n);
  });

  it('P96: gói đối chiếu thuế năm không còn chênh lệch không giải thích được', async () => {
    const year = new Date(Date.now() + 7 * 3600_000).getUTCFullYear();
    const fo = client(ctx.app, await login(ctx.app, 'h25.fo', PW));
    await fo.get(`/api/accounting/tax-audit-pack?year=${year}`).expect(403);
    const p = (await ctx.http().get(`/api/accounting/tax-audit-pack?year=${year}`).expect(200)).body;
    expect(BigInt(p.value.buckets.invoiced)).toBeGreaterThan(0n);
    expect(p.value.unexplained).toBe('0');
    expect(p.vat.unexplained).toBe('0');
    expect(p.purchases.length).toBeGreaterThan(0);
    const x = await ctx.http().get(`/api/accounting/tax-audit-pack?year=${year}&format=xlsx`).expect(200);
    expect(x.headers['content-type']).toMatch(/spreadsheet/);
  });
});
