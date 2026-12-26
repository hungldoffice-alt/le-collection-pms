import { LedgerService } from '../src/accounting/ledger.service';
import { postNightAuditTx } from '../src/accounting/accounting.service';
import { client, login, makeApp } from './helpers';

/** Báo cáo tài chính B01-DN, B02-DN và tờ khai 01/GTGT: tháng 12/2025 tại LE_HARMONY chỉ test này ghi sổ (sau các tháng test sổ khác dùng). */
describe('Báo cáo tài chính và tờ khai thuế GTGT', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  let chief: ReturnType<typeof client>;
  const PW = 'MatKhau@123';
  const M = '2025-12';
  const P = 'LE_HARMONY';
  const d = (day: number) => `${M}-${String(day).padStart(2, '0')}`;
  const val = (lines: { code: string; value: string }[], code: string) => lines.find((l) => l.code === code)?.value;

  beforeAll(async () => {
    ctx = await makeApp();
    await ctx.http().post('/api/users').send({ username: 'ktt.bc', fullName: 'Kế toán trưởng', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: null }] }).expect(201);
    chief = client(ctx.app, await login(ctx.app, 'ktt.bc', PW));
    const agent = await ctx.prisma.salesAgent.create({ data: { code: 'BC-TA', name: 'Đại lý báo cáo', kind: 'TA' } });
    const supplier = (await chief.post('/api/accounting/suppliers').send({ code: 'BC-NCC', name: 'NCC báo cáo' }).expect(201)).body;

    const entry = (body: Record<string, unknown>) => chief.post('/api/accounting/entries').send({ voucherType: 'TH', description: 'Test báo cáo', propertyId: P, ...body }).expect(201);
    await entry({ voucherType: 'BC', postingDate: d(1), description: 'Góp vốn', lines: [{ accountCode: '1121', debit: '1000000000' }, { accountCode: '4111', credit: '1000000000' }] });
    await entry({ voucherType: 'BC', postingDate: d(2), description: 'Đại lý ứng trước', lines: [{ accountCode: '1121', debit: '5000000' }, { accountCode: '131', credit: '5000000', partnerType: 'AGENT', partnerId: agent.id }] });
    await entry({ postingDate: d(3), description: 'Mua TSCĐ', lines: [{ accountCode: '211', debit: '300000000' }, { accountCode: '331', credit: '300000000', partnerType: 'SUPPLIER', partnerId: supplier.id }] });
    await entry({ postingDate: d(30), description: 'Khấu hao', lines: [{ accountCode: '6424', debit: '5000000' }, { accountCode: '2141', credit: '5000000' }] });
    await chief.post('/api/accounting/purchase-invoices').send({ supplierId: supplier.id, propertyId: P, serial: '1C25TBC', invoiceNo: '9', invoiceDate: d(5), description: 'Dịch vụ giặt', expenseAccount: '6427', net: '10000000', vatRateBp: 1000 }).expect(201);

    // Doanh thu 8% qua Night Audit (dòng folio đã chốt + chứng từ NA)
    const na = await ctx.prisma.nightAudit.create({ data: { propertyId: P, businessDate: new Date(`${d(15)}T00:00:00Z`), status: 'COMPLETED', step: 5 } });
    const folio = await ctx.prisma.folio.create({ data: { propertyId: P, label: 'Khách lẻ báo cáo' } });
    await ctx.prisma.folioLine.create({ data: { folioId: folio.id, propertyId: P, businessDate: new Date(`${d(15)}T00:00:00Z`), department: 'ROOM', usaliDept: 'ROOMS', revenueAccount: '5113', description: 'Tiền phòng', net: 20000000n, serviceCharge: 0n, vat: 1600000n, gross: 21600000n, serviceChargeBp: 0, vatBp: 800, nightAuditId: na.id } });
    await ctx.prisma.$transaction((tx) =>
      postNightAuditTx(ctx.app.get(LedgerService), tx, { id: na.id, propertyId: P, businessDate: d(15) }, [
        { description: 'Doanh thu phòng', debitAccount: '131', creditAccount: '5113', amount: 20000000n, usaliDept: 'ROOMS' },
        { description: 'VAT', debitAccount: '131', creditAccount: '33311', amount: 1600000n, usaliDept: 'ROOMS' },
      ]),
    );
  });
  afterAll(async () => ctx.app.close());

  it('B01-DN: chỉ tiêu theo TT99, công nợ tách theo đối tượng, tổng tài sản = tổng nguồn vốn', async () => {
    const b = (await chief.get(`/api/accounting/statements/b01?asOf=${d(31)}&propertyId=${P}`).expect(200)).body;
    expect(b.check).toMatchObject({ balanced: true, assets: '1322600000', sources: '1322600000' });
    expect(b.unmapped).toEqual([]);
    const v = (c: string) => val(b.lines, c);
    expect([v('111'), v('131'), v('162'), v('222'), v('223'), v('221')]).toEqual(['1005000000', '21600000', '1000000', '300000000', '-5000000', '295000000']);
    expect([v('311'), v('312'), v('314'), v('411a'), v('420b')]).toEqual(['311000000', '5000000', '1600000', '1000000000', '5000000']);
    const csv = await chief.get(`/api/accounting/statements/b01.csv?asOf=${d(31)}&propertyId=${P}`).expect(200);
    expect(csv.text).toContain('TỔNG CỘNG TÀI SẢN (280 = 100 + 200),280,1322600000');
  });

  it('B02-DN: doanh thu, chi phí, lợi nhuận; không lẫn bút toán kết chuyển', async () => {
    const b = (await chief.get(`/api/accounting/statements/b02?from=${d(1)}&to=${d(31)}&propertyId=${P}`).expect(200)).body;
    const v = (c: string) => val(b.lines, c);
    expect([v('01'), v('02'), v('10'), v('11'), v('26'), v('30'), v('50'), v('60')]).toEqual(['20000000', '0', '20000000', '0', '15000000', '5000000', '5000000', '5000000']);
  });

  it('01/GTGT: bán ra 8% vào dòng 10% kèm phụ lục giảm thuế; chốt tờ khai bù trừ 33311/1331; huỷ chốt chỉ quản trị', async () => {
    // kỳ chưa tới: cơ sở chưa chạy Night Audit hết kỳ được nêu bằng tên và ngày dd/mm/yyyy (trước là mã LE_HARMONY và ngày 2026-12-26)
    const ahead = (await chief.get('/api/accounting/vat-returns/2099-12').expect(200)).body as { blockers: string[] };
    expect(ahead.blockers).toEqual(expect.arrayContaining([expect.stringMatching(/^Le Harmony chưa chạy Night Audit hết kỳ \(đang ở ngày \d{2}\/\d{2}\/\d{4}\)$/)]));
    expect(ahead.blockers.join(' | ')).not.toMatch(/LE_[A-Z]+|\d{4}-\d{2}-\d{2}/);
    const p = (await chief.get(`/api/accounting/vat-returns/${M}`).expect(200)).body;
    expect(p.blockers).toEqual([]);
    expect(p.warnings).toEqual([]);
    expect(p.rows).toMatchObject({ '22': '0', '23': '10000000', '24': '1000000', '25': '1000000', '32': '20000000', '33': '1600000', '27': '20000000', '28': '1600000', '36': '600000', '40': '600000', '41': '0', '43': '0' });
    expect(p.reducedRateAppendix).toEqual([{ rate: 800, value: '20000000', tax: '1600000', reduction: '400000' }]);
    await chief.get('/api/accounting/vat-returns/2025-13').expect(400);

    const f = (await chief.post(`/api/accounting/vat-returns/${M}/file`).expect(200)).body;
    expect(f).toMatchObject({ status: 'FILED', payable: '600000', carryForward: '0' });
    const off = (await chief.get(`/api/accounting/entries/${f.offsetEntryId}`).expect(200)).body;
    expect(off.lines.map((l: { accountCode: string; debit: string; credit: string }) => [l.accountCode, l.debit, l.credit])).toEqual([['33311', '1000000', '0'], ['1331', '0', '1000000']]);
    await chief.post(`/api/accounting/vat-returns/${M}/file`).expect(409);
    // bút toán bù trừ ghi cấp công ty; báo cáo toàn công ty vẫn cân
    const b01 = (await chief.get(`/api/accounting/statements/b01?asOf=${d(31)}`).expect(200)).body;
    expect(b01.check.balanced).toBe(true);

    await chief.post(`/api/accounting/vat-returns/${M}/revoke`).send({ reason: 'Lập lại tờ khai' }).expect(403);
    await ctx.http().post(`/api/accounting/vat-returns/${M}/revoke`).send({ reason: 'Lập lại tờ khai' }).expect(200);
    expect((await chief.post(`/api/accounting/vat-returns/${M}/file`).expect(200)).body.status).toBe('FILED');
    const list = (await chief.get('/api/accounting/vat-returns').expect(200)).body;
    expect(list.find((r: { period: string }) => r.period === M)).toMatchObject({ status: 'FILED' });
    const csv = await chief.get(`/api/accounting/vat-returns/${M}/csv`).expect(200);
    expect(csv.text).toContain('[40],600000');

  });
});
