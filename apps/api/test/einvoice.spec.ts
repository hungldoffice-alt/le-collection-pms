import { buildLines, paymentLabel, symbolFor } from '../src/einvoice/build';
import { EInvoiceService } from '../src/einvoice/einvoice.service';
import { makeApp } from './helpers';

const L = (department: string, gross: number, o: Partial<{ net: number; sc: number; vat: number; vatBp: number; type: string; quantity: number; account: string }> = {}) => ({
  department, revenueAccount: o.account ?? '5113', description: department, type: o.type ?? 'CHARGE', quantity: o.quantity ?? 1,
  net: BigInt(o.net ?? 0), serviceCharge: BigInt(o.sc ?? 0), vat: BigInt(o.vat ?? 0), gross: BigInt(gross), vatBp: o.vatBp ?? 800, serviceChargeBp: o.sc === 0 ? 0 : 500,
});

describe('Hoá đơn máy tính tiền: dựng dòng hoá đơn từ folio', () => {
  it('gộp theo bộ phận + thuế suất, tách phí phục vụ, bỏ khoản bồi thường, tổng khớp folio', () => {
    const b = buildLines([
      L('ROOM', 1134000, { net: 1000000, sc: 50000, vat: 84000 }),
      L('ROOM', 1134000, { net: 1000000, sc: 50000, vat: 84000 }),
      L('FB_ALCOHOL', 1155000, { net: 1000000, sc: 50000, vat: 105000, vatBp: 1000 }),
      L('DAMAGE', 300000, { net: 300000, sc: 0, vat: 0, vatBp: 0, account: '711' }),
    ]);
    expect(b.lines.map((l) => [l.name, l.unit, l.quantity, l.unitPrice, l.net, l.vatBp, l.vat])).toEqual([
      ['Tiền phòng', 'Đêm', 2, 1000000n, 2000000n, 800, 160000n],
      ['Đồ uống có cồn', 'Lần', 1, 1000000n, 1000000n, 1000, 100000n],
      ['Phí phục vụ 5%', 'Lần', 1, 100000n, 100000n, 800, 8000n],
      ['Phí phục vụ 5%', 'Lần', 1, 50000n, 50000n, 1000, 5000n],
    ]);
    expect(b.total).toBe(1134000n * 2n + 1155000n);
    expect(b.excluded).toBe(300000n);
  });

  it('giảm trừ cộng vào bộ phận; tổng âm thì báo lỗi', () => {
    const b = buildLines([L('SPA', 567000, { net: 500000, sc: 25000, vat: 42000 }), L('SPA', -113400, { net: -100000, sc: -5000, vat: -8400, type: 'REBATE' })]);
    expect(b.total).toBe(453600n);
    expect(b.lines[0]).toMatchObject({ net: 400000n, quantity: 1 });
    expect(() => buildLines([L('SPA', -1000, { net: -1000, type: 'REBATE' })])).toThrow(/tổng âm/);
  });

  it('ký hiệu C + năm (giờ Việt Nam) + M + 2 chữ; hình thức thanh toán', () => {
    expect(symbolFor(new Date('2026-12-31T17:30:00Z'), 'GD')).toBe('C27MGD'); // 00:30 ngày 01/01/2027 giờ VN
    expect(paymentLabel(['CASH', 'VIETQR', 'CARD'])).toBe('TM/CK');
    expect(paymentLabel(['CITY_LEDGER'])).toBe('Công nợ');
  });
});

describe('Hoá đơn máy tính tiền: lập, thay thế, điều chỉnh, tự xuất', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => {
    ctx = await makeApp();
  });
  afterAll(async () => ctx.app.close());

  /** Folio vãng lai ở LE_BOUTIQUE: ghi một khoản, thu đủ, đóng */
  async function walkIn(gross: string, method = 'CASH', close = true, extra: Record<string, unknown> = {}) {
    const f = await ctx.prisma.folio.create({ data: { propertyId: 'LE_BOUTIQUE', label: 'Nhà hàng B' } });
    await ctx.http().post(`/api/folios/${f.id}/charges`).send({ department: 'FB_FOOD', gross, description: 'Ăn trưa' }).expect(201);
    if (close) {
      await ctx.http().post(`/api/folios/${f.id}/payments`).send({ method, amount: gross, ...extra }).expect(201);
      await ctx.http().post(`/api/folios/${f.id}/close`).expect(201);
    }
    return f.id;
  }

  it('chưa nhập thông tin người bán, folio chưa đóng: không xuất được', async () => {
    const open = await walkIn('1134000', 'CASH', false);
    await ctx.http().post(`/api/folios/${open}/einvoice`).send({ buyerType: 'CONSUMER' }).expect(409);
    const closed = await walkIn('1134000');
    const r = await ctx.http().post(`/api/folios/${closed}/einvoice`).send({ buyerType: 'CONSUMER' }).expect(409);
    expect(r.body.message).toMatch(/người bán/);
    await ctx.http().put('/api/company').send({ name: 'Công ty TNHH Le Collection (thử nghiệm)', taxCode: '1702000000', address: 'Phú Quốc, An Giang' }).expect(200);
  });

  it('thông tin pháp nhân theo GCN ĐKDN: lưu được, lần lưu sau không gửi thì giữ nguyên', async () => {
    const base = { name: 'Công ty TNHH Le Collection (thử nghiệm)', taxCode: '1702000000', address: 'Phú Quốc, An Giang' };
    await ctx.http().put('/api/company').send({ ...base, nameEn: 'LE COLLECTION LIMITED LIABILITY COMPANY', shortName: 'LE COLLECTION CO., LTD', legalRep: 'Người đại diện', legalRepTitle: 'Giám đốc', charterCapital: '3000000000', regFirstDate: '2025-09-10', regChangeNo: 1, regChangeDate: '2025-12-29' }).expect(200);
    await ctx.http().put('/api/company').send({ ...base, charterCapital: '3tỷ' }).expect(400);
    await ctx.http().put('/api/company').send(base).expect(200);
    const c = (await ctx.http().get('/api/company').expect(200)).body;
    expect(c).toMatchObject({ shortName: 'LE COLLECTION CO., LTD', legalRepTitle: 'Giám đốc', charterCapital: '3000000000', regChangeNo: 1 });
    expect(c.regFirstDate).toMatch(/^2025-09-10/);
  });

  it('xuất cho người tiêu dùng: có số liên tục, mã thử nghiệm, không sửa, không xoá được', async () => {
    const f1 = await walkIn('1134000');
    const a = await ctx.http().post(`/api/folios/${f1}/einvoice`).send({ buyerType: 'CONSUMER', buyerName: 'bỏ qua' }).expect(201);
    expect(a.body).toMatchObject({ status: 'ISSUED', kind: 'ORIGINAL', template: '1', buyerType: 'CONSUMER', buyerName: null, net: '1050000', vat: '84000', total: '1134000', paymentMethod: 'TM' });
    expect(a.body.symbol).toMatch(/^C\d{2}MBT$/);
    expect(a.body.taxAuthorityCode).toMatch(/^DEMO-M1-/);
    expect(a.body.note).toMatch(/204\/2025/);
    const f2 = await walkIn('567000', 'VIETQR');
    const b = await ctx.http().post(`/api/folios/${f2}/einvoice`).send({ buyerType: 'CONSUMER' }).expect(201);
    expect(b.body.number).toBe(a.body.number + 1);
    await ctx.http().post(`/api/folios/${f1}/einvoice`).send({ buyerType: 'CONSUMER' }).expect(409);
    await expect(ctx.prisma.eInvoice.update({ where: { id: a.body.id }, data: { total: 1n, net: 1n, vat: 0n } })).rejects.toThrow(/thay thế hoặc điều chỉnh/);
    await expect(ctx.prisma.eInvoice.delete({ where: { id: a.body.id } })).rejects.toThrow(/xoá/);
    await expect(ctx.prisma.eInvoiceLine.updateMany({ where: { invoiceId: a.body.id }, data: { name: 'x' } })).rejects.toThrow();
  });

  it('thay thế để ghi thông tin công ty; bản tra cứu cho khách', async () => {
    const f = await walkIn('2268000', 'CARD');
    const a = await ctx.http().post(`/api/folios/${f}/einvoice`).send({ buyerType: 'CONSUMER' }).expect(201);
    await ctx.http().post(`/api/einvoices/${a.body.id}/replace`).send({ buyerType: 'BUSINESS', buyerCompany: 'Công ty ABC', reason: 'Khách cần hoá đơn công ty' }).expect(400);
    const r = await ctx.http().post(`/api/einvoices/${a.body.id}/replace`).send({ buyerType: 'BUSINESS', buyerCompany: 'Công ty CP Du lịch ABC', buyerTaxCode: '0312345678', buyerAddress: 'Quận 1, TP HCM', reason: 'Khách cần hoá đơn công ty' }).expect(201);
    expect(r.body).toMatchObject({ kind: 'REPLACEMENT', status: 'ISSUED', relatedId: a.body.id, total: '2268000', buyerTaxCode: '0312345678' });
    expect(r.body.lines).toHaveLength(2);
    const old = await ctx.http().get(`/api/einvoices/${a.body.id}`).expect(200);
    expect(old.body.status).toBe('REPLACED');
    await ctx.http().post(`/api/einvoices/${a.body.id}/replace`).send({ buyerType: 'CONSUMER', reason: 'Lần nữa' }).expect(409);
    // CSDL cũng chặn: một hoá đơn gốc chỉ có một bản thay thế còn hiệu lực
    await expect(ctx.prisma.eInvoice.create({ data: { propertyId: r.body.propertyId, kind: 'REPLACEMENT', status: 'PENDING', relatedId: a.body.id, template: r.body.template, symbol: r.body.symbol, lookupCode: `DUP${Date.now()}`, provider: 'DEMO', buyerType: 'CONSUMER', paymentMethod: 'TM', net: 1n, vat: 0n, total: 1n } })).rejects.toThrow(/einvoices_one_replacement|Unique constraint/);

    const pub = await ctx.anon().get(`/api/invoice-lookup/${r.body.lookupCode}`).expect(200);
    expect(pub.body.seller).toMatchObject({ taxCode: '1702000000' });
    expect(pub.body.invoice).toMatchObject({ kind: 'REPLACEMENT', buyerCompany: 'Công ty CP Du lịch ABC', demo: true });
    expect(pub.body.invoice.related).toMatchObject({ number: a.body.number });
    const oldPub = await ctx.anon().get(`/api/invoice-lookup/${a.body.lookupCode}`).expect(200);
    expect(oldPub.body.invoice.replacedBy).toMatchObject({ number: r.body.number });
    await ctx.anon().get('/api/invoice-lookup/ABC').expect(404);
  });

  it('điều chỉnh giảm, không vượt giá trị hoá đơn', async () => {
    const f = await walkIn('1134000');
    const a = await ctx.http().post(`/api/folios/${f}/einvoice`).send({ buyerType: 'INDIVIDUAL', buyerName: 'John Smith', buyerPassport: 'X1234567', buyerNationality: 'GB' }).expect(201);
    const adj = await ctx.http().post(`/api/einvoices/${a.body.id}/adjust`).send({ reason: 'Giảm giá sau phản ánh', lines: [{ name: 'Giảm tiền ăn', quantity: 1, unitPrice: '-100000', vatBp: 800 }] }).expect(201);
    expect(adj.body).toMatchObject({ kind: 'ADJUSTMENT', status: 'ISSUED', net: '-100000', vat: '-8000', total: '-108000', buyerPassport: 'X1234567' });
    await ctx.http().post(`/api/einvoices/${a.body.id}/adjust`).send({ reason: 'Giảm quá tay', lines: [{ name: 'Giảm', quantity: 1, unitPrice: '-1000000', vatBp: 800 }] }).expect(400);
    const pub = await ctx.anon().get(`/api/invoice-lookup/${a.body.lookupCode}`).expect(200);
    expect(pub.body.invoice.buyerPassport).toBe('****567');
  });

  it('tự xuất sau thời gian chờ: người tiêu dùng, hoặc đối tác công nợ có MST', async () => {
    const svc = ctx.app.get(EInvoiceService);
    const f1 = await walkIn('453600');
    const agent = await ctx.prisma.salesAgent.create({ data: { code: 'EINV-TA', name: 'Công ty Lữ hành XYZ', kind: 'TO', taxCode: '0101234567', address: 'Hà Nội' } });
    const f2 = await walkIn('907200', 'CITY_LEDGER', true, { agentId: agent.id });
    const pending = await ctx.http().get('/api/properties/LE_BOUTIQUE/einvoices/pending').expect(200);
    expect(pending.body.map((p: { folioId: string }) => p.folioId)).toEqual(expect.arrayContaining([f1, f2]));
    expect((await svc.run(new Date(), 'LE_BOUTIQUE')).created).toBe(0); // chưa hết 30 phút
    await ctx.prisma.folio.updateMany({ where: { id: { in: [f1, f2] } }, data: { closedAt: new Date(Date.now() - 31 * 60_000) } });
    const out = await svc.run(new Date(), 'LE_BOUTIQUE');
    expect(out.created).toBeGreaterThanOrEqual(2);
    const i1 = await ctx.prisma.eInvoice.findFirstOrThrow({ where: { folioId: f1 } });
    const i2 = await ctx.prisma.eInvoice.findFirstOrThrow({ where: { folioId: f2 } });
    expect(i1).toMatchObject({ auto: true, status: 'ISSUED', buyerType: 'CONSUMER', createdBy: 'system' });
    expect(i2).toMatchObject({ buyerType: 'BUSINESS', buyerTaxCode: '0101234567', paymentMethod: 'Công nợ' });

    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    const list = await ctx.http().get(`/api/properties/LE_BOUTIQUE/einvoices?from=${today}&to=${today}`).expect(200);
    expect(list.body.summary.ISSUED).toBeGreaterThanOrEqual(5);
    const csv = await ctx.http().get(`/api/properties/LE_BOUTIQUE/einvoices.csv?from=${today}&to=${today}`).expect(200);
    expect(csv.text).toContain('0101234567');
  });
});
